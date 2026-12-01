'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';

function ReplyIcon({ className = "w-3.5 h-3.5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
    </svg>
  );
}

function ClipIcon({ className = "w-4 h-4" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
    </svg>
  );
}

const PAGE_SIZE = 30;
const MAX_COMPRESSED_SIZE_MB = 10;

const formatBytes = (bytes) => {
  if (bytes === 0) return '0B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + sizes[i];
};

const compressFileBeforeUpload = async (file) => {
  const originalSize = file.size;

  if (file.type.startsWith('image/') && file.type !== 'image/gif') {
    return new Promise((resolve) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const MAX_DIMENSION = 1280;
        let { width, height } = img;

        if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
          if (width > height) {
            height = Math.round((height * MAX_DIMENSION) / width);
            width = MAX_DIMENSION;
          } else {
            width = Math.round((width * MAX_DIMENSION) / height);
            height = MAX_DIMENSION;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const outputMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
        const outputExt = file.type === 'image/png' ? 'webp' : 'jpg';

        canvas.toBlob(
          (blob) => {
            if (blob && blob.size < originalSize) {
              const baseName = file.name.replace(/\.[^/.]+$/, '');
              const compressedFile = new File([blob], `${baseName}.${outputExt}`, {
                type: outputMime,
              });
              resolve({
                file: compressedFile,
                originalSize,
                finalSize: compressedFile.size,
                isGzipped: false,
                displayName: compressedFile.name,
              });
            } else {
              resolve({ file, originalSize, finalSize: originalSize, isGzipped: false, displayName: file.name });
            }
          },
          outputMime,
          0.72
        );
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve({ file, originalSize, finalSize: originalSize, isGzipped: false, displayName: file.name });
      };

      img.src = objectUrl;
    });
  }

  if (typeof window !== 'undefined' && 'CompressionStream' in window) {
    try {
      const stream = file.stream().pipeThrough(new CompressionStream('gzip'));
      const compressedBlob = await new Response(stream).blob();

      if (compressedBlob.size < originalSize * 0.95) {
        const gzippedFile = new File([compressedBlob], `${file.name}.gz`, {
          type: 'application/gzip',
        });
        return {
          file: gzippedFile,
          originalSize,
          finalSize: gzippedFile.size,
          isGzipped: true,
          displayName: file.name,
        };
      }
    } catch (e) {
      console.warn('GZIP 압축 건너뜀:', e);
    }
  }

  return { file, originalSize, finalSize: originalSize, isGzipped: false, displayName: file.name };
};

const clearAllDMCache = () => {
  try {
    localStorage.removeItem('dm_rooms_list');
    Object.keys(localStorage).forEach((key) => {
      if (key.startsWith('dm_msgs_')) {
        localStorage.removeItem(key);
      }
    });
  } catch (e) {}
};

const removeRoomCache = (roomId) => {
  try {
    localStorage.removeItem(`dm_msgs_${roomId}`);
    const rooms = getLocalRooms().filter((r) => r.id !== roomId);
    setLocalRooms(rooms);
  } catch (e) {}
};

const getLocalMessages = (roomId) => {
  try {
    const data = localStorage.getItem(`dm_msgs_${roomId}`);
    return data ? JSON.parse(data) : [];
  } catch (e) {
    return [];
  }
};

const setLocalMessages = (roomId, msgs) => {
  try {
    const sliced = msgs.slice(-100);
    localStorage.setItem(`dm_msgs_${roomId}`, JSON.stringify(sliced));
  } catch (e) {}
};

const getLocalRooms = () => {
  try {
    const data = localStorage.getItem('dm_rooms_list');
    return data ? JSON.parse(data) : [];
  } catch (e) {
    return [];
  }
};

const setLocalRooms = (rooms) => {
  try {
    localStorage.setItem('dm_rooms_list', JSON.stringify(rooms));
  } catch (e) {}
};

export default function DMPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [viewportHeight, setViewportHeight] = useState(null);

  const [rooms, setRooms] = useState([]);
  const [activeRoom, setActiveRoom] = useState(null);
  const [activePresenceUserIds, setActivePresenceUserIds] = useState(new Set());

  const [messages, setMessages] = useState([]);
  const [roomMembers, setRoomMembers] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMsg, setEditingMsg] = useState(null);
  const [actionMenuMsg, setActionMenuMsg] = useState(null);

  // 멤버 목록 & 점 세 개(⋮) 더보기 메뉴 상태
  const [isMemberListOpen, setIsMemberListOpen] = useState(false);
  const [isRoomMenuOpen, setIsRoomMenuOpen] = useState(false);

  const [showMentionMenu, setShowMentionMenu] = useState(false);
  const [mentionSearch, setMentionSearch] = useState('');
  const [mentionSelectedIndex, setMentionSelectedIndex] = useState(0);

  const messagesEndRef = useRef(null);
  const chatContainerRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const profileCacheRef = useRef(new Map());

  const [showMobileSidebar, setShowMobileSidebar] = useState(true);
  const [toastMsg, setToastMsg] = useState({ type: '', text: '' });

  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [availableGroupUsers, setAvailableGroupUsers] = useState([]);
  const [selectedGroupUserIds, setSelectedGroupUserIds] = useState([]);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupSearchQuery, setGroupSearchQuery] = useState('');

  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [invitableUsers, setInvitableUsers] = useState([]);
  const [selectedInviteUserIds, setSelectedInviteUserIds] = useState([]);
  const [inviteSearchQuery, setInviteSearchQuery] = useState('');

  // 모바일 뷰포트 리사이즈 & 가상 키보드 대응
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setViewportHeight(vv.height);
        window.scrollTo(0, 0);
      } else {
        setViewportHeight(window.innerHeight);
      }
    };

    updateViewport();

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateViewport);
      window.visualViewport.addEventListener('scroll', updateViewport);
    }
    window.addEventListener('resize', updateViewport);

    return () => {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', updateViewport);
        window.visualViewport.removeEventListener('scroll', updateViewport);
      }
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  const showToast = (text, type = 'error') => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg({ type: '', text: '' }), 3500);
  };

  const scrollToBottomIfNear = useCallback((force = false) => {
    if (!chatContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
    const isNearBottom = scrollHeight - scrollTop - clientHeight < 150;

    if (force || isNearBottom) {
      messagesEndRef.current?.scrollIntoView({ behavior: force ? 'auto' : 'smooth' });
    }
  }, []);

  const attachProfilesToMessages = useCallback((rawMsgs, membersList = []) => {
    membersList.forEach((m) => {
      if (m.profiles) {
        profileCacheRef.current.set(m.user_id, m.profiles);
      }
    });

    return rawMsgs.map((msg) => {
      if (msg.profiles) {
        profileCacheRef.current.set(msg.sender_id, msg.profiles);
        return msg;
      }
      return {
        ...msg,
        profiles: profileCacheRef.current.get(msg.sender_id) || null,
      };
    });
  }, []);

  // 1. 유저 인증
  useEffect(() => {
    const initUser = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        setCurrentUser(session.user);
        return;
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/');
        return;
      }
      setCurrentUser(user);
    };
    initUser();
  }, [router]);

  // 2. 대화방 목록 로드
  const fetchMyRooms = useCallback(async (forceServer = false) => {
    if (!currentUser) return;

    const cachedRooms = getLocalRooms();
    if (cachedRooms.length > 0 && !forceServer) {
      setRooms(cachedRooms);
      setLoading(false);
    }

    try {
      const { data: myMemberships } = await supabase
        .from('chat_room_members')
        .select('room_id, last_read_at')
        .eq('user_id', currentUser.id);

      if (!myMemberships || myMemberships.length === 0) {
        setRooms([]);
        setLocalRooms([]);
        setLoading(false);
        return;
      }

      const roomIds = myMemberships.map((m) => m.room_id);
      const lastReadMap = new Map(
        myMemberships.map((m) => [m.room_id, m.last_read_at ? new Date(m.last_read_at).getTime() : 0])
      );

      const { data: roomData } = await supabase
        .from('chat_rooms')
        .select('*, members:chat_room_members(user_id, last_read_at, profiles:user_id(id, display_name, nickname, avatar_url, email))')
        .in('id', roomIds);

      if (!roomData) return;

      roomData.forEach((r) => {
        r.members?.forEach((m) => {
          if (m.profiles) profileCacheRef.current.set(m.user_id, m.profiles);
        });
      });

      const processedRooms = await Promise.all(
        roomData.map(async (room) => {
          const lastReadTime = lastReadMap.get(room.id) || 0;
          const lastReadISO = new Date(lastReadTime + 500).toISOString();

          const [latestRes, unreadRes] = await Promise.all([
            supabase
              .from('chat_messages')
              .select('content, created_at')
              .eq('room_id', room.id)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
            supabase
              .from('chat_messages')
              .select('id', { count: 'exact', head: true })
              .eq('room_id', room.id)
              .neq('sender_id', currentUser.id)
              .gt('created_at', lastReadISO),
          ]);

          const latestMsgObj = latestRes.data;
          const unreadCount = unreadRes.count || 0;

          return {
            ...room,
            latestMsg: latestMsgObj?.content || '새로운 대화방입니다.',
            latestMsgTime: latestMsgObj?.created_at || room.created_at,
            unreadCount,
          };
        })
      );

      processedRooms.sort(
        (a, b) => new Date(b.latestMsgTime).getTime() - new Date(a.latestMsgTime).getTime()
      );

      setRooms(processedRooms);
      setLocalRooms(processedRooms);
    } catch (err) {
      console.error('대화방 로드 오류:', err);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    fetchMyRooms();
  }, [fetchMyRooms]);

  // 3. ?RESET 파라미터 감지 및 브로드캐스트 리셋
  useEffect(() => {
    if (!currentUser) return;

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('RESET')) {
      clearAllDMCache();
      window.history.replaceState({}, document.title, window.location.pathname);

      const resetChannel = supabase.channel('global-dm-sync-broadcast');
      resetChannel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          resetChannel.send({
            type: 'broadcast',
            event: 'TRIGGER_GLOBAL_RESET',
            payload: { triggeredBy: currentUser.id },
          });
        }
      });

      showToast('캐시를 초기화하고 최신 서버 데이터를 불러옵니다.', 'success');
      fetchMyRooms(true);
      if (activeRoom) {
        loadRoomDetails(activeRoom, true);
      }
    }

    const syncChannel = supabase
      .channel('global-dm-sync-broadcast')
      .on('broadcast', { event: 'TRIGGER_GLOBAL_RESET' }, () => {
        clearAllDMCache();
        showToast('동기화 명령을 수신하여 리셋합니다.', 'success');
        fetchMyRooms(true);
        if (activeRoom) {
          loadRoomDetails(activeRoom, true);
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(syncChannel);
    };
  }, [currentUser, fetchMyRooms, activeRoom]);

  // 4. 읽은 시각 업데이트
  const updateLastRead = useCallback(async (roomId) => {
    if (!currentUser || !roomId) return;
    const nowISO = new Date().toISOString();

    setRooms((prev) => {
      const next = prev.map((r) => (r.id === roomId ? { ...r, unreadCount: 0 } : r));
      setLocalRooms(next);
      return next;
    });

    setRoomMembers((prev) =>
      prev.map((m) =>
        m.user_id === currentUser.id ? { ...m, last_read_at: nowISO } : m
      )
    );

    await supabase
      .from('chat_room_members')
      .update({ last_read_at: nowISO })
      .eq('room_id', roomId)
      .eq('user_id', currentUser.id);
  }, [currentUser]);

  // 실시간 Presence 감지
  useEffect(() => {
    if (!activeRoom || !currentUser) return;

    updateLastRead(activeRoom.id);

    const presenceChannel = supabase.channel(`presence-room-${activeRoom.id}`, {
      config: { presence: { key: currentUser.id } },
    });

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState();
        const activeIds = Object.keys(state);
        setActivePresenceUserIds(new Set(activeIds));
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            user_id: currentUser.id,
            online_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      presenceChannel.untrack();
      supabase.removeChannel(presenceChannel);
      setActivePresenceUserIds(new Set());
    };
  }, [activeRoom, currentUser, updateLastRead]);

  // 5. 대화방 초기 로드
  const loadRoomDetails = useCallback(async (room, forceServer = false) => {
    setActiveRoom(room);
    setShowMobileSidebar(false);
    setReplyingTo(null);
    setEditingMsg(null);
    setIsRoomMenuOpen(false);
    setIsMemberListOpen(false);
    setHasMoreMessages(true);

    if (room.members && room.members.length > 0) {
      setRoomMembers(room.members);
    }

    let cachedMsgs = forceServer ? [] : getLocalMessages(room.id);
    if (cachedMsgs.length > 0 && !forceServer) {
      setMessages(attachProfilesToMessages(cachedMsgs, room.members));
      setTimeout(() => scrollToBottomIfNear(true), 0);
    } else {
      setMessages([]);
    }

    try {
      const [msgsRes, memRes] = await Promise.all([
        supabase
          .from('chat_messages')
          .select('id, room_id, sender_id, content, created_at')
          .eq('room_id', room.id)
          .order('created_at', { ascending: false })
          .limit(PAGE_SIZE),
        supabase
          .from('chat_room_members')
          .select('user_id, last_read_at, profiles:user_id(id, display_name, nickname, avatar_url, email)')
          .eq('room_id', room.id),
      ]);

      if (msgsRes.error) throw msgsRes.error;

      const latestMembers = memRes.data || room.members || [];
      if (memRes.data) setRoomMembers(memRes.data);

      const serverMsgs = msgsRes.data;
      if (serverMsgs && serverMsgs.length > 0) {
        const chronological = attachProfilesToMessages([...serverMsgs].reverse(), latestMembers);
        setMessages(chronological);
        setLocalMessages(room.id, chronological);

        if (serverMsgs.length < PAGE_SIZE) {
          setHasMoreMessages(false);
        }
      } else if (cachedMsgs.length === 0) {
        setMessages([]);
        setHasMoreMessages(false);
      }
    } catch (err) {
      console.error('메시지 불러오기 에러:', err);
    }

    updateLastRead(room.id);
    setTimeout(() => scrollToBottomIfNear(true), 30);
  }, [updateLastRead, scrollToBottomIfNear, attachProfilesToMessages]);

  // 6. 과거 메시지 추가 페이징 로드
  const fetchOlderMessages = useCallback(async () => {
    if (!activeRoom || loadingMore || !hasMoreMessages || messages.length === 0) return;

    setLoadingMore(true);
    const oldestMsg = messages[0];
    const container = chatContainerRef.current;
    const previousScrollHeight = container ? container.scrollHeight : 0;

    try {
      const { data: olderMsgs, error } = await supabase
        .from('chat_messages')
        .select('id, room_id, sender_id, content, created_at')
        .eq('room_id', activeRoom.id)
        .lt('created_at', oldestMsg.created_at)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE);

      if (error) throw error;

      if (olderMsgs && olderMsgs.length > 0) {
        const chronologicalOlder = attachProfilesToMessages([...olderMsgs].reverse(), roomMembers);

        setMessages((prev) => {
          const map = new Map();
          [...chronologicalOlder, ...prev].forEach((m) => map.set(m.id, m));
          return Array.from(map.values()).sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          );
        });

        if (olderMsgs.length < PAGE_SIZE) {
          setHasMoreMessages(false);
        }

        requestAnimationFrame(() => {
          if (container) {
            const newScrollHeight = container.scrollHeight;
            container.scrollTop = newScrollHeight - previousScrollHeight;
          }
        });
      } else {
        setHasMoreMessages(false);
      }
    } catch (err) {
      console.error('과거 메시지 불러오기 에러:', err);
    } finally {
      setLoadingMore(false);
    }
  }, [activeRoom, loadingMore, hasMoreMessages, messages, roomMembers, attachProfilesToMessages]);

  const handleScroll = () => {
    if (!chatContainerRef.current) return;
    if (chatContainerRef.current.scrollTop < 50 && hasMoreMessages && !loadingMore) {
      fetchOlderMessages();
    }
  };

  // 7. 실시간 메시지 & 방 폭파(DELETE) 구독
  useEffect(() => {
    if (!currentUser) return;

    const channel = supabase
      .channel('global-realtime-chat')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages' },
        async (payload) => {
          const newMsg = payload.new;

          let senderProfile = profileCacheRef.current.get(newMsg.sender_id);
          if (!senderProfile) {
            const { data } = await supabase
              .from('profiles')
              .select('id, display_name, nickname, avatar_url, email')
              .eq('id', newMsg.sender_id)
              .single();
            senderProfile = data;
            if (data) profileCacheRef.current.set(newMsg.sender_id, data);
          }

          const fullMsg = { ...newMsg, profiles: senderProfile };

          if (activeRoom && activeRoom.id === newMsg.room_id) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === newMsg.id)) return prev;
              const next = [...prev, fullMsg].sort(
                (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
              );
              setLocalMessages(activeRoom.id, next);
              return next;
            });

            if (newMsg.sender_id !== currentUser.id) {
              updateLastRead(newMsg.room_id);
              scrollToBottomIfNear(false);
            } else {
              scrollToBottomIfNear(true);
            }
          }

          setRooms((prev) => {
            const updated = prev.map((r) => {
              if (r.id !== newMsg.room_id) return r;
              const isCurrentOpen = activeRoom?.id === newMsg.room_id;
              return {
                ...r,
                latestMsg: newMsg.content,
                latestMsgTime: newMsg.created_at,
                unreadCount: isCurrentOpen || newMsg.sender_id === currentUser.id ? 0 : (r.unreadCount || 0) + 1,
              };
            });
            updated.sort((a, b) => new Date(b.latestMsgTime).getTime() - new Date(a.latestMsgTime).getTime());
            setLocalRooms(updated);
            return updated;
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_messages' },
        (payload) => {
          if (activeRoom && activeRoom.id === payload.new.room_id) {
            setMessages((prev) => {
              const next = prev.map((m) => (m.id === payload.new.id ? { ...m, ...payload.new } : m));
              setLocalMessages(activeRoom.id, next);
              return next;
            });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'chat_messages' },
        (payload) => {
          if (activeRoom) {
            setMessages((prev) => {
              const next = prev.filter((m) => m.id !== payload.old.id);
              setLocalMessages(activeRoom.id, next);
              return next;
            });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'chat_rooms' },
        (payload) => {
          const deletedRoomId = payload.old.id;
          removeRoomCache(deletedRoomId);
          setRooms((prev) => prev.filter((r) => r.id !== deletedRoomId));

          if (activeRoom && activeRoom.id === deletedRoomId) {
            setActiveRoom(null);
            setMessages([]);
            setRoomMembers([]);
            setIsMemberListOpen(false);
            setIsRoomMenuOpen(false);
            setShowMobileSidebar(true);
            showToast('방장이 퇴장하여 대화방이 삭제되었습니다.');
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_room_members' },
        async (payload) => {
          if (activeRoom) {
            if (payload.eventType === 'DELETE' && payload.old.user_id === currentUser.id && payload.old.room_id === activeRoom.id) {
              removeRoomCache(activeRoom.id);
              setActiveRoom(null);
              setMessages([]);
              setRoomMembers([]);
              setIsRoomMenuOpen(false);
              setShowMobileSidebar(true);
              showToast('채팅방에서 퇴장되었습니다.');
              fetchMyRooms(true);
              return;
            }

            const { data: memData } = await supabase
              .from('chat_room_members')
              .select('user_id, last_read_at, profiles:user_id(id, display_name, nickname, avatar_url, email)')
              .eq('room_id', activeRoom.id);

            if (memData) setRoomMembers(memData);
          }
          fetchMyRooms(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUser, activeRoom, fetchMyRooms, updateLastRead, scrollToBottomIfNear]);

  const isOwner = activeRoom && currentUser && activeRoom.owner_id === currentUser.id;

  const handleLeaveRoom = async () => {
    if (!activeRoom || !currentUser) return;

    const confirmMsg = isOwner
      ? '방장이 나가면 대화방과 모든 대화 내용이 영구적으로 삭제됩니다. 정말 나가시겠습니까?'
      : '이 대화방에서 나가시겠습니까?';

    if (!window.confirm(confirmMsg)) return;

    const targetRoomId = activeRoom.id;

    try {
      if (isOwner) {
        const { error } = await supabase
          .from('chat_rooms')
          .delete()
          .eq('id', targetRoomId)
          .eq('owner_id', currentUser.id);

        if (error) throw error;
        showToast('대화방이 삭제되었습니다.', 'success');
      } else {
        const myName =
          currentUser.user_metadata?.display_name ||
          currentUser.user_metadata?.nickname ||
          '멤버';

        await supabase.from('chat_messages').insert([
          {
            room_id: targetRoomId,
            sender_id: currentUser.id,
            content: `📢 ${myName}님이 대화방을 나갔습니다.`,
          },
        ]);

        const { error } = await supabase
          .from('chat_room_members')
          .delete()
          .eq('room_id', targetRoomId)
          .eq('user_id', currentUser.id);

        if (error) throw error;
        showToast('대화방에서 나갔습니다.', 'success');
      }

      removeRoomCache(targetRoomId);
      setRooms((prev) => prev.filter((r) => r.id !== targetRoomId));
      setActiveRoom(null);
      setMessages([]);
      setRoomMembers([]);
      setIsMemberListOpen(false);
      setIsRoomMenuOpen(false);
      setShowMobileSidebar(true);
    } catch (err) {
      console.error('방 나가기/삭제 오류:', err);
      showToast('처리 실패: 권한 설정을 확인해 주세요.');
    }
  };

  const filteredMentionMembers = roomMembers.filter((m) => {
    const name = m.profiles?.display_name || m.profiles?.nickname || '';
    return name.toLowerCase().includes(mentionSearch.toLowerCase());
  });

  const mentionOptions = [
    ...(isOwner && 'all'.includes(mentionSearch.toLowerCase())
      ? [{ isAll: true, id: 'all-option' }]
      : []),
    ...filteredMentionMembers,
  ];

  useEffect(() => {
    setMentionSelectedIndex(0);
  }, [mentionSearch, showMentionMenu]);

  const handleCopyMessage = (content) => {
    const cleanText = content
      .replace(/^↩️ \[.*?\]: ".*?"\n\n/, '')
      .replace(/^🖼️ \[IMAGE\]: .*$/, '[이미지]')
      .replace(/^📎 \[FILE(?:-GZ)?\]: (.*?)\|.*$/, '$1');

    navigator.clipboard.writeText(cleanText)
      .then(() => showToast('메시지가 복사되었습니다.', 'success'))
      .catch(() => showToast('복사 기능 오류'));
    setActionMenuMsg(null);
  };

  const handleFileUpload = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile || !activeRoom || !currentUser || uploading) return;

    setUploading(true);
    showToast('파일 용량 압축 중...', 'success');

    try {
      const { file: compressedFile, originalSize, finalSize, isGzipped, displayName } =
        await compressFileBeforeUpload(rawFile);

      if (finalSize > MAX_COMPRESSED_SIZE_MB * 1024 * 1024) {
        showToast(`압축 후 용량(${formatBytes(finalSize)})이 ${MAX_COMPRESSED_SIZE_MB}MB를 초과합니다.`);
        return;
      }

      const fileExt = compressedFile.name.split('.').pop();
      const storageFileName = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
      const filePath = `${activeRoom.id}/${storageFileName}`;

      const { error: uploadErr } = await supabase.storage
        .from('chat-attachments')
        .upload(filePath, compressedFile);

      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage
        .from('chat-attachments')
        .getPublicUrl(filePath);

      const publicUrl = urlData.publicUrl;
      const isImage = compressedFile.type.startsWith('image/');

      let contentStr = '';
      if (isImage) {
        contentStr = `🖼️ [IMAGE]: ${publicUrl}`;
      } else if (isGzipped) {
        contentStr = `📎 [FILE-GZ]: ${displayName}|${publicUrl}`;
      } else {
        contentStr = `📎 [FILE]: ${displayName}|${publicUrl}`;
      }

      const { data, error } = await supabase
        .from('chat_messages')
        .insert([{ room_id: activeRoom.id, sender_id: currentUser.id, content: contentStr }])
        .select('id, room_id, sender_id, content, created_at')
        .single();

      if (error) throw error;

      if (data) {
        const msgWithProfile = attachProfilesToMessages([data], roomMembers)[0];
        setMessages((prev) => {
          const next = [...prev, msgWithProfile];
          setLocalMessages(activeRoom.id, next);
          return next;
        });
        updateLastRead(activeRoom.id);
        setTimeout(() => scrollToBottomIfNear(true), 30);

        if (finalSize < originalSize) {
          const savedPercent = Math.round(((originalSize - finalSize) / originalSize) * 100);
          showToast(
            `압축 완료 (${formatBytes(originalSize)} → ${formatBytes(finalSize)}, ${savedPercent}% 절감)`,
            'success'
          );
        } else {
          showToast('파일 업로드 완료', 'success');
        }
      }
    } catch (err) {
      console.error('파일 업로드 오류:', err);
      showToast('파일 업로드 실패');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadGzippedFile = async (fileUrl, originalFileName) => {
    try {
      showToast('파일 다운로드 중...', 'success');
      const response = await fetch(fileUrl);
      if (!response.ok) throw new Error('다운로드 실패');

      if ('DecompressionStream' in window && response.body) {
        const decompressedStream = response.body.pipeThrough(new DecompressionStream('gzip'));
        const decompressedBlob = await new Response(decompressedStream).blob();
        const blobUrl = URL.createObjectURL(decompressedBlob);

        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = originalFileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(blobUrl);
      } else {
        window.open(fileUrl, '_blank');
      }
    } catch (err) {
      console.error('압축 해제 다운로드 오류:', err);
      window.open(fileUrl, '_blank');
    }
  };

  const handleInputChange = (e) => {
    const val = e.target.value;
    setInputMessage(val);

    const cursor = e.target.selectionStart;
    const lastAt = val.lastIndexOf('@', cursor - 1);

    if (lastAt !== -1 && (lastAt === 0 || val[lastAt - 1] === ' ')) {
      const query = val.slice(lastAt + 1, cursor);
      if (!query.includes(' ')) {
        setShowMentionMenu(true);
        setMentionSearch(query);
        return;
      }
    }
    setShowMentionMenu(false);
  };

  const insertMention = (target) => {
    if (!target) return;
    const name = target.isAll
      ? 'all'
      : target.profiles?.display_name || target.profiles?.nickname || '익명';

    const cursor = inputRef.current?.selectionStart || inputMessage.length;
    const lastAt = inputMessage.lastIndexOf('@', cursor - 1);

    if (lastAt !== -1) {
      const before = inputMessage.slice(0, lastAt);
      const after = inputMessage.slice(cursor);
      const newText = `${before}@${name} ${after}`;
      setInputMessage(newText);
    }
    setShowMentionMenu(false);
    setTimeout(() => inputRef.current?.focus(), 10);
  };

  const handleKeyDown = (e) => {
    if (showMentionMenu && mentionOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionSelectedIndex((prev) => (prev + 1) % mentionOptions.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionSelectedIndex((prev) => (prev - 1 + mentionOptions.length) % mentionOptions.length);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        insertMention(mentionOptions[mentionSelectedIndex]);
      } else if (e.key === 'Escape') {
        setShowMentionMenu(false);
      }
    }
  };

  const handleDeleteMessage = async (msgId) => {
    try {
      const { error } = await supabase
        .from('chat_messages')
        .delete()
        .eq('id', msgId);

      if (error) throw error;

      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== msgId);
        setLocalMessages(activeRoom.id, next);
        return next;
      });
      setActionMenuMsg(null);
      showToast('메시지가 삭제되었습니다.', 'success');
    } catch (err) {
      console.error('메시지 삭제 에러:', err);
      showToast('삭제 권한이 없거나 오류가 발생했습니다.');
    }
  };

  const handleKickMember = async (targetMember) => {
    if (!activeRoom || !currentUser || !isOwner) return;
    const targetName = targetMember.profiles?.display_name || targetMember.profiles?.nickname || '익명';

    try {
      const { error } = await supabase
        .from('chat_room_members')
        .delete()
        .eq('room_id', activeRoom.id)
        .eq('user_id', targetMember.user_id);

      if (error) throw error;

      await supabase.from('chat_messages').insert([
        {
          room_id: activeRoom.id,
          sender_id: currentUser.id,
          content: `📢 ${targetName}님이 방장에 의해 강퇴되었습니다.`,
        },
      ]);

      showToast(`${targetName}님을 강퇴했습니다.`, 'success');
      setRoomMembers((prev) => prev.filter((m) => m.user_id !== targetMember.user_id));
      fetchMyRooms(true);
    } catch (err) {
      console.error('강퇴 에러:', err);
      showToast('강퇴 실패');
    }
  };

  const handleInviteMembers = async () => {
    if (selectedInviteUserIds.length === 0 || !activeRoom) {
      showToast('초대할 유저를 선택해 주세요.');
      return;
    }

    try {
      const payload = selectedInviteUserIds.map((uid) => ({
        room_id: activeRoom.id,
        user_id: uid,
      }));

      const { error } = await supabase.from('chat_room_members').insert(payload);
      if (error) throw error;

      const inviterName = currentUser.user_metadata?.display_name || currentUser.user_metadata?.nickname || '누군가';
      const invitedUserNames = invitableUsers
        .filter((u) => selectedInviteUserIds.includes(u.id))
        .map((u) => u.display_name || u.nickname || '익명')
        .join(', ');

      await supabase.from('chat_messages').insert([
        {
          room_id: activeRoom.id,
          sender_id: currentUser.id,
          content: `📢 ${inviterName}님이 ${invitedUserNames}님을 초대하셨습니다.`,
        },
      ]);

      showToast('멤버를 추가했습니다.', 'success');
      setIsInviteModalOpen(false);

      const { data: updatedMem } = await supabase
        .from('chat_room_members')
        .select('user_id, last_read_at, profiles:user_id(id, display_name, nickname, avatar_url, email)')
        .eq('room_id', activeRoom.id);
      if (updatedMem) setRoomMembers(updatedMem);

      fetchMyRooms(true);
    } catch (err) {
      console.error('초대 에러:', err);
      showToast('멤버 추가 실패');
    }
  };

  const startEditingMessage = (msg) => {
    const cleanContent = msg.content.replace(/^↩️ \[.*?\]: ".*?"\n\n/, '');
    setEditingMsg(msg);
    setInputMessage(cleanContent);
    setReplyingTo(null);
    setActionMenuMsg(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!inputMessage.trim() || !activeRoom || !currentUser || sending) return;

    setSending(true);

    if (editingMsg) {
      let updatedContent = inputMessage.trim();
      const replyMatch = editingMsg.content.match(/^↩️ \[(.*?)\]: "(.*?)"\n\n/);
      if (replyMatch) {
        updatedContent = `${replyMatch[0]}${updatedContent}`;
      }

      try {
        const { error } = await supabase
          .from('chat_messages')
          .update({ content: updatedContent })
          .eq('id', editingMsg.id);

        if (error) throw error;

        setMessages((prev) => {
          const next = prev.map((m) => (m.id === editingMsg.id ? { ...m, content: updatedContent } : m));
          setLocalMessages(activeRoom.id, next);
          return next;
        });
        showToast('메시지가 수정되었습니다.', 'success');
      } catch (err) {
        console.error('메시지 수정 에러:', err);
        showToast('메시지 수정 실패');
      } finally {
        setEditingMsg(null);
        setInputMessage('');
        setSending(false);
      }
      return;
    }

    let finalContent = inputMessage.trim();
    if (replyingTo) {
      const cleanReplyContent = replyingTo.content.replace(/^↩️ \[.*?\]: ".*?"\n\n/, '');
      finalContent = `↩️ [${replyingTo.senderName}]: "${cleanReplyContent}"\n\n${finalContent}`;
    }

    setInputMessage('');
    setReplyingTo(null);
    setShowMentionMenu(false);

    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .insert([{ room_id: activeRoom.id, sender_id: currentUser.id, content: finalContent }])
        .select('id, room_id, sender_id, content, created_at')
        .single();

      if (error) throw error;

      if (data) {
        const msgWithProfile = attachProfilesToMessages([data], roomMembers)[0];
        setMessages((prev) => {
          const next = [...prev, msgWithProfile];
          setLocalMessages(activeRoom.id, next);
          return next;
        });
        updateLastRead(activeRoom.id);
        setTimeout(() => scrollToBottomIfNear(true), 30);

        const otherMembers = roomMembers.filter((m) => m.user_id !== currentUser.id);
        const myName =
          currentUser.user_metadata?.display_name ||
          currentUser.user_metadata?.nickname ||
          '누군가';

        Promise.allSettled(
          otherMembers
            .filter((m) => m.profiles?.email && !activePresenceUserIds.has(m.user_id))
            .map((m) =>
              fetch('/api/push', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  targetEmail: m.profiles.email,
                  title: `💬 ${myName}`,
                  body: finalContent.replace(/^↩️ \[.*?\]: ".*?"\n\n/, ''),
                  url: '/dm',
                }),
              })
            )
        );
      }
    } catch (err) {
      console.error('메시지 전송 오류:', err);
      showToast('메시지 전송에 실패했습니다.');
    } finally {
      setSending(false);
    }
  };

  // 1:1 새 대화 검색 및 방 개설
  const handleSearchUsers = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim() || !currentUser) return;
    setSearching(true);
    try {
      const { data } = await supabase
        .from('profiles')
        .select('id, display_name, nickname, avatar_url, email')
        .neq('id', currentUser.id)
        .or(`display_name.ilike.%${searchQuery.trim()}%,nickname.ilike.%${searchQuery.trim()}%`)
        .limit(15);
      setSearchResults(data || []);
    } catch (err) {
      console.error('유저 검색 오류:', err);
    } finally {
      setSearching(false);
    }
  };

  const handleStartDirectChat = async (targetUser) => {
    if (!currentUser) return;

    const existingDirectRoom = rooms.find(
      (r) =>
        !r.is_group &&
        r.members?.length === 2 &&
        r.members.some((m) => m.user_id === targetUser.id)
    );

    if (existingDirectRoom) {
      setIsSearchModalOpen(false);
      loadRoomDetails(existingDirectRoom);
      return;
    }

    try {
      const { data: newRoom, error: roomErr } = await supabase
        .from('chat_rooms')
        .insert([{ is_group: false, owner_id: currentUser.id }])
        .select()
        .single();

      if (roomErr) throw roomErr;

      const { error: memErr } = await supabase.from('chat_room_members').insert([
        { room_id: newRoom.id, user_id: currentUser.id },
        { room_id: newRoom.id, user_id: targetUser.id },
      ]);

      if (memErr) throw memErr;

      setIsSearchModalOpen(false);
      await fetchMyRooms(true);

      const constructedRoom = {
        ...newRoom,
        members: [
          { user_id: currentUser.id, profiles: { id: currentUser.id } },
          { user_id: targetUser.id, profiles: targetUser },
        ],
      };
      loadRoomDetails(constructedRoom, true);
    } catch (err) {
      console.error('1:1 방 생성 오류:', err);
      showToast('대화방 생성에 실패했습니다.');
    }
  };

  // 그룹 채팅방 생성 모달 오픈
  const openGroupCreateModal = async () => {
    if (!currentUser) return;
    const { data } = await supabase
      .from('profiles')
      .select('id, display_name, nickname, avatar_url, email')
      .neq('id', currentUser.id)
      .limit(50);

    setAvailableGroupUsers(data || []);
    setSelectedGroupUserIds([]);
    setGroupNameInput('');
    setGroupSearchQuery('');
    setIsGroupModalOpen(true);
  };

  const handleCreateGroupRoom = async (e) => {
    e.preventDefault();
    if (selectedGroupUserIds.length === 0) {
      showToast('최소 1명 이상의 멤버를 선택해 주세요.');
      return;
    }

    try {
      const { data: newRoom, error: roomErr } = await supabase
        .from('chat_rooms')
        .insert([
          {
            is_group: true,
            name: groupNameInput.trim() || null,
            owner_id: currentUser.id,
          },
        ])
        .select()
        .single();

      if (roomErr) throw roomErr;

      const membersPayload = [currentUser.id, ...selectedGroupUserIds].map((uid) => ({
        room_id: newRoom.id,
        user_id: uid,
      }));

      const { error: memErr } = await supabase.from('chat_room_members').insert(membersPayload);
      if (memErr) throw memErr;

      setIsGroupModalOpen(false);
      await fetchMyRooms(true);
      loadRoomDetails(newRoom, true);
    } catch (err) {
      console.error('그룹방 생성 오류:', err);
      showToast('그룹 대화방 생성에 실패했습니다.');
    }
  };

  const getRoomDisplayName = (room) => {
    if (!room) return '대화방';
    if (room.name) return room.name;
    const others = (room.members || []).filter((m) => m.user_id !== currentUser?.id);
    if (others.length === 0) return '나와의 대화';
    return others
      .map((m) => m.profiles?.display_name || m.profiles?.nickname || '알 수 없음')
      .join(', ');
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-gray-50 text-gray-500 flex items-center justify-center text-xs font-bold">
        💬 대화 목록 불러오는 중...
      </div>
    );
  }

  return (
    <div
      style={{
        height: viewportHeight ? `${viewportHeight}px` : '100dvh',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
      className="fixed inset-0 z-50 bg-gray-100 text-gray-900 flex flex-col font-sans text-xs overflow-hidden"
    >
      {/* 토스트 알림 */}
      {toastMsg.text && (
        <div
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 1rem)' }}
          className={`fixed left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-2xl text-xs font-bold shadow-lg ${
            toastMsg.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
          }`}
        >
          {toastMsg.text}
        </div>
      )}

      <div className="flex-1 flex overflow-hidden max-w-5xl w-full mx-auto bg-white shadow-sm border-x border-gray-200">
        {/* ================= 좌측: 대화방 목록 사이드바 ================= */}
        <div
          className={`${
            showMobileSidebar ? 'flex' : 'hidden md:flex'
          } flex-col w-full md:w-80 border-r border-gray-200 bg-white shrink-0`}
        >
          <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <Link
                href="/"
                className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition"
                title="홈으로"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                </svg>
              </Link>
              <h1 className="font-black text-sm text-gray-900">메시지</h1>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults([]);
                  setIsSearchModalOpen(true);
                }}
                className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-[11px] transition"
              >
                + 1:1 대화
              </button>
              <button
                type="button"
                onClick={openGroupCreateModal}
                className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg text-[11px] transition"
              >
                + 그룹
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
            {rooms.length === 0 ? (
              <div className="p-8 text-center text-gray-400 space-y-2">
                <p className="font-bold text-xs">진행 중인 대화가 없습니다.</p>
                <p className="text-[11px]">상단 버튼을 눌러 새 대화를 시작해 보세요.</p>
              </div>
            ) : (
              rooms.map((room) => {
                const isSelected = activeRoom?.id === room.id;
                const title = getRoomDisplayName(room);
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => loadRoomDetails(room)}
                    className={`w-full px-4 py-3 text-left flex items-center justify-between gap-2.5 transition ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-black text-xs shrink-0">
                        {title[0]}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-xs text-gray-900 truncate">{title}</span>
                          {room.is_group && (
                            <span className="text-[10px] text-gray-400 shrink-0">
                              ({room.members?.length || 0})
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-500 truncate mt-0.5">{room.latestMsg}</p>
                      </div>
                    </div>

                    {room.unreadCount > 0 && (
                      <span className="px-2 py-0.5 bg-rose-500 text-white font-extrabold rounded-full text-[10px] shrink-0">
                        {room.unreadCount}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* ================= 우측: 채팅방 본문 영역 ================= */}
        <div
          className={`${
            !showMobileSidebar ? 'flex' : 'hidden md:flex'
          } flex-col flex-1 bg-gray-50 min-w-0 overflow-hidden`}
        >
          {!activeRoom ? (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-6 text-center">
              <span className="text-3xl mb-2">💬</span>
              <p className="font-bold text-xs text-gray-500">대화방을 선택해 메시지를 확인하세요.</p>
            </div>
          ) : (
            <>
              {/* 채팅방 상단 헤더 (전광판 제목 + 점 세 개 메뉴) */}
              <div className="px-3 py-2.5 bg-white border-b border-gray-200 flex items-center justify-between gap-2 shrink-0 relative z-30">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileSidebar(true);
                      setIsRoomMenuOpen(false);
                    }}
                    className="md:hidden p-1.5 -ml-1 text-gray-600 hover:bg-gray-100 rounded-lg shrink-0"
                    aria-label="목록으로"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>

                  {/* 방 제목 전광판 영역 */}
                  <div className="min-w-0 flex-1 overflow-hidden relative">
                    {(() => {
                      const roomTitle = getRoomDisplayName(activeRoom);
                      const isLongTitle = roomTitle.length >= 12;

                      return (
                        <div className="w-full overflow-hidden">
                          <h2
                            className={`font-black text-sm text-gray-900 ${
                              isLongTitle ? 'animate-marquee-title' : 'truncate'
                            }`}
                          >
                            {roomTitle}
                          </h2>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* 우측: 점 세 개(⋮) 더보기 메뉴 버튼 */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsRoomMenuOpen((prev) => !prev)}
                    className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition flex items-center justify-center"
                    aria-label="채팅방 메뉴"
                  >
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                      <circle cx="12" cy="5" r="2" />
                      <circle cx="12" cy="12" r="2" />
                      <circle cx="12" cy="19" r="2" />
                    </svg>
                  </button>

                  {isRoomMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setIsRoomMenuOpen(false)}
                      />

                      <div className="absolute right-0 mt-1.5 w-44 bg-white border border-gray-200 rounded-2xl shadow-xl py-1.5 z-50 text-xs font-bold text-gray-700 overflow-hidden">
                        {/* 1. 대화 멤버 수 및 멤버 확인 */}
                        <button
                          type="button"
                          onClick={() => {
                            setIsRoomMenuOpen(false);
                            setIsMemberListOpen((prev) => !prev);
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-gray-50 flex items-center justify-between transition"
                        >
                          <span className="flex items-center gap-2">
                            <span>👥</span>
                            <span>대화 멤버</span>
                          </span>
                          <span className="px-2 py-0.5 bg-blue-50 text-blue-600 rounded-full text-[11px] font-extrabold">
                            {roomMembers.length}명
                          </span>
                        </button>

                        {/* 2. 친구 초대하기 */}
                        <button
                          type="button"
                          onClick={async () => {
                            setIsRoomMenuOpen(false);
                            const existingIds = new Set(roomMembers.map((m) => m.user_id));
                            const { data } = await supabase
                              .from('profiles')
                              .select('id, display_name, nickname, avatar_url, email')
                              .limit(50);
                            setInvitableUsers((data || []).filter((u) => !existingIds.has(u.id)));
                            setSelectedInviteUserIds([]);
                            setInviteSearchQuery('');
                            setIsInviteModalOpen(true);
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-gray-50 flex items-center gap-2 transition"
                        >
                          <span>➕</span>
                          <span>친구 초대하기</span>
                        </button>

                        <div className="my-1 border-t border-gray-100" />

                        {/* 3. 방 나가기 / 방 삭제 */}
                        <button
                          type="button"
                          onClick={() => {
                            setIsRoomMenuOpen(false);
                            handleLeaveRoom();
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-rose-50 text-rose-600 flex items-center gap-2 transition"
                        >
                          <span>🚪</span>
                          <span>{isOwner ? '방 삭제하기' : '방 나가기'}</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* 멤버 목록 드로어 (점 세 개 메뉴에서 '대화 멤버' 클릭 시 열림) */}
              {isMemberListOpen && (
                <div className="bg-white border-b border-gray-200 px-4 py-3 space-y-2 shrink-0 z-20 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-[11px] text-gray-600">
                      참여 중인 멤버 ({roomMembers.length}명)
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsMemberListOpen(false)}
                      className="text-[11px] text-gray-400 hover:text-gray-700 font-bold"
                    >
                      닫기 ✕
                    </button>
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1.5">
                    {roomMembers.map((m) => {
                      const mName = m.profiles?.display_name || m.profiles?.nickname || '알 수 없음';
                      const isOnline = activePresenceUserIds.has(m.user_id);
                      const isRoomHost = activeRoom.owner_id === m.user_id;
                      return (
                        <div key={m.user_id} className="flex items-center justify-between py-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isOnline ? 'bg-emerald-500' : 'bg-gray-300'
                              }`}
                            />
                            <span className="font-bold text-xs text-gray-800 truncate">{mName}</span>
                            {isRoomHost && (
                              <span className="px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[9px] font-extrabold shrink-0">
                                방장
                              </span>
                            )}
                          </div>
                          {isOwner && m.user_id !== currentUser?.id && (
                            <button
                              type="button"
                              onClick={() => handleKickMember(m)}
                              className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded text-[10px] font-bold shrink-0"
                            >
                              강퇴
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 메시지 리스트 */}
              <div
                ref={chatContainerRef}
                onScroll={handleScroll}
                className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3"
              >
                {loadingMore && (
                  <div className="text-center text-[10px] text-gray-400 py-1">이전 메시지 불러오는 중...</div>
                )}

                {messages.map((msg) => {
                  const isMine = msg.sender_id === currentUser?.id;
                  const senderName =
                    msg.profiles?.display_name || msg.profiles?.nickname || '알 수 없음';
                  const isSystemNotice = msg.content.startsWith('📢 ');

                  if (isSystemNotice) {
                    return (
                      <div key={msg.id} className="flex justify-center my-2">
                        <span className="px-3 py-1 bg-gray-200/80 text-gray-600 rounded-full text-[10.5px] font-bold">
                          {msg.content}
                        </span>
                      </div>
                    );
                  }

                  const replyMatch = msg.content.match(/^↩️ \[(.*?)\]: "(.*?)"\n\n([\s\S]*)$/);
                  const replySender = replyMatch ? replyMatch[1] : null;
                  const replyQuote = replyMatch ? replyMatch[2] : null;
                  const bodyText = replyMatch ? replyMatch[3] : msg.content;

                  const isImageMsg = bodyText.startsWith('🖼️ [IMAGE]: ');
                  const isGzFileMsg = bodyText.startsWith('📎 [FILE-GZ]: ');
                  const isNormalFileMsg = bodyText.startsWith('📎 [FILE]: ');

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      {!isMine && (
                        <span className="text-[10.5px] font-bold text-gray-500 mb-1 ml-1">
                          {senderName}
                        </span>
                      )}

                      <div className={`flex items-end gap-1.5 max-w-[82%] ${isMine ? 'flex-row-reverse' : ''}`}>
                        <div
                          onClick={() => setActionMenuMsg(actionMenuMsg?.id === msg.id ? null : msg)}
                          className={`px-3 py-2 rounded-2xl text-xs leading-relaxed break-words cursor-pointer shadow-2xs ${
                            isMine
                              ? 'bg-blue-600 text-white rounded-br-sm'
                              : 'bg-white text-gray-900 border border-gray-200 rounded-bl-sm'
                          }`}
                        >
                          {replySender && (
                            <div
                              className={`mb-1.5 pb-1 border-b text-[10px] ${
                                isMine ? 'border-blue-400/50 text-blue-100' : 'border-gray-200 text-gray-500'
                              }`}
                            >
                              <div className="font-bold">↩️ {replySender}</div>
                              <div className="truncate max-w-[180px]">{replyQuote}</div>
                            </div>
                          )}

                          {isImageMsg ? (
                            <img
                              src={bodyText.replace('🖼️ [IMAGE]: ', '')}
                              alt="첨부 이미지"
                              className="max-w-[200px] sm:max-w-[240px] rounded-xl"
                            />
                          ) : isGzFileMsg ? (
                            (() => {
                              const [fName, fUrl] = bodyText.replace('📎 [FILE-GZ]: ', '').split('|');
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDownloadGzippedFile(fUrl, fName);
                                  }}
                                  className="underline font-bold flex items-center gap-1"
                                >
                                  <span>📎</span>
                                  <span>{fName}</span>
                                </button>
                              );
                            })()
                          ) : isNormalFileMsg ? (
                            (() => {
                              const [fName, fUrl] = bodyText.replace('📎 [FILE]: ', '').split('|');
                              return (
                                <a
                                  href={fUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="underline font-bold flex items-center gap-1"
                                >
                                  <span>📎</span>
                                  <span>{fName}</span>
                                </a>
                              );
                            })()
                          ) : (
                            <span className="whitespace-pre-wrap">{bodyText}</span>
                          )}
                        </div>

                        <span className="text-[9.5px] text-gray-400 shrink-0">
                          {new Date(msg.created_at).toLocaleTimeString('ko-KR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      {/* 메시지 액션 메뉴 (답장/복사/수정/삭제) */}
                      {actionMenuMsg?.id === msg.id && (
                        <div className="mt-1 flex items-center gap-1 bg-white border border-gray-200 rounded-xl px-2 py-1 shadow-md text-[10.5px] font-bold">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingTo({
                                id: msg.id,
                                senderName,
                                content: msg.content,
                              });
                              setEditingMsg(null);
                              setActionMenuMsg(null);
                              inputRef.current?.focus();
                            }}
                            className="px-2 py-0.5 hover:bg-gray-100 rounded text-gray-700"
                          >
                            답장
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.content)}
                            className="px-2 py-0.5 hover:bg-gray-100 rounded text-gray-700"
                          >
                            복사
                          </button>
                          {isMine && !isImageMsg && !isGzFileMsg && !isNormalFileMsg && (
                            <button
                              type="button"
                              onClick={() => startEditingMessage(msg)}
                              className="px-2 py-0.5 hover:bg-gray-100 rounded text-blue-600"
                            >
                              수정
                            </button>
                          )}
                          {(isMine || isOwner) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(msg.id)}
                              className="px-2 py-0.5 hover:bg-rose-50 rounded text-rose-600"
                            >
                              삭제
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* 멘션 자동완성 팝업 */}
              {showMentionMenu && mentionOptions.length > 0 && (
                <div className="mx-3 mb-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-36 overflow-y-auto divide-y divide-gray-100">
                  {mentionOptions.map((opt, idx) => {
                    const label = opt.isAll
                      ? '@all (전체 알림)'
                      : `@${opt.profiles?.display_name || opt.profiles?.nickname || '익명'}`;
                    return (
                      <button
                        key={opt.isAll ? 'all' : opt.user_id}
                        type="button"
                        onClick={() => insertMention(opt)}
                        className={`w-full px-3 py-2 text-left text-xs font-bold ${
                          idx === mentionSelectedIndex ? 'bg-blue-50 text-blue-600' : 'text-gray-700'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 답장 / 수정 배너 */}
              {(replyingTo || editingMsg) && (
                <div className="px-3.5 py-2 bg-gray-100 border-t border-gray-200 flex items-center justify-between text-[11px] shrink-0">
                  <div className="truncate text-gray-700">
                    {replyingTo ? (
                      <>
                        <span className="font-extrabold text-blue-600">↩️ {replyingTo.senderName}</span>님에게 답장 중
                      </>
                    ) : (
                      <span className="font-extrabold text-amber-600">✏️ 메시지 수정 중</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyingTo(null);
                      setEditingMsg(null);
                      setInputMessage('');
                    }}
                    className="text-gray-400 hover:text-gray-700 font-bold ml-2 shrink-0"
                  >
                    취소 ✕
                  </button>
                </div>
              )}

              {/* 하단 메시지 입력창 (작고 깔끔한 text-xs 폰트 적용) */}
              <form
                onSubmit={handleSendMessage}
                className="p-2.5 bg-white border-t border-gray-200 flex items-center gap-1.5 shrink-0"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="p-2 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition shrink-0 disabled:opacity-40"
                  title="파일 첨부"
                >
                  <ClipIcon className="w-4 h-4" />
                </button>

                <input
                  ref={inputRef}
                  type="text"
                  value={inputMessage}
                  onChange={handleInputChange}
                  onKeyDown={handleKeyDown}
                  placeholder="메시지 입력 (@멘션)"
                  className="flex-1 min-w-0 px-3 py-2 bg-gray-100 border border-transparent focus:border-blue-500 focus:bg-white rounded-xl text-xs text-gray-900 placeholder:text-xs focus:outline-none transition"
                />

                <button
                  type="submit"
                  disabled={!inputMessage.trim() || sending}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-bold rounded-xl text-xs transition shrink-0"
                >
                  전송
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* ================= 1:1 대화 상대 검색 모달 ================= */}
      {isSearchModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-sm space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-sm text-gray-900">1:1 대화 시작</h3>
              <button
                type="button"
                onClick={() => setIsSearchModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSearchUsers} className="flex gap-1.5">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="닉네임 검색"
                className="flex-1 px-3 py-2 bg-gray-100 rounded-xl text-xs text-gray-900 focus:outline-none"
              />
              <button
                type="submit"
                disabled={searching}
                className="px-3.5 py-2 bg-blue-600 text-white font-bold rounded-xl text-xs shrink-0"
              >
                {searching ? '...' : '검색'}
              </button>
            </form>

            <div className="max-h-56 overflow-y-auto divide-y divide-gray-100">
              {searchResults.map((u) => {
                const name = u.display_name || u.nickname || '익명';
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => handleStartDirectChat(u)}
                    className="w-full py-2.5 px-2 text-left hover:bg-gray-50 flex items-center justify-between rounded-xl"
                  >
                    <span className="font-bold text-xs text-gray-900">{name}</span>
                    <span className="text-[11px] font-bold text-blue-600">대화하기</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= 그룹 대화방 생성 모달 ================= */}
      {isGroupModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateGroupRoom}
            className="bg-white rounded-3xl p-5 w-full max-w-sm space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-black text-sm text-gray-900">그룹 대화방 만들기</h3>
              <button
                type="button"
                onClick={() => setIsGroupModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 font-bold"
              >
                ✕
              </button>
            </div>

            <input
              type="text"
              value={groupNameInput}
              onChange={(e) => setGroupNameInput(e.target.value)}
              placeholder="그룹방 제목 (선택)"
              className="w-full px-3 py-2 bg-gray-100 rounded-xl text-xs text-gray-900 focus:outline-none"
            />

            <input
              type="text"
              value={groupSearchQuery}
              onChange={(e) => setGroupSearchQuery(e.target.value)}
              placeholder="멤버 닉네임 필터링"
              className="w-full px-3 py-2 bg-gray-100 rounded-xl text-xs text-gray-900 focus:outline-none"
            />

            <div className="max-h-48 overflow-y-auto space-y-1">
              {availableGroupUsers
                .filter((u) => {
                  const n = u.display_name || u.nickname || '';
                  return n.toLowerCase().includes(groupSearchQuery.toLowerCase());
                })
                .map((u) => {
                  const name = u.display_name || u.nickname || '익명';
                  const checked = selectedGroupUserIds.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className="flex items-center justify-between p-2 rounded-xl hover:bg-gray-50 cursor-pointer"
                    >
                      <span className="font-bold text-xs text-gray-800">{name}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedGroupUserIds((prev) =>
                            checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                          )
                        }
                      />
                    </label>
                  );
                })}
            </div>

            <button
              type="submit"
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-xl text-xs"
            >
              대화방 생성 ({selectedGroupUserIds.length}명)
            </button>
          </form>
        </div>
      )}

      {/* ================= 기존 대화방 친구 초대 모달 ================= */}
      {isInviteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-sm space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-sm text-gray-900">친구 초대하기</h3>
              <button
                type="button"
                onClick={() => setIsInviteModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 font-bold"
              >
                ✕
              </button>
            </div>

            <input
              type="text"
              value={inviteSearchQuery}
              onChange={(e) => setInviteSearchQuery(e.target.value)}
              placeholder="닉네임 필터링"
              className="w-full px-3 py-2 bg-gray-100 rounded-xl text-xs text-gray-900 focus:outline-none"
            />

            <div className="max-h-48 overflow-y-auto space-y-1">
              {invitableUsers
                .filter((u) => {
                  const n = u.display_name || u.nickname || '';
                  return n.toLowerCase().includes(inviteSearchQuery.toLowerCase());
                })
                .map((u) => {
                  const name = u.display_name || u.nickname || '익명';
                  const checked = selectedInviteUserIds.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className="flex items-center justify-between p-2 rounded-xl hover:bg-gray-50 cursor-pointer"
                    >
                      <span className="font-bold text-xs text-gray-800">{name}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedInviteUserIds((prev) =>
                            checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                          )
                        }
                      />
                    </label>
                  );
                })}
            </div>

            <button
              type="button"
              onClick={handleInviteMembers}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-xl text-xs"
            >
              초대하기 ({selectedInviteUserIds.length}명)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

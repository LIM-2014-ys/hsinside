'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';

export default function StandaloneGroupCallPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewMode] = useState('lobby');
  const [callId, setCallId] = useState('');
  const [callTitle, setCallTitle] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [isHost, setIsHost] = useState(false);

  const [inviteConfirmRoom, setInviteConfirmRoom] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [selectedInvitees, setSelectedInvitees] = useState([]);
  const [searching, setSearching] = useState(false);

  const [participants, setParticipants] = useState([]);
  const [isMuted, setIsMuted] = useState(false);
  const [hasMic, setHasMic] = useState(true);
  const [callDuration, setCallDuration] = useState(0);
  const [toast, setToast] = useState({ type: '', text: '' });

  const localStreamRef = useRef(null);
  const peersRef = useRef(new Map());
  const remoteAudiosRef = useRef(new Map());
  const pendingCandidatesRef = useRef(new Map());
  const channelRef = useRef(null);

  const showToast = (text, type = 'success') => {
    setToast({ type, text });
    setTimeout(() => setToast({ type: '', text: '' }), 3500);
  };

  const extractRoomCodeFromUrl = () => {
    if (typeof window === 'undefined') return null;
    const rawSearch = window.location.search;
    if (!rawSearch || rawSearch.length <= 1) return null;

    const params = new URLSearchParams(rawSearch);
    if (params.get('room')) {
      return params.get('room').trim().toUpperCase();
    }

    const firstKey = rawSearch.slice(1).split('&')[0].split('=')[0];
    return firstKey ? decodeURIComponent(firstKey).trim().toUpperCase() : null;
  };

  const verifyRoomExists = useCallback(async (roomCode) => {
    if (!roomCode) return null;
    const cleanCode = roomCode.trim().toUpperCase();

    const { data, error } = await supabase
      .from('voice_call_rooms')
      .select('id, title, host_id, is_active')
      .eq('id', cleanCode)
      .eq('is_active', true)
      .maybeSingle();

    if (error || !data) {
      return null;
    }
    return data;
  }, []);

  useEffect(() => {
    let isMounted = true;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (session?.user) {
        setCurrentUser(session.user);
        setLoading(false);
      } else if (event === 'SIGNED_OUT') {
        setCurrentUser(null);
        setLoading(false);
        router.replace('/');
      }
    });

    const checkSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!isMounted) return;

      if (session?.user) {
        setCurrentUser(session.user);
        setLoading(false);
        return;
      }

      setTimeout(async () => {
        if (!isMounted) return;
        const { data: { user } } = await supabase.auth.getUser();
        if (!isMounted) return;

        if (user) {
          setCurrentUser(user);
          setLoading(false);
        } else {
          setLoading(false);
          router.replace('/');
        }
      }, 600);
    };

    checkSession();

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, [router]);

  useEffect(() => {
    if (!currentUser || loading) return;

    const detectedCode = extractRoomCodeFromUrl();
    if (!detectedCode) return;

    const checkInvitedRoom = async () => {
      const validRoom = await verifyRoomExists(detectedCode);
      if (!validRoom) {
        showToast('존재하지 않거나 이미 종료된 통화방입니다.', 'error');
        window.history.replaceState({}, '', '/call');
        router.replace('/call');
        return;
      }

      setInviteConfirmRoom({
        id: validRoom.id,
        title: validRoom.title,
      });
    };

    checkInvitedRoom();
  }, [currentUser, loading, verifyRoomExists, router]);

  useEffect(() => {
    if (viewMode !== 'in-call' || participants.length < 2) {
      setCallDuration(0);
      return;
    }
    const timer = setInterval(() => setCallDuration((prev) => prev + 1), 1000);
    return () => clearInterval(timer);
  }, [viewMode, participants.length]);

  const formatTime = (sec) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const closePeer = useCallback((targetUserId) => {
    const pc = peersRef.current.get(targetUserId);
    if (pc) {
      pc.close();
      peersRef.current.delete(targetUserId);
    }
    const audioEl = remoteAudiosRef.current.get(targetUserId);
    if (audioEl) {
      audioEl.srcObject = null;
      audioEl.remove();
      remoteAudiosRef.current.delete(targetUserId);
    }
    pendingCandidatesRef.current.delete(targetUserId);
  }, []);

  const leaveCall = useCallback(async () => {
    const closingCallId = callId;
    const amIHost = isHost;
    const remainingOthers = participants.filter((p) => p.userId !== currentUser?.id).length;

    peersRef.current.forEach((_, uid) => closePeer(uid));
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (channelRef.current) {
      channelRef.current.untrack();
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    if (closingCallId && (amIHost || remainingOthers === 0)) {
      await supabase
        .from('voice_call_rooms')
        .update({ is_active: false })
        .eq('id', closingCallId);
    }

    setParticipants([]);
    setIsMuted(false);
    setHasMic(true);
    setIsHost(false);
    setCallId('');
    setCallTitle('');
    setViewMode('lobby');
    window.history.replaceState({}, '', '/call');
    showToast('통화가 종료되었습니다.', 'error');
  }, [callId, isHost, participants, currentUser, closePeer]);

  useEffect(() => {
    return () => {
      peersRef.current.forEach((_, uid) => closePeer(uid));
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (channelRef.current) {
        channelRef.current.untrack();
        supabase.removeChannel(channelRef.current);
      }
    };
  }, [closePeer]);

  const getOrCreatePeer = useCallback(
    (targetUserId, myUserId) => {
      if (peersRef.current.has(targetUserId)) {
        return peersRef.current.get(targetUserId);
      }

      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      });

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current);
        });
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && channelRef.current) {
          channelRef.current.send({
            type: 'broadcast',
            event: 'ICE_CANDIDATE',
            payload: {
              from: myUserId,
              to: targetUserId,
              candidate: event.candidate,
            },
          });
        }
      };

      pc.ontrack = (event) => {
        if (!event.streams[0]) return;
        let audioEl = remoteAudiosRef.current.get(targetUserId);
        if (!audioEl) {
          audioEl = document.createElement('audio');
          audioEl.autoplay = true;
          audioEl.playsInline = true;
          document.body.appendChild(audioEl);
          remoteAudiosRef.current.set(targetUserId, audioEl);
        }
        audioEl.srcObject = event.streams[0];
      };

      pc.onconnectionstatechange = () => {
        if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
          closePeer(targetUserId);
        }
      };

      peersRef.current.set(targetUserId, pc);
      return pc;
    },
    [closePeer]
  );

  const sendCallPushNotifications = async (targetRoomId, roomTitleText, targets) => {
    if (!targets || targets.length === 0 || !currentUser) return;

    const myName =
      currentUser.user_metadata?.display_name ||
      currentUser.user_metadata?.nickname ||
      '누군가';

    const callUrl = `/call?${targetRoomId}`;

    await Promise.allSettled(
      targets
        .filter((u) => u.email && u.id !== currentUser.id)
        .map((u) =>
          fetch('/api/push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              targetEmail: u.email,
              title: `📞 ${myName}님의 그룹 음성 통화 초대`,
              body: `"${roomTitleText}" 통화방에 초대되었습니다. 눌러서 바로 참여하세요!`,
              tag: `call-${targetRoomId}`,
              renotify: true,
              url: callUrl,
            }),
          })
        )
    );
  };

  const enterCallRoom = async (targetRoomId, roomTitleText, inviteesToNotify = [], createdAsHost = false) => {
    if (!currentUser || !targetRoomId.trim()) return;

    let micAvailable = false;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('보안 연결(HTTPS 또는 localhost)이 아니어서 듣기 전용으로 입장합니다.', 'error');
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        localStreamRef.current = stream;
        micAvailable = true;
      } catch (firstErr) {
        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
          localStreamRef.current = fallbackStream;
          micAvailable = true;
        } catch (err) {
          if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
            showToast('마이크 권한이 차단되어 듣기 전용으로 입장합니다.', 'error');
          } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
            showToast('연결된 마이크가 없어 듣기 전용으로 입장합니다.', 'error');
          } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
            showToast('다른 앱이 마이크를 사용 중이어서 듣기 전용으로 입장합니다.', 'error');
          } else {
            showToast(`마이크 연결 실패(${err.name}) - 듣기 전용으로 입장합니다.`, 'error');
          }
        }
      }
    }

    setHasMic(micAvailable);
    setIsMuted(!micAvailable);
    setIsHost(createdAsHost);

    const cleanRoomId = targetRoomId.trim().toUpperCase();
    const finalTitle = roomTitleText.trim() || `통화방 #${cleanRoomId}`;
    setCallId(cleanRoomId);
    setCallTitle(finalTitle);
    setViewMode('in-call');

    window.history.replaceState({}, '', `/call?${cleanRoomId}`);

    const myName =
      currentUser.user_metadata?.display_name ||
      currentUser.user_metadata?.nickname ||
      currentUser.email?.split('@')[0] ||
      '참여자';

    const channel = supabase.channel(`standalone-voice-${cleanRoomId}`, {
      config: { presence: { key: currentUser.id } },
    });
    channelRef.current = channel;

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const list = Object.entries(state).map(([uid, presences]) => {
          const latest = presences[presences.length - 1] || {};
          return {
            userId: uid,
            name: latest.name || '참여자',
            isMuted: !!latest.isMuted,
          };
        });
        setParticipants(list);
      })
      .on('presence', { event: 'join' }, async ({ key: joinedUserId }) => {
        if (joinedUserId === currentUser.id) return;
        try {
          const pc = getOrCreatePeer(joinedUserId, currentUser.id);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);

          channel.send({
            type: 'broadcast',
            event: 'WEBRTC_OFFER',
            payload: {
              from: currentUser.id,
              to: joinedUserId,
              offer,
            },
          });
        } catch (err) {
          console.error('Offer 오류:', err);
        }
      })
      .on('presence', { event: 'leave' }, ({ key: leftUserId }) => {
        if (leftUserId !== currentUser.id) {
          closePeer(leftUserId);
        }
      })
      .on('broadcast', { event: 'WEBRTC_OFFER' }, async ({ payload }) => {
        if (payload.to !== currentUser.id) return;
        try {
          const pc = getOrCreatePeer(payload.from, currentUser.id);
          await pc.setRemoteDescription(new RTCSessionDescription(payload.offer));

          const queued = pendingCandidatesRef.current.get(payload.from) || [];
          for (const cand of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          }
          pendingCandidatesRef.current.delete(payload.from);

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          channel.send({
            type: 'broadcast',
            event: 'WEBRTC_ANSWER',
            payload: {
              from: currentUser.id,
              to: payload.from,
              answer,
            },
          });
        } catch (err) {
          console.error('Answer 생성 오류:', err);
        }
      })
      .on('broadcast', { event: 'WEBRTC_ANSWER' }, async ({ payload }) => {
        if (payload.to !== currentUser.id) return;
        try {
          const pc = peersRef.current.get(payload.from);
          if (!pc) return;
          await pc.setRemoteDescription(new RTCSessionDescription(payload.answer));

          const queued = pendingCandidatesRef.current.get(payload.from) || [];
          for (const cand of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          }
          pendingCandidatesRef.current.delete(payload.from);
        } catch (err) {
          console.error('Answer 적용 오류:', err);
        }
      })
      .on('broadcast', { event: 'ICE_CANDIDATE' }, async ({ payload }) => {
        if (payload.to !== currentUser.id) return;
        try {
          const pc = peersRef.current.get(payload.from);
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
          } else {
            const prev = pendingCandidatesRef.current.get(payload.from) || [];
            pendingCandidatesRef.current.set(payload.from, [...prev, payload.candidate]);
          }
        } catch (err) {
          console.error('ICE 오류:', err);
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            user_id: currentUser.id,
            name: myName,
            isMuted: !micAvailable,
          });

          if (inviteesToNotify.length > 0) {
            await sendCallPushNotifications(cleanRoomId, finalTitle, inviteesToNotify);
            showToast(`${inviteesToNotify.length}명에게 통화 초대 알림을 보냈습니다!`);
          }
        }
      });
  };

  const handleAcceptInvitePopup = async () => {
    if (!inviteConfirmRoom) return;
    const targetRoom = inviteConfirmRoom;
    setInviteConfirmRoom(null);

    const stillValid = await verifyRoomExists(targetRoom.id);
    if (!stillValid) {
      showToast('그사이 통화방이 종료되었습니다.', 'error');
      window.history.replaceState({}, '', '/call');
      router.replace('/call');
      return;
    }

    await enterCallRoom(stillValid.id, stillValid.title, [], false);
  };

  const handleDeclineInvitePopup = () => {
    setInviteConfirmRoom(null);
    setJoinCodeInput('');
    window.history.replaceState({}, '', '/call');
    router.replace('/call');
  };

  const handleCreateCallRoom = async (e) => {
    e.preventDefault();
    if (!currentUser) return;

    const generatedId = Math.random().toString(36).substring(2, 8).toUpperCase();
    const myName =
      currentUser.user_metadata?.display_name ||
      currentUser.user_metadata?.nickname ||
      '누군가';
    const finalTitle = callTitle.trim() || `${myName}님의 음성 통화방`;

    const { error } = await supabase.from('voice_call_rooms').insert([
      {
        id: generatedId,
        title: finalTitle,
        host_id: currentUser.id,
        is_active: true,
      },
    ]);

    if (error) {
      console.error('통화방 생성 DB 오류:', error);
      showToast('통화방 생성에 실패했습니다.', 'error');
      return;
    }

    await enterCallRoom(generatedId, finalTitle, selectedInvitees, true);
  };

  const handleJoinByCode = async (e) => {
    e.preventDefault();
    if (!joinCodeInput.trim()) {
      showToast('통화방 코드를 입력해 주세요.', 'error');
      return;
    }

    const code = joinCodeInput.trim().toUpperCase();
    const validRoom = await verifyRoomExists(code);

    if (!validRoom) {
      showToast('존재하지 않거나 이미 종료된 통화방입니다.', 'error');
      return;
    }

    await enterCallRoom(validRoom.id, validRoom.title, [], false);
  };

  const handleSearchUsers = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim() || !currentUser) return;

    setSearching(true);
    try {
      const { data } = await supabase
        .from('profiles')
        .select('id, display_name, nickname, email, avatar_url')
        .neq('id', currentUser.id)
        .or(`display_name.ilike.%${searchQuery.trim()}%,nickname.ilike.%${searchQuery.trim()}%`)
        .limit(10);

      setSearchResults(data || []);
    } catch (err) {
      console.error('유저 검색 오류:', err);
    } finally {
      setSearching(false);
    }
  };

  const toggleInvitee = (userObj) => {
    setSelectedInvitees((prev) => {
      const exists = prev.some((u) => u.id === userObj.id);
      if (exists) return prev.filter((u) => u.id !== userObj.id);
      return [...prev, userObj];
    });
  };

  const handleInviteMoreInCall = async (userObj) => {
    await sendCallPushNotifications(callId, callTitle, [userObj]);
    const name = userObj.display_name || userObj.nickname || '유저';
    showToast(`${name}님에게 통화 알림을 보냈습니다!`);
  };

  const copyInviteLink = () => {
    const shareUrl = `${window.location.origin}/call?${callId}`;
    navigator.clipboard.writeText(shareUrl);
    showToast('초대 링크가 복사되었습니다.');
  };

  const handleToggleMute = async () => {
    if (!hasMic || !localStreamRef.current || !currentUser) {
      showToast('사용 가능한 마이크가 연결되어 있지 않습니다.', 'error');
      return;
    }
    const track = localStreamRef.current.getAudioTracks()[0];
    if (!track) return;

    track.enabled = !track.enabled;
    const nextMuted = !track.enabled;
    setIsMuted(nextMuted);

    const myName =
      currentUser.user_metadata?.display_name ||
      currentUser.user_metadata?.nickname ||
      currentUser.email?.split('@')[0] ||
      '참여자';

    await channelRef.current?.track({
      user_id: currentUser.id,
      name: myName,
      isMuted: nextMuted,
    });
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-gray-50 text-gray-500 flex items-center justify-center text-xs font-bold">
        🎙️ 통화 시스템 준비 중...
      </div>
    );
  }

  return (
    <div
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
      className="fixed inset-0 z-50 bg-gray-50 text-gray-900 flex flex-col font-sans text-xs overflow-hidden select-none"
    >
      {toast.text && (
        <div
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 1rem)' }}
          className={`fixed left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl text-xs font-bold shadow-lg ${
            toast.type === 'error' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* 초대 링크(?룸번호) 접속 시 참여 확인 팝업 */}
      {inviteConfirmRoom && viewMode === 'lobby' && (
        <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-3xl p-6 w-full max-w-xs text-center space-y-5 shadow-2xl">
            <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center text-2xl mx-auto">
              📞
            </div>

            <div className="space-y-1.5">
              <span className="inline-block px-2.5 py-0.5 bg-emerald-50 text-emerald-700 font-extrabold rounded-full text-[10px]">
                코드: {inviteConfirmRoom.id}
              </span>
              <h2 className="font-black text-base text-gray-900 break-keep">
                &ldquo;{inviteConfirmRoom.title}&rdquo;에 참여하시겠습니까?
              </h2>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                참여하기를 누르면 마이크가 연결되며 실시간 음성 통화에 바로 합류합니다.
              </p>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleDeclineInvitePopup}
                className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl text-xs transition"
              >
                아니요
              </button>
              <button
                type="button"
                onClick={handleAcceptInvitePopup}
                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl text-xs transition shadow-sm"
              >
                참여하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 상단 네비게이션 */}
      <div className="px-4 py-3.5 border-b border-gray-200 flex items-center justify-between shrink-0 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-lg shrink-0">🎙️</span>
          <div className="min-w-0">
            <h1 className="font-black text-sm text-gray-900 truncate">그룹 음성 통화</h1>
            <p className="text-[10px] text-gray-500 truncate">
              {viewMode === 'in-call' ? `방 코드: ${callId}` : '실시간 그룹 음성 채널'}
            </p>
          </div>
        </div>

        <Link
          href="/"
          className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-[11px] transition shrink-0"
        >
          홈으로
        </Link>
      </div>

      {/* 1. 로비 화면 */}
      {viewMode === 'lobby' && (
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col items-center justify-center">
          <div className="w-full max-w-md space-y-5">
            <form
              onSubmit={handleCreateCallRoom}
              className="bg-white border border-gray-200 rounded-3xl p-5 space-y-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-black text-sm text-emerald-700">📞 새 그룹 통화 시작하기</h2>
                <span className="text-[10px] text-gray-400">알림 자동 발송</span>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-gray-500 mb-1">통화방 이름</label>
                <input
                  type="text"
                  placeholder="통화방 이름 입력 (선택)"
                  value={callTitle}
                  onChange={(e) => setCallTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:outline-none focus:border-emerald-500 focus:bg-white"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] font-bold text-gray-500">
                  푸시 알림으로 초대할 친구 검색 ({selectedInvitees.length}명 선택됨)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="닉네임 검색"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSearchUsers(e);
                      }
                    }}
                    className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:outline-none focus:border-emerald-500 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleSearchUsers}
                    disabled={searching}
                    className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs transition shrink-0"
                  >
                    {searching ? '...' : '검색'}
                  </button>
                </div>

                {selectedInvitees.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selectedInvitees.map((u) => {
                      const name = u.display_name || u.nickname || '익명';
                      return (
                        <span
                          key={u.id}
                          onClick={() => toggleInvitee(u)}
                          className="px-2.5 py-1 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-full text-[10px] font-bold cursor-pointer hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 transition"
                        >
                          @{name} ✕
                        </span>
                      );
                    })}
                  </div>
                )}

                {searchResults.length > 0 && (
                  <div className="max-h-36 overflow-y-auto space-y-1.5 bg-gray-50 p-2 rounded-2xl border border-gray-200">
                    {searchResults.map((u) => {
                      const name = u.display_name || u.nickname || '익명';
                      const isSelected = selectedInvitees.some((item) => item.id === u.id);
                      return (
                        <div
                          key={u.id}
                          onClick={() => toggleInvitee(u)}
                          className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition ${
                            isSelected ? 'bg-emerald-50 border border-emerald-200' : 'hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center font-black text-[10px] shrink-0">
                              {name[0]}
                            </div>
                            <span className="font-bold text-xs text-gray-900 truncate">{name}</span>
                          </div>
                          <span className="text-[10px] font-bold text-emerald-600">
                            {isSelected ? '✓ 선택됨' : '+ 초대'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="submit"
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl text-xs transition shadow-sm"
              >
                🎙️ 통화방 열고 알림 보내기
              </button>
            </form>

            <form
              onSubmit={handleJoinByCode}
              className="bg-white border border-gray-200 rounded-3xl p-5 space-y-3 shadow-sm"
            >
              <h2 className="font-black text-xs text-gray-700">🔑 초대 코드로 합류하기</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="방 코드 6자리 입력"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  className="flex-1 px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 uppercase tracking-wider focus:outline-none focus:border-sky-500 focus:bg-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-black rounded-xl text-xs transition shrink-0"
                >
                  참여
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. 실시간 그룹 통화방 화면 */}
      {viewMode === 'in-call' && (
        <div className="flex-1 flex flex-col justify-between p-4 sm:p-5 overflow-hidden">
          <div className="flex items-center justify-between bg-white border border-gray-200 rounded-2xl px-4 py-3 gap-2 shadow-xs">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping shrink-0" />
                <h2 className="font-black text-sm text-gray-900 truncate">{callTitle}</h2>
              </div>
              <p className="text-[10px] text-gray-500 mt-0.5 truncate">
                초대 코드: <strong className="text-emerald-600">{callId}</strong> · 참여 {participants.length}명
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-extrabold text-emerald-600 mr-1">
                {participants.length >= 2 ? formatTime(callDuration) : '대기 중'}
              </span>
              <button
                onClick={copyInviteLink}
                className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-[10.5px] transition"
              >
                🔗 링크 복사
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto py-6 flex items-center justify-center">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 w-full max-w-xl">
              {participants.map((p) => {
                const isMe = p.userId === currentUser?.id;
                return (
                  <div
                    key={p.userId}
                    className={`p-5 rounded-3xl border flex flex-col items-center justify-center space-y-3 transition ${
                      p.isMuted
                        ? 'bg-gray-100 border-gray-200 opacity-80'
                        : 'bg-white border-emerald-300 shadow-md shadow-emerald-100/60'
                    }`}
                  >
                    <div className="relative">
                      <div className="w-16 h-16 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xl font-black">
                        {p.name[0]}
                      </div>
                      <span
                        className={`absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center text-xs text-white shadow ${
                          p.isMuted ? 'bg-rose-500' : 'bg-emerald-500'
                        }`}
                      >
                        {p.isMuted ? '🔇' : '🎙️'}
                      </span>
                    </div>

                    <div className="text-center">
                      <div className="font-bold text-xs text-gray-900 truncate max-w-[120px]">
                        {p.name} {isMe && <span className="text-emerald-600">(나)</span>}
                      </div>
                      <div className="text-[10px] text-gray-500 mt-0.5">
                        {p.isMuted ? (isMe && !hasMic ? '듣기 전용' : '음소거됨') : '음성 연결됨'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="max-w-xl w-full mx-auto mb-4 bg-white border border-gray-200 rounded-2xl p-3 space-y-2 shadow-xs">
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="추가 초대할 닉네임 검색"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSearchUsers(e);
                  }
                }}
                className="flex-1 px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:outline-none focus:bg-white"
              />
              <button
                type="button"
                onClick={handleSearchUsers}
                className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-[11px] shrink-0"
              >
                검색
              </button>
            </div>

            {searchResults.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {searchResults.map((u) => {
                  const name = u.display_name || u.nickname || '익명';
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => handleInviteMoreInCall(u)}
                      className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-full text-[10.5px] font-bold text-emerald-700 shrink-0 transition"
                    >
                      🔔 {name} 알림 초대
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-4 pt-3 border-t border-gray-200 bg-white -mx-4 sm:-mx-5 px-4 pb-2 shrink-0">
            <button
              onClick={handleToggleMute}
              disabled={!hasMic}
              className={`px-6 py-3.5 rounded-2xl font-bold text-xs flex items-center gap-2 transition disabled:opacity-40 ${
                isMuted
                  ? 'bg-amber-400 text-gray-900'
                  : 'bg-gray-100 hover:bg-gray-200 text-gray-800'
              }`}
            >
              <span>{isMuted ? '🔇' : '🎙️'}</span>
              <span>{!hasMic ? '마이크 없음' : isMuted ? '음소거 해제' : '마이크 끄기'}</span>
            </button>

            <button
              onClick={leaveCall}
              className="px-6 py-3.5 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-2xl text-xs flex items-center gap-2 transition shadow-sm"
            >
              <span>📵</span>
              <span>통화 나가기</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

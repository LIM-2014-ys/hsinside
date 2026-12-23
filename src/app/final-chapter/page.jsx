'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';

// 졸업식 일시: 2026년 12월 30일 오전 9시 40분 (KST)
const GRADUATION_DATE = new Date('2026-12-30T09:40:00+09:00');
const DEV_EMAIL = 'treetowood@goedu.kr';

// 허용 이메일 정규식: 2026ys68[01~24]@goe.go.kr 또는 treetowood@goedu.kr
const isAllowedEmail = (email) => {
  if (!email) return false;
  const lower = email.toLowerCase().trim();
  if (lower === DEV_EMAIL) return true;
  const match = lower.match(/^2026ys68(\d{2})@goe\.go\.kr$/);
  if (!match) return false;
  const num = Number(match[1]);
  return num >= 1 && num <= 24;
};

// 이메일에서 번호(1~24) 자동 추출
const extractStudentNumber = (email) => {
  if (!email) return null;
  const match = email.toLowerCase().trim().match(/^2026ys68(\d{2})@goe\.go\.kr$/);
  if (!match) return null;
  const num = Number(match[1]);
  return num >= 1 && num <= 24 ? num : null;
};

// 1~24번 기본 슬롯 생성
const BASE_STUDENT_SLOTS = Array.from({ length: 24 }, (_, i) => {
  const num = i + 1;
  const padded = String(num).padStart(2, '0');
  return {
    id: `2026ys68${padded}@goe.go.kr`,
    number: num,
    defaultLabel: `${padded}번`,
    isDev: false,
  };
});

// Egress 절약을 위한 이미지 압축 함수
const compressImage = (file) =>
  new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const MAX = 1024;
      let { width, height } = img;
      if (width > MAX || height > MAX) {
        if (width > height) {
          height = Math.round((height * MAX) / width);
          width = MAX;
        } else {
          width = Math.round((width * MAX) / height);
          height = MAX;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size < file.size) {
            resolve(new File([blob], `${Date.now()}.webp`, { type: 'image/webp' }));
          } else {
            resolve(file);
          }
        },
        'image/webp',
        0.72
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });

export default function FinalChapterPage() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);

  // 동의 & 내 프로필 상태
  const [hasAgreed, setHasAgreed] = useState(false);
  const [agreedAge14, setAgreedAge14] = useState(false);
  const [agreedPortrait, setAgreedPortrait] = useState(false);
  const [myNickname, setMyNickname] = useState('');
  const [myNumber, setMyNumber] = useState('');
  const [savingConsent, setSavingConsent] = useState(false);

  // 카운트다운 / 졸업 후 경과 시간 상태
  const [timeState, setTimeState] = useState({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    isFinished: false,
  });

  // 화면 탭: 'rolling' (롤링페이퍼) | 'album' (이미지 전용 앨범)
  const [activeTab, setActiveTab] = useState('rolling');

  // 동의 완료된 멤버 목록
  const [membersMap, setMembersMap] = useState({});
  const [selectedRecipient, setSelectedRecipient] = useState('all');

  // 롤링페이퍼 메시지 상태
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [text, setText] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef(null);

  // 이미지 전용 앨범 상태
  const [albumPhotos, setAlbumPhotos] = useState([]);
  const [loadingAlbum, setLoadingAlbum] = useState(false);
  const [albumFile, setAlbumFile] = useState(null);
  const [albumPreview, setAlbumPreview] = useState(null);
  const [albumCaption, setAlbumCaption] = useState('');
  const [uploadingAlbum, setUploadingAlbum] = useState(false);
  const albumInputRef = useRef(null);

  const [lightboxImage, setLightboxImage] = useState(null);

  // 1. 로그인, 이메일 권한, 기존 동의 여부 확인
  useEffect(() => {
    const checkUser = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const currentUser = session?.user || null;
      const email = currentUser?.email?.toLowerCase().trim() || '';

      setUser(currentUser);
      const allowed = isAllowedEmail(email);
      setIsAuthorized(allowed);

      if (allowed) {
        const autoNum = extractStudentNumber(email);
        if (autoNum) setMyNumber(String(autoNum));

        const cacheKey = `fc_consent_${email}`;
        try {
          const cached = localStorage.getItem(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached);
            if (parsed.agreed_age_14 && parsed.agreed_portrait && parsed.nickname) {
              setMyNickname(parsed.nickname);
              if (parsed.student_number) setMyNumber(String(parsed.student_number));
              setHasAgreed(true);
            }
          }
        } catch {}

        const { data: members } = await supabase
          .from('final_chapter_members')
          .select('email, student_number, nickname, agreed_age_14, agreed_portrait');

        if (members) {
          const map = {};
          members.forEach((m) => {
            const lower = m.email.toLowerCase().trim();
            map[lower] = m;
            if (lower === email && m.agreed_age_14 && m.agreed_portrait) {
              setMyNickname(m.nickname);
              if (m.student_number) setMyNumber(String(m.student_number));
              setHasAgreed(true);
              try {
                localStorage.setItem(cacheKey, JSON.stringify(m));
              } catch {}
            }
          });
          setMembersMap(map);
        }

        const defaultNick =
          currentUser?.user_metadata?.display_name ||
          currentUser?.user_metadata?.nickname ||
          '';
        setMyNickname((prev) => prev || defaultNick);
      }

      setAuthChecking(false);
    };
    checkUser();
  }, []);

  // 2. 실시간 카운트다운 및 졸업 후 경과일(카운트업)
  useEffect(() => {
    const updateTimer = () => {
      const now = new Date();
      const diff = GRADUATION_DATE.getTime() - now.getTime();
      const isFinished = diff <= 0;
      const absDiff = Math.abs(diff);

      setTimeState({
        days: Math.floor(absDiff / (1000 * 60 * 60 * 24)),
        hours: Math.floor((absDiff / (1000 * 60 * 60)) % 24),
        minutes: Math.floor((absDiff / (1000 * 60)) % 60),
        seconds: Math.floor((absDiff / 1000) % 60),
        isFinished,
      });
    };
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, []);

  // 3. 동의 및 닉네임 저장 처리
  const handleConsentSubmit = async (e) => {
    e.preventDefault();
    if (!agreedAge14 || !agreedPortrait || !myNickname.trim() || !user?.email) return;

    const lowerEmail = user.email.toLowerCase().trim();
    const isDev = lowerEmail === DEV_EMAIL;
    const parsedNum = isDev ? null : Number(myNumber);

    if (!isDev && (!parsedNum || parsedNum < 1 || parsedNum > 24)) {
      alert('1번부터 24번 사이의 번호를 선택해 주세요.');
      return;
    }

    setSavingConsent(true);
    try {
      const payload = {
        email: lowerEmail,
        student_number: parsedNum,
        nickname: myNickname.trim(),
        agreed_age_14: true,
        agreed_portrait: true,
      };

      const { error } = await supabase
        .from('final_chapter_members')
        .upsert(payload, { onConflict: 'email' });

      if (error) throw error;

      setMembersMap((prev) => ({ ...prev, [lowerEmail]: payload }));
      setHasAgreed(true);
      try {
        localStorage.setItem(`fc_consent_${lowerEmail}`, JSON.stringify(payload));
      } catch {}
    } catch (err) {
      console.error('동의 저장 오류:', err);
      alert('저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSavingConsent(false);
    }
  };

  // 4. 선택된 사람의 롤링페이퍼 조회
  const fetchMessages = useCallback(async (recipientId) => {
    if (!isAuthorized || !hasAgreed) return;
    setLoadingMsgs(true);
    try {
      const { data, error } = await supabase
        .from('final_chapter_messages')
        .select('id, recipient_email, author, author_email, text, image_url, created_at')
        .eq('recipient_email', recipientId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) throw error;
      setMessages(data || []);
    } catch (err) {
      console.error('롤링페이퍼 불러오기 오류:', err);
    } finally {
      setLoadingMsgs(false);
    }
  }, [isAuthorized, hasAgreed]);

  // 5. 이미지 전용 앨범 조회 (image_url이 있는 모든 추억 사진)
  const fetchAlbumPhotos = useCallback(async () => {
    if (!isAuthorized || !hasAgreed) return;
    setLoadingAlbum(true);
    try {
      const { data, error } = await supabase
        .from('final_chapter_messages')
        .select('id, recipient_email, author, text, image_url, created_at')
        .not('image_url', 'is', null)
        .order('created_at', { ascending: false })
        .limit(150);

      if (error) throw error;
      setAlbumPhotos(data || []);
    } catch (err) {
      console.error('앨범 불러오기 오류:', err);
    } finally {
      setLoadingAlbum(false);
    }
  }, [isAuthorized, hasAgreed]);

  useEffect(() => {
    if (isAuthorized && hasAgreed) {
      if (activeTab === 'rolling') {
        fetchMessages(selectedRecipient);
      } else {
        fetchAlbumPhotos();
      }
    }
  }, [isAuthorized, hasAgreed, activeTab, selectedRecipient, fetchMessages, fetchAlbumPhotos]);

  // 롤링페이퍼 파일 선택
  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('이미지 파일만 업로드할 수 있습니다.');
      return;
    }
    setSelectedFile(file);
    const reader = new FileReader();
    reader.onloadend = () => setPreviewImage(reader.result);
    reader.readAsDataURL(file);
  };

  const handleRemovePreview = () => {
    setSelectedFile(null);
    setPreviewImage(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // 앨범 파일 선택
  const handleAlbumFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('이미지 파일만 올릴 수 있습니다.');
      return;
    }
    setAlbumFile(file);
    const reader = new FileReader();
    reader.onloadend = () => setAlbumPreview(reader.result);
    reader.readAsDataURL(file);
  };

  const handleRemoveAlbumPreview = () => {
    setAlbumFile(null);
    setAlbumPreview(null);
    if (albumInputRef.current) albumInputRef.current.value = '';
  };

  // 롤링페이퍼 작성
  const handleAddMessage = async (e) => {
    e.preventDefault();
    if ((!text.trim() && !selectedFile) || submitting || !isAuthorized || !hasAgreed) return;

    setSubmitting(true);
    try {
      let imageUrl = null;

      if (selectedFile) {
        const compressed = await compressImage(selectedFile);
        const ext = compressed.name.split('.').pop() || 'webp';
        const filePath = `${selectedRecipient.replace(/[@.]/g, '_')}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

        const { error: uploadErr } = await supabase.storage
          .from('final-chapter')
          .upload(filePath, compressed, {
            cacheControl: '31536000',
            upsert: false,
          });

        if (uploadErr) throw uploadErr;

        const { data: urlData } = supabase.storage
          .from('final-chapter')
          .getPublicUrl(filePath);
        imageUrl = urlData.publicUrl;
      }

      const { data, error } = await supabase
        .from('final_chapter_messages')
        .insert([
          {
            recipient_email: selectedRecipient,
            author: myNickname.trim() || '익명',
            author_email: user?.email?.toLowerCase().trim() || null,
            text: text.trim() || null,
            image_url: imageUrl,
          },
        ])
        .select('id, recipient_email, author, author_email, text, image_url, created_at')
        .single();

      if (error) throw error;

      setMessages((prev) => [data, ...prev]);
      setText('');
      handleRemovePreview();
    } catch (err) {
      console.error('작성 오류:', err);
      alert('작성에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSubmitting(false);
    }
  };

  // 이미지 전용 앨범 업로드
  const handleUploadAlbumPhoto = async (e) => {
    e.preventDefault();
    if (!albumFile || uploadingAlbum || !isAuthorized || !hasAgreed) return;

    setUploadingAlbum(true);
    try {
      const compressed = await compressImage(albumFile);
      const ext = compressed.name.split('.').pop() || 'webp';
      const filePath = `album/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from('final-chapter')
        .upload(filePath, compressed, {
          cacheControl: '31536000',
          upsert: false,
        });

      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage
        .from('final-chapter')
        .getPublicUrl(filePath);

      const { data, error } = await supabase
        .from('final_chapter_messages')
        .insert([
          {
            recipient_email: 'album',
            author: myNickname.trim() || '익명',
            author_email: user?.email?.toLowerCase().trim() || null,
            text: albumCaption.trim() || null,
            image_url: urlData.publicUrl,
          },
        ])
        .select('id, recipient_email, author, text, image_url, created_at')
        .single();

      if (error) throw error;

      setAlbumPhotos((prev) => [data, ...prev]);
      setAlbumCaption('');
      handleRemoveAlbumPreview();
    } catch (err) {
      console.error('앨범 업로드 오류:', err);
      alert('사진 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setUploadingAlbum(false);
    }
  };

  // 사람별 탭 목록 구성
  const devMember = membersMap[DEV_EMAIL];
  const recipients = [
    { id: 'all', label: '전체 공용', rawName: '전체 공용', isDev: false },
    {
      id: DEV_EMAIL,
      label: devMember?.nickname ? `${devMember.nickname} (개발자)` : '개발자',
      rawName: devMember?.nickname || '개발자',
      isDev: true,
    },
    ...BASE_STUDENT_SLOTS.map((slot) => {
      const m = membersMap[slot.id];
      const displayName = m?.nickname || slot.defaultLabel;
      return {
        id: slot.id,
        label: displayName,
        rawName: displayName,
        isDev: false,
      };
    }),
  ];

  if (authChecking) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center text-xs font-bold text-gray-400">
        권한 확인 중...
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-white border border-gray-200 rounded-3xl p-6 text-center space-y-4 shadow-sm">
          <div className="text-4xl">🔒</div>
          <h1 className="text-base font-black text-gray-900">접근이 제한된 페이지입니다</h1>
          <p className="text-xs text-gray-500 leading-relaxed">
            <strong>HS: 6-8 final chapter</strong>는<br />
            6학년 8반 전용 계정(<span className="font-mono text-[11px]">2026ys6801~24@goe.go.kr</span>)과<br />
            개발자 계정만 입장할 수 있습니다.
          </p>
          <Link
            href="/"
            className="block w-full py-2.5 bg-gray-900 hover:bg-black text-white rounded-xl text-xs font-bold transition"
          >
            홈으로 돌아가기
          </Link>
        </div>
      </div>
    );
  }

  if (!hasAgreed) {
    const isDevUser = user?.email?.toLowerCase().trim() === DEV_EMAIL;
    const canEnter =
      agreedAge14 &&
      agreedPortrait &&
      myNickname.trim().length > 0 &&
      (isDevUser || (Number(myNumber) >= 1 && Number(myNumber) <= 24));

    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <form
          onSubmit={handleConsentSubmit}
          className="max-w-sm w-full bg-white border border-gray-200 rounded-3xl p-6 space-y-5 shadow-sm"
        >
          <div className="text-center space-y-1.5">
            <span className="inline-block px-2.5 py-0.5 bg-emerald-50 text-emerald-700 rounded-full text-[10px] font-black">
              HS: 6-8 final chapter
            </span>
            <h1 className="text-base font-black text-gray-900">입장 동의 및 닉네임 설정</h1>
            <p className="text-[11px] text-gray-500">
              최초 1회만 동의하면 이후에는 설정한 닉네임으로 바로 입장합니다.
            </p>
          </div>

          <div className="space-y-3">
            {!isDevUser && (
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">내 번호 (1~24번)</label>
                <select
                  value={myNumber}
                  onChange={(e) => setMyNumber(e.target.value)}
                  className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                >
                  <option value="">번호 선택</option>
                  {BASE_STUDENT_SLOTS.map((s) => (
                    <option key={s.number} value={s.number}>
                      {s.defaultLabel}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-gray-700 mb-1">사용할 닉네임</label>
              <input
                type="text"
                maxLength={20}
                placeholder="다른 친구들에게 보일 닉네임 입력"
                value={myNickname}
                onChange={(e) => setMyNickname(e.target.value)}
                className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="space-y-2.5 bg-gray-50 p-3.5 rounded-2xl border border-gray-200">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-gray-800">
              <input
                type="checkbox"
                checked={agreedAge14}
                onChange={(e) => setAgreedAge14(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
              />
              <span className="font-bold">만 14세 이상입니다.</span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-gray-800">
              <input
                type="checkbox"
                checked={agreedPortrait}
                onChange={(e) => setAgreedPortrait(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
              />
              <span className="font-bold">초상권 이용에 동의합니다.</span>
            </label>
          </div>

          <p className="text-[10.5px] text-gray-400 leading-relaxed text-center">
            사진 업로드나 초상권 동의가 고민될 경우, 부모님이나 선생님과 먼저 상의한 뒤 진행해 주세요.
          </p>

          <button
            type="submit"
            disabled={!canEnter || savingConsent}
            className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-bold rounded-xl text-xs transition"
          >
            {savingConsent ? '저장 중...' : '동의하고 입장하기'}
          </button>
        </form>
      </div>
    );
  }

  const currentRecipientInfo = recipients.find((r) => r.id === selectedRecipient) || recipients[0];
  const rollingGalleryPhotos = messages.filter((m) => m.image_url);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 pb-20">
      {/* 상단 히어로 & D-Day / D+Day 카운터 */}
      <section className="bg-white border-b border-gray-200 px-4 py-10 sm:py-14 text-center">
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <span className="inline-block px-3 py-1 bg-emerald-50 text-emerald-700 rounded-full text-[11px] font-black tracking-wide uppercase">
              Graduation Archive · 2026.12.30 09:40
            </span>
            <span className="inline-block px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-[11px] font-bold">
              내 닉네임: {myNickname}
            </span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-gray-900">
            HS: 6-8 final chapter
          </h1>

          {/* 졸업 전 카운트다운 / 졸업 후 경과일 */}
          <div className="space-y-2">
            {timeState.isFinished ? (
              <p className="text-xs sm:text-sm font-black text-emerald-700">
                🎓 졸업을 축하합니다! 졸업한 지 <span className="underline">D+{timeState.days}일</span>째
              </p>
            ) : (
              <p className="text-xs font-bold text-gray-500">
                졸업식까지 남은 시간
              </p>
            )}

            <div className="grid grid-cols-4 gap-2 max-w-md mx-auto">
              {[
                { label: timeState.isFinished ? 'DAYS +' : 'DAYS', value: timeState.days },
                { label: 'HOURS', value: String(timeState.hours).padStart(2, '0') },
                { label: 'MIN', value: String(timeState.minutes).padStart(2, '0') },
                { label: 'SEC', value: String(timeState.seconds).padStart(2, '0') },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`border rounded-2xl py-2.5 px-2 ${
                    timeState.isFinished
                      ? 'bg-emerald-50 border-emerald-200'
                      : 'bg-gray-50 border-gray-200'
                  }`}
                >
                  <p className="text-lg sm:text-2xl font-black text-emerald-600 tabular-nums">
                    {item.value}
                  </p>
                  <p className="text-[9px] font-bold text-gray-400">{item.label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 pt-1">
            <Link href="/" className="px-4 py-2 bg-gray-900 text-white rounded-xl text-xs font-bold">
              홈으로
            </Link>
            <Link href="/dm" className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold">
              💬 반 채팅방(DM)
            </Link>
          </div>
        </div>
      </section>

      <main className="max-w-3xl mx-auto px-4 mt-6 space-y-6">
        {/* 상단 메인 탭 전환: 롤링페이퍼 vs 이미지 전용 앨범 */}
        <div className="grid grid-cols-2 gap-2 bg-white p-1.5 rounded-2xl border border-gray-200 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab('rolling')}
            className={`py-2.5 rounded-xl text-xs font-black transition ${
              activeTab === 'rolling'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            ✉️ 롤링페이퍼
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('album')}
            className={`py-2.5 rounded-xl text-xs font-black transition ${
              activeTab === 'album'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            📸 추억 앨범 (사진 전용)
          </button>
        </div>

        {/* ================= 탭 1: 롤링페이퍼 ================= */}
        {activeTab === 'rolling' && (
          <>
            <section className="bg-white border border-gray-200 rounded-3xl p-4 sm:p-5 shadow-2xs space-y-3">
              <h2 className="text-xs font-black text-gray-900 flex items-center gap-1.5">
                <span>👥</span>
                <span>누구의 롤링페이퍼를 볼까요?</span>
              </h2>
              <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
                {recipients.map((item) => {
                  const isSelected = selectedRecipient === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedRecipient(item.id)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition border ${
                        isSelected
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : item.isDev
                          ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="bg-white border border-gray-200 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-gray-900 flex items-center gap-1.5">
                  <span>✉️</span>
                  <span>{currentRecipientInfo.label} 롤링페이퍼</span>
                </h2>
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                  {messages.length}개
                </span>
              </div>

              <form onSubmit={handleAddMessage} className="space-y-3 bg-gray-50 p-4 rounded-2xl border border-gray-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-700">
                    작성자: <span className="text-emerald-700">{myNickname}</span>
                  </span>
                  <input ref={fileInputRef} type="file" accept="image/*" onChange={handleImageChange} className="hidden" />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 px-3 bg-white hover:bg-gray-100 text-gray-700 border border-gray-200 font-bold rounded-xl text-xs transition shrink-0 flex items-center gap-1"
                  >
                    <span>📷</span>
                    <span>사진</span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  placeholder={`${currentRecipientInfo.rawName}에게 전하고 싶은 한마디를 남겨보세요.`}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  className="w-full p-3 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500 resize-none"
                />

                {previewImage && (
                  <div className="relative inline-block">
                    <img src={previewImage} alt="미리보기" className="max-h-40 rounded-xl border border-gray-200 object-cover" />
                    <button
                      type="button"
                      onClick={handleRemovePreview}
                      className="absolute -top-2 -right-2 w-6 h-6 bg-gray-900 text-white rounded-full text-xs font-bold flex items-center justify-center"
                    >
                      ✕
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={(!text.trim() && !selectedFile) || submitting}
                  className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-bold rounded-xl text-xs transition"
                >
                  {submitting ? '저장 중...' : `${currentRecipientInfo.rawName}에게 남기기`}
                </button>
              </form>

              {loadingMsgs ? (
                <div className="py-10 text-center text-xs text-gray-400 font-bold">불러오는 중...</div>
              ) : messages.length === 0 ? (
                <div className="py-10 text-center text-xs text-gray-400">
                  아직 남겨진 롤링페이퍼가 없습니다. 첫 번째 메시지를 남겨보세요!
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {messages.map((msg) => (
                    <div key={msg.id} className="p-4 bg-gray-50 border border-gray-100 rounded-2xl flex flex-col justify-between gap-3">
                      <div className="space-y-2.5">
                        {msg.image_url && (
                          <img
                            src={msg.image_url}
                            alt={msg.author}
                            loading="lazy"
                            onClick={() => setLightboxImage(msg)}
                            className="w-full max-h-48 object-cover rounded-xl border border-gray-200 cursor-pointer hover:opacity-95 transition"
                          />
                        )}
                        {msg.text && (
                          <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-gray-200/70">
                        <span className="text-[10px] font-semibold text-gray-400">
                          {new Date(msg.created_at).toLocaleDateString('ko-KR')}
                        </span>
                        <span className="text-[11px] font-bold text-gray-700">— {msg.author}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {rollingGalleryPhotos.length > 0 && (
              <section className="bg-white border border-gray-200 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-3">
                <h2 className="text-sm font-black text-gray-900 flex items-center justify-between">
                  <span>📸 {currentRecipientInfo.label} 사진 모아보기</span>
                  <span className="text-[11px] font-bold text-gray-400">{rollingGalleryPhotos.length}장</span>
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {rollingGalleryPhotos.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => setLightboxImage(item)}
                      className="aspect-square rounded-2xl overflow-hidden bg-gray-100 border border-gray-200 cursor-pointer relative"
                    >
                      <img src={item.image_url} alt={item.author} loading="lazy" className="w-full h-full object-cover" />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {/* ================= 탭 2: 이미지 전용 추억 앨범 ================= */}
        {activeTab === 'album' && (
          <section className="bg-white border border-gray-200 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-gray-900 flex items-center gap-1.5">
                <span>📸</span>
                <span>우리 반 추억 앨범</span>
              </h2>
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                총 {albumPhotos.length}장
              </span>
            </div>

            {/* 이미지 전용 업로드 폼 */}
            <form onSubmit={handleUploadAlbumPhoto} className="space-y-3 bg-gray-50 p-4 rounded-2xl border border-gray-200">
              <input
                ref={albumInputRef}
                type="file"
                accept="image/*"
                onChange={handleAlbumFileChange}
                className="hidden"
              />

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={() => albumInputRef.current?.click()}
                  className="h-10 px-4 bg-white hover:bg-gray-100 text-gray-800 border border-gray-200 font-bold rounded-xl text-xs transition shrink-0 flex items-center justify-center gap-1.5"
                >
                  <span>🖼️</span>
                  <span>{albumFile ? '다른 사진 선택' : '사진 선택하기'}</span>
                </button>
                <input
                  type="text"
                  maxLength={40}
                  placeholder="짧은 설명 (선택사항)"
                  value={albumCaption}
                  onChange={(e) => setAlbumCaption(e.target.value)}
                  className="flex-1 min-w-0 h-10 px-3 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>

              {albumPreview && (
                <div className="relative inline-block">
                  <img src={albumPreview} alt="앨범 미리보기" className="max-h-48 rounded-xl border border-gray-200 object-cover" />
                  <button
                    type="button"
                    onClick={handleRemoveAlbumPreview}
                    className="absolute -top-2 -right-2 w-6 h-6 bg-gray-900 text-white rounded-full text-xs font-bold flex items-center justify-center"
                  >
                    ✕
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={!albumFile || uploadingAlbum}
                className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-bold rounded-xl text-xs transition"
              >
                {uploadingAlbum ? '사진 올리는 중...' : '앨범에 사진 올리기'}
              </button>
            </form>

            {/* 앨범 그리드 */}
            {loadingAlbum ? (
              <div className="py-12 text-center text-xs text-gray-400 font-bold">앨범 불러오는 중...</div>
            ) : albumPhotos.length === 0 ? (
              <div className="py-12 text-center text-xs text-gray-400">
                아직 올라온 사진이 없습니다. 첫 번째 추억 사진을 올려보세요!
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {albumPhotos.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => setLightboxImage(item)}
                    className="aspect-square rounded-2xl overflow-hidden bg-gray-100 border border-gray-200 cursor-pointer group relative"
                  >
                    <img
                      src={item.image_url}
                      alt={item.author}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent p-2">
                      <p className="text-[10px] font-bold text-white truncate">{item.author}</p>
                      {item.text && (
                        <p className="text-[9.5px] text-white/85 truncate">{item.text}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* 사진 크게 보기 모달 */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div className="max-w-lg w-full bg-white rounded-3xl overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <img src={lightboxImage.image_url} alt={lightboxImage.author} className="w-full max-h-[65vh] object-contain bg-black" />
            <div className="p-4 space-y-1.5">
              {lightboxImage.text && <p className="text-xs text-gray-800 whitespace-pre-wrap">{lightboxImage.text}</p>}
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] font-bold text-gray-500">
                  — {lightboxImage.author} ({new Date(lightboxImage.created_at).toLocaleDateString('ko-KR')})
                </span>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg text-xs"
                >
                  닫기
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

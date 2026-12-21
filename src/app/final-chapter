'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';

// 졸업식 일시: 2026년 12월 30일 오전 9시 (KST)
const GRADUATION_DATE = new Date('2026-12-30T09:00:00+09:00');

const TIMELINE_EVENTS = [
  { date: '2026.03', title: '새로운 시작', desc: '6학년 8반 첫 만남과 자리 뽑기' },
  { date: '2026.05', title: '체육대회 & 봄 소풍', desc: '모두 한마음으로 응원했던 하루' },
  { date: '2026.10', title: '가을 현장체험학습', desc: '웃음이 끊이지 않았던 마지막 여행' },
  { date: '2026.12.30', title: 'Final Chapter (졸업식)', desc: '오전 9시, 우리의 마지막 기록' },
];

const INITIAL_MESSAGES = [
  {
    id: 1,
    author: '반장',
    text: '1년 동안 다들 고생 많았고 중학교 가서도 꼭 연락해!',
    imageUrl: null,
    createdAt: '2026.12.21',
  },
  {
    id: 2,
    author: '익명',
    text: '6-8반이라서 정말 재밌었어. 잊지 못할 거야.',
    imageUrl: null,
    createdAt: '2026.12.21',
  },
];

export default function FinalChapterPage() {
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, isFinished: false });

  // 롤링페이퍼 상태
  const [messages, setMessages] = useState(INITIAL_MESSAGES);
  const [author, setAuthor] = useState('');
  const [text, setText] = useState('');
  const [previewImage, setPreviewImage] = useState(null);
  const fileInputRef = useRef(null);

  // 사진 크게 보기 모달 상태
  const [lightboxImage, setLightboxImage] = useState(null);

  // 실시간 카운트다운 계산
  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const diff = GRADUATION_DATE.getTime() - now.getTime();

      if (diff <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, isFinished: true });
        return;
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const seconds = Math.floor((diff / 1000) % 60);

      setTimeLeft({ days, hours, minutes, seconds, isFinished: false });
    };

    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    return () => clearInterval(timer);
  }, []);

  // 사진 선택 시 미리보기 생성 (Data URL)
  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('이미지 파일만 업로드할 수 있습니다.');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setPreviewImage(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePreview = () => {
    setPreviewImage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleAddMessage = (e) => {
    e.preventDefault();
    if (!text.trim() && !previewImage) return;

    const today = new Date();
    const dateStr = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(2, '0')}.${String(today.getDate()).padStart(2, '0')}`;

    const newMsg = {
      id: Date.now(),
      author: author.trim() || '익명',
      text: text.trim(),
      imageUrl: previewImage,
      createdAt: dateStr,
    };

    setMessages((prev) => [newMsg, ...prev]);
    setAuthor('');
    setText('');
    handleRemovePreview();
  };

  // 사진이 첨부된 항목들만 모아서 갤러리로 표시
  const galleryPhotos = messages.filter((m) => m.imageUrl);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 pb-20">
      {/* 상단 히어로 & D-Day 카운트다운 */}
      <section className="bg-white border-b border-gray-200 px-4 py-12 sm:py-16 text-center">
        <div className="max-w-2xl mx-auto space-y-5">
          <span className="inline-block px-3 py-1 bg-emerald-50 text-emerald-700 rounded-full text-[11px] font-black tracking-wide uppercase">
            Graduation Archive · 2026.12.30 09:00
          </span>

          <div className="space-y-2">
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-gray-900">
              HS: 6-8 final chapter
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
              우리가 함께 채워온 6학년 8반의 모든 순간들.<br />
              졸업식까지 남은 시간을 함께 기록해 보세요.
            </p>
          </div>

          {/* 실시간 카운트다운 박스 */}
          {timeLeft.isFinished ? (
            <div className="inline-block px-6 py-4 bg-emerald-600 text-white rounded-3xl shadow-sm">
              <p className="text-sm sm:text-base font-black">🎓 6학년 8반 졸업을 진심으로 축하합니다!</p>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2 sm:gap-3 max-w-md mx-auto pt-1">
              {[
                { label: 'DAYS', value: timeLeft.days },
                { label: 'HOURS', value: String(timeLeft.hours).padStart(2, '0') },
                { label: 'MIN', value: String(timeLeft.minutes).padStart(2, '0') },
                { label: 'SEC', value: String(timeLeft.seconds).padStart(2, '0') },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-gray-50 border border-gray-200 rounded-2xl py-3 px-2 shadow-2xs"
                >
                  <p className="text-xl sm:text-2xl font-black text-emerald-600 tabular-nums">
                    {item.value}
                  </p>
                  <p className="text-[9.5px] font-bold text-gray-400 mt-0.5">{item.label}</p>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-center gap-2 pt-2">
            <Link
              href="/"
              className="px-4 py-2 bg-gray-900 hover:bg-black text-white rounded-xl text-xs font-bold transition"
            >
              홈으로 돌아가기
            </Link>
            <Link
              href="/dm"
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition"
            >
              💬 반 채팅방(DM)
            </Link>
          </div>
        </div>
      </section>

      <main className="max-w-3xl mx-auto px-4 mt-8 space-y-8">
        {/* 1. 추억 타임라인 */}
        <section className="bg-white border border-gray-200 rounded-3xl p-5 sm:p-6 shadow-2xs">
          <h2 className="text-sm font-black text-gray-900 mb-4 flex items-center gap-1.5">
            <span>📖</span>
            <span>우리의 타임라인</span>
          </h2>
          <div className="space-y-4 border-l-2 border-emerald-100 pl-4 ml-1">
            {TIMELINE_EVENTS.map((item) => (
              <div key={item.date} className="relative">
                <span className="absolute -left-[21px] top-1 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-4 ring-white" />
                <p className="text-[11px] font-extrabold text-emerald-600">{item.date}</p>
                <h3 className="text-xs font-black text-gray-900 mt-0.5">{item.title}</h3>
                <p className="text-[11.5px] text-gray-500 mt-0.5">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 2. 올라온 사진 모아보기 (갤러리) */}
        {galleryPhotos.length > 0 && (
          <section className="bg-white border border-gray-200 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-4">
            <h2 className="text-sm font-black text-gray-900 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span>📸</span>
                <span>추억 사진첩</span>
              </span>
              <span className="text-[11px] font-bold text-gray-400">{galleryPhotos.length}장</span>
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {galleryPhotos.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setLightboxImage(item)}
                  className="aspect-square rounded-2xl overflow-hidden bg-gray-100 border border-gray-200 cursor-pointer group relative"
                >
                  <img
                    src={item.imageUrl}
                    alt={item.author}
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-2">
                    <p className="text-[10px] font-bold text-white truncate">{item.author}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 3. 졸업 롤링페이퍼 & 사진 올리기 */}
        <section className="bg-white border border-gray-200 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-gray-900 flex items-center gap-1.5">
              <span>✉️</span>
              <span>졸업 롤링페이퍼</span>
            </h2>
            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
              총 {messages.length}개
            </span>
          </div>

          <form onSubmit={handleAddMessage} className="space-y-3 bg-gray-50 p-4 rounded-2xl border border-gray-200">
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="이름 (비우면 익명)"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="flex-1 min-w-0 h-9 px-3 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageChange}
                className="hidden"
              />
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
              placeholder="친구들에게 전하고 싶은 졸업 메시지나 추억을 남겨보세요."
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-full p-3 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500 resize-none"
            />

            {/* 첨부 사진 미리보기 */}
            {previewImage && (
              <div className="relative inline-block">
                <img
                  src={previewImage}
                  alt="미리보기"
                  className="max-h-40 rounded-xl border border-gray-200 object-cover"
                />
                <button
                  type="button"
                  onClick={handleRemovePreview}
                  className="absolute -top-2 -right-2 w-6 h-6 bg-gray-900 text-white rounded-full text-xs font-bold flex items-center justify-center shadow-md hover:bg-rose-600 transition"
                >
                  ✕
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={!text.trim() && !previewImage}
              className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-bold rounded-xl text-xs transition"
            >
              롤링페이퍼 남기기
            </button>
          </form>

          {/* 메시지 카드 목록 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className="p-4 bg-gray-50 border border-gray-100 rounded-2xl flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  {msg.imageUrl && (
                    <img
                      src={msg.imageUrl}
                      alt={`${msg.author}님이 올린 사진`}
                      onClick={() => setLightboxImage(msg)}
                      className="w-full max-h-48 object-cover rounded-xl border border-gray-200 cursor-pointer hover:opacity-95 transition"
                    />
                  )}
                  {msg.text && (
                    <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-wrap">
                      {msg.text}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-gray-200/70">
                  <span className="text-[10px] font-semibold text-gray-400">{msg.createdAt}</span>
                  <span className="text-[11px] font-bold text-gray-700">— {msg.author}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* 사진 크게 보기 모달 */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="max-w-lg w-full bg-white rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.imageUrl}
              alt={lightboxImage.author}
              className="w-full max-h-[65vh] object-contain bg-black"
            />
            <div className="p-4 space-y-1.5">
              {lightboxImage.text && (
                <p className="text-xs text-gray-800 whitespace-pre-wrap">{lightboxImage.text}</p>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] font-bold text-gray-500">
                  — {lightboxImage.author} ({lightboxImage.createdAt})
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

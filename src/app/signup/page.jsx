'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';

export default function SignUpPage() {
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [nickname, setNickname] = useState('');

  // 닉네임 검증 상태
  const [nicknameMsg, setNicknameMsg] = useState({ text: '', type: '' });
  const [isNicknameChecked, setIsNicknameChecked] = useState(false);
  const [verifiedNickname, setVerifiedNickname] = useState('');

  // 폼 및 피드백 상태
  const [formMsg, setFormMsg] = useState({ text: '', type: '' });
  const [loading, setLoading] = useState(false);

  // 커스텀 슬라이더 상태
  const [slideVerified, setSlideVerified] = useState(false);
  const [sliderProgress, setSliderProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const sliderTrackRef = useRef(null);

  // 약관 동의 상태 (만 14세 이상 / 법정 대리인 동의 추가)
  const [terms, setTerms] = useState({
    age: false,
    service: false,
    privacy: false,
    overseas: false,
  });

  const handleAllTerms = (e) => {
    const checked = e.target.checked;
    setTerms({ age: checked, service: checked, privacy: checked, overseas: checked });
  };

  // 닉네임 중복 체크
  const handleCheckNickname = async () => {
    const trimmed = nickname.trim();

    if (!trimmed) {
      setNicknameMsg({ text: '사용할 닉네임을 입력해 주세요.', type: 'error' });
      setIsNicknameChecked(false);
      return;
    }

    if (trimmed.length < 2 || trimmed.length > 12) {
      setNicknameMsg({ text: '닉네임은 2자 이상 12자 이하로 입력해 주세요.', type: 'error' });
      setIsNicknameChecked(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id')
        .eq('display_name', trimmed);

      if (error) {
        setNicknameMsg({ text: '닉네임 중복 확인 중 오류가 발생했습니다.', type: 'error' });
        setIsNicknameChecked(false);
        return;
      }

      if (data && data.length > 0) {
        setNicknameMsg({ text: '이미 사용 중인 닉네임입니다.', type: 'error' });
        setIsNicknameChecked(false);
      } else {
        setNicknameMsg({ text: '✓ 사용 가능한 닉네임입니다.', type: 'success' });
        setIsNicknameChecked(true);
        setVerifiedNickname(trimmed);
      }
    } catch {
      setNicknameMsg({ text: '닉네임 중복 확인 중 오류가 발생했습니다.', type: 'error' });
      setIsNicknameChecked(false);
    }
  };

  // 커스텀 슬라이더 드래그 핸들러
  const calculateProgress = (clientX) => {
    if (slideVerified || !sliderTrackRef.current) return;
    const rect = sliderTrackRef.current.getBoundingClientRect();
    const handleWidth = 48;
    const maxTrackWidth = rect.width - handleWidth;

    let offsetX = clientX - rect.left - handleWidth / 2;
    if (offsetX < 0) offsetX = 0;
    if (offsetX > maxTrackWidth) offsetX = maxTrackWidth;

    const percentage = Math.round((offsetX / maxTrackWidth) * 100);
    setSliderProgress(percentage);

    if (percentage >= 90) {
      setSlideVerified(true);
      setSliderProgress(100);
      setIsDragging(false);
    }
  };

  const handleMouseDown = (e) => {
    if (slideVerified) return;
    setIsDragging(true);
    calculateProgress(e.clientX);
  };

  const handleTouchStart = (e) => {
    if (slideVerified) return;
    setIsDragging(true);
    if (e.touches[0]) {
      calculateProgress(e.touches[0].clientX);
    }
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (isDragging) calculateProgress(e.clientX);
    };

    const handleTouchMove = (e) => {
      if (isDragging && e.touches[0]) calculateProgress(e.touches[0].clientX);
    };

    const handleRelease = () => {
      if (isDragging && !slideVerified) {
        setIsDragging(false);
        setSliderProgress(0);
      }
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleRelease);
      window.addEventListener('touchmove', handleTouchMove);
      window.addEventListener('touchend', handleRelease);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleRelease);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleRelease);
    };
  }, [isDragging, slideVerified]);

  // 회원가입 제출
  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormMsg({ text: '', type: '' });

    if (!terms.age || !terms.service || !terms.privacy || !terms.overseas) {
      setFormMsg({ text: '모든 필수 약관 및 연령/법정대리인 동의에 체크하셔야 회원가입이 가능합니다.', type: 'error' });
      return;
    }

    if (!isNicknameChecked || verifiedNickname !== nickname.trim()) {
      setNicknameMsg({ text: '닉네임 중복 확인을 완료해 주세요.', type: 'error' });
      return;
    }

    if (password !== confirmPassword) {
      setFormMsg({ text: '입력하신 비밀번호와 확인용 비밀번호가 일치하지 않습니다.', type: 'error' });
      return;
    }

    if (password.length < 6) {
      setFormMsg({ text: '비밀번호는 최소 6자 이상이어야 합니다.', type: 'error' });
      return;
    }

    if (!slideVerified) {
      setFormMsg({ text: '보안 슬라이드 인증을 완료해 주세요.', type: 'error' });
      return;
    }

    setLoading(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            display_name: nickname.trim(),
            status: '정상',
            banned: false,
          },
        },
      });

      if (error) {
        if (error.message.includes('Error sending confirmation email')) {
          setFormMsg({ text: '가입 승인 완료! 로그인 페이지로 이동합니다.', type: 'success' });
          setTimeout(() => router.push('/login'), 1200);
        } else {
          setFormMsg({ text: '회원가입 실패: ' + error.message, type: 'error' });
        }
      } else if (data.user) {
        await supabase.from('profiles').upsert([
          {
            id: data.user.id,
            display_name: nickname.trim(),
            email: email.trim(),
          },
        ]);

        setFormMsg({ text: '🎉 hsinside 회원가입이 성공적으로 완료되었습니다!', type: 'success' });
        setTimeout(() => router.push('/login'), 1200);
      }
    } catch {
      setFormMsg({ text: '회원가입 처리 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const allAgreed = terms.age && terms.service && terms.privacy && terms.overseas;

  return (
    <div className="max-w-xl mx-auto my-12 p-6 sm:p-10 bg-white border border-gray-100 rounded-3xl shadow-2xl space-y-8 text-xs font-sans">
      <div className="text-center space-y-2">
        <h1 className="text-3xl font-black text-gray-900 tracking-tight">hsinside 회원가입</h1>
        <p className="text-gray-400 text-xs">안전하고 쾌적한 커뮤니티 이용을 위해 정보를 입력해 주세요.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* 계정 정보 */}
        <div className="space-y-4">
          <div>
            <label className="block font-bold text-gray-800 mb-1.5">이메일 계정 *</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="example@email.com"
              required
              className="w-full px-4 py-3 bg-gray-50/50 border border-gray-200 rounded-xl text-xs font-medium focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
            />
          </div>

          <div>
            <label className="block font-bold text-gray-800 mb-1.5">닉네임 *</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  setIsNicknameChecked(false);
                  setNicknameMsg({ text: '', type: '' });
                }}
                placeholder="2~12자의 닉네임"
                required
                className="flex-1 px-4 py-3 bg-gray-50/50 border border-gray-200 rounded-xl text-xs font-medium focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
              />
              <button
                type="button"
                onClick={handleCheckNickname}
                className="px-4 py-3 bg-gray-900 hover:bg-black text-white font-bold rounded-xl text-xs shrink-0 transition shadow-sm"
              >
                중복 확인
              </button>
            </div>

            {nicknameMsg.text && (
              <p
                className={`mt-2 font-bold text-[11px] ${
                  nicknameMsg.type === 'success' ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {nicknameMsg.text}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-800 mb-1.5">비밀번호 *</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="최소 6자 이상"
                required
                className="w-full px-4 py-3 bg-gray-50/50 border border-gray-200 rounded-xl text-xs font-medium focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
              />
            </div>

            <div>
              <label className="block font-bold text-gray-800 mb-1.5">비밀번호 확인 *</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="비밀번호 재입력"
                required
                className="w-full px-4 py-3 bg-gray-50/50 border border-gray-200 rounded-xl text-xs font-medium focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
              />
            </div>
          </div>
        </div>

        {/* 📜 상세 이용약관 영역 */}
        <div className="space-y-4 pt-4 border-t border-gray-100">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100">
            <label className="flex items-center gap-2.5 font-black text-sm text-gray-900 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allAgreed}
                onChange={handleAllTerms}
                className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
              />
              <span>약관 전체 동의하기</span>
            </label>
            <span className="text-[10px] text-gray-400 font-medium">* 필수 항목 전체 포함</span>
          </div>

          {/* 0. 만 14세 이상 또는 법정 대리인 동의 */}
          <div className="p-3 bg-emerald-50/60 border border-emerald-100 rounded-2xl">
            <label className="flex items-start gap-2 font-bold text-gray-900 cursor-pointer select-none text-xs">
              <input
                type="checkbox"
                checked={terms.age}
                onChange={(e) => setTerms({ ...terms, age: e.target.checked })}
                className="mt-0.5 w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer shrink-0"
              />
              <span>
                <span className="text-emerald-700 font-extrabold">[필수]</span>{' '}
                만 14세 이상입니다. 또는 법정 대리인의 동의를 받았습니다.
              </span>
            </label>
          </div>

          {/* 1. 서비스 이용약관 */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 font-bold text-gray-800 cursor-pointer select-none text-xs">
              <input
                type="checkbox"
                checked={terms.service}
                onChange={(e) => setTerms({ ...terms, service: e.target.checked })}
                className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer"
              />
              <span className="text-emerald-700 font-extrabold">[필수]</span>
              <span>hsinside 서비스 이용약관 전문</span>
            </label>
            <div className="h-44 p-3 bg-gray-50 border border-gray-200 rounded-2xl overflow-y-auto text-[10.5px] text-gray-600 leading-relaxed font-sans space-y-2.5 select-text">
              <p className="font-bold text-gray-900 border-b pb-1">제 1 조 (목적)</p>
              <p>본 약관은 hsinside(이하 &quot;서비스&quot;라 함)가 제공하는 커뮤니티, 게시판, 채팅(DM) 및 이에 부수하는 제반 기능의 이용과 관련하여 서비스 운영자와 이용자 간의 권리, 의무 및 책임사항을 규정함을 목적으로 합니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">제 2 조 (용어의 정의)</p>
              <p>1. &quot;서비스&quot;란 접속 단말기(PC, 모바일 등)와 관계없이 이용자가 이용할 수 있는 hsinside 내 모든 기능을 말합니다.</p>
              <p>2. &quot;회원&quot;이란 본 약관에 동의하고 가입 절차를 완료하여 서비스를 이용하는 자를 말합니다.</p>
              <p>3. &quot;게시물&quot;이란 회원이 서비스 내에 게시한 문자, 이미지, 음성, 영상, 첨부파일, 댓글 및 링크 일체를 말합니다.</p>
              <p>4. &quot;닉네임&quot;이란 회원의 식별과 서비스 이용을 위해 회원이 설정한 이름을 말합니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">제 3 조 (약관의 게시와 개정)</p>
              <p>1. 서비스는 본 약관을 이용자가 쉽게 확인할 수 있도록 회원가입 화면 및 설정 페이지에 게시합니다.</p>
              <p>2. 관련 법령을 위배하지 않는 범위에서 약관을 개정할 수 있으며, 개정 시 적용 일자와 사유를 명시하여 최소 7일 전부터 공지합니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">제 4 조 (이용계약의 체결 및 회원가입)</p>
              <p>1. 이용계약은 가입신청자가 약관 내용에 동의하고 회원가입을 신청한 후, 서비스가 이를 승낙함으로써 체결됩니다.</p>
              <p>2. 만 14세 미만인 경우 법정대리인(부모 등)의 동의를 받은 경우에만 가입할 수 있습니다.</p>
              <p>3. 타인의 정보를 도용하거나 허위 정보를 기재한 경우, 부정한 용도로 이용하려는 경우 승낙하지 않거나 사후에 이용을 해지할 수 있습니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">제 5 조 (회원의 의무 및 금지행위)</p>
              <p>회원은 다음 행위를 하여서는 안 되며, 위반 시 즉시 이용 제한 및 게시물 삭제 조치가 취해질 수 있습니다.</p>
              <p>- 인신공격, 모욕, 비방, 따돌림 등 타인에게 피해를 주는 게시물 등록</p>
              <p>- 불법 음란물, 사기성 광고, 악성코드 배포</p>
              <p>- 매크로 등을 이용한 도배 및 비정상적 자동화 접속</p>
              <p>- 타인의 개인정보(이름, 연락처, 사진 등) 무단 수집 및 공개</p>
              <p>- 타인의 저작권 및 초상권 등 지적재산권 침해 행위</p>

              <p className="font-bold text-gray-900 border-b pb-1">제 6 조 (게시물의 권리 및 관리)</p>
              <p>1. 회원이 작성한 게시물의 저작권은 작성자 본인에게 귀속됩니다.</p>
              <p>2. 위법하거나 타인의 권리를 침해하는 게시물은 권리자의 요청 또는 운영 정책에 따라 임시조치, 블라인드 또는 삭제될 수 있습니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">제 7 조 (서비스 이용제한)</p>
              <p>회원이 본 약관을 위반할 경우 주의, 경고, 일시정지, 영구정지 등의 단계적 이용제한을 받을 수 있습니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">제 8 조 (면책조항)</p>
              <p>천재지변, 클라우드 장애 등 불가항력적 사유나 회원의 귀책사유로 발생한 서비스 이용 장애, 그리고 회원이 게재한 정보의 신뢰도에 대해서는 책임을 지지 않습니다.</p>
            </div>
          </div>

          {/* 2. 개인정보 수집 및 이용 동의 */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 font-bold text-gray-800 cursor-pointer select-none text-xs">
              <input
                type="checkbox"
                checked={terms.privacy}
                onChange={(e) => setTerms({ ...terms, privacy: e.target.checked })}
                className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer"
              />
              <span className="text-emerald-700 font-extrabold">[필수]</span>
              <span>개인정보 수집 및 이용 동의 전문</span>
            </label>
            <div className="h-44 p-3 bg-gray-50 border border-gray-200 rounded-2xl overflow-y-auto text-[10.5px] text-gray-600 leading-relaxed font-sans space-y-2.5 select-text">
              <p className="font-bold text-gray-900 border-b pb-1">1. 수집하는 개인정보 항목</p>
              <p>- 필수 항목: 이메일 주소, 비밀번호(암호화 해시 보관), 닉네임</p>
              <p>- 서비스 이용 과정에서 자동 생성되는 항목: 접속 IP 주소, 쿠키(Cookie), 서비스 이용 기록, 계정 고유 식별자(UUID)</p>

              <p className="font-bold text-gray-900 border-b pb-1">2. 개인정보 보유 및 파기 기한</p>
              <p>서비스는 원칙적으로 개인정보 수집 및 이용 목적이 달성된 후에는 해당 정보를 지체 없이 파기합니다. 단, 관련 법령 및 내부 운영 정책에 따라 아래 기간 동안 보관 후 파기합니다.</p>
              <p>- 회원 탈퇴 시: 탈퇴 처리 즉시 모든 개인정보 삭제 및 파기</p>
              <p>- 서비스 접속 기록(통신비밀보호법): 3개월 보관 후 자동 파기</p>
              <p>- 부정 이용 및 징계 기록(명예훼손·도배 방지): 1년 보관 후 자동 파기</p>

              <p className="font-bold text-gray-900 border-b pb-1">3. 개인정보 파기 절차 및 방법</p>
              <p>- 파기 절차: 보유 기간이 경과하거나 탈퇴 요청이 발생한 정보는 데이터베이스 삭제 절차 및 자동 스케줄러에 따라 지체 없이 파기됩니다.</p>
              <p>- 파기 방법: 전자적 파일 형태의 정보는 데이터베이스에서 행을 삭제하는 등 복구하거나 재생할 수 없는 기술적 방법으로 영구 삭제합니다. 종이 출력물은 분쇄 또는 소각하여 파기합니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">4. 동의 거부권 안내</p>
              <p>이용자는 개인정보 수집 및 이용 동의를 거부할 권리가 있습니다. 다만 필수 항목에 대한 동의를 거부할 경우 회원가입 및 서비스 이용이 제한됩니다.</p>
            </div>
          </div>

          {/* 3. 개인정보 국외 이전 및 처리위탁 동의 */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 font-bold text-gray-800 cursor-pointer select-none text-xs">
              <input
                type="checkbox"
                checked={terms.overseas}
                onChange={(e) => setTerms({ ...terms, overseas: e.target.checked })}
                className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer"
              />
              <span className="text-emerald-700 font-extrabold">[필수]</span>
              <span>개인정보 국외 이전 및 위탁 동의 전문</span>
            </label>
            <div className="h-40 p-3 bg-gray-50 border border-gray-200 rounded-2xl overflow-y-auto text-[10.5px] text-gray-600 leading-relaxed font-sans space-y-2.5 select-text">
              <p className="font-bold text-gray-900 border-b pb-1">1. 개인정보 국외 이전의 목적</p>
              <p>hsinside는 클라우드 데이터베이스 및 스토리지 인프라를 통해 안정적인 서비스를 제공하기 위해 아래와 같이 개인정보 처리를 국외 전문 업체에 위탁 및 이전합니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">2. 이전되는 개인정보 상세 내용</p>
              <p>- 이전받는 자: Supabase Inc. (https://supabase.com / privacy@supabase.com)</p>
              <p>- 이전 국가: 미국 (AWS 클라우드 인프라)</p>
              <p>- 이전 항목: 이메일 주소, 닉네임, 암호화된 비밀번호, 계정 ID(UUID), 접속 및 이용 기록, 업로드한 파일</p>
              <p>- 이전 시점 및 방법: 회원가입 및 서비스 이용 시 암호화된 보안 통신(TLS/SSL)을 통한 실시간 전송</p>

              <p className="font-bold text-gray-900 border-b pb-1">3. 보유 및 이용 기간</p>
              <p>회원 탈퇴 시 또는 서비스 위탁 계약 종료 시까지 안전하게 암호화하여 보관하며, 목적 달성 즉시 복구 불가능한 상태로 파기합니다.</p>

              <p className="font-bold text-gray-900 border-b pb-1">4. 동의 거부권 안내</p>
              <p>이용자는 개인정보 국외 이전에 동의하지 않을 권리가 있으나, 클라우드 DB 인프라 특성상 거부 시 회원가입 및 서비스 이용이 불가능합니다.</p>
            </div>
          </div>
        </div>

        {/* 🚀 커스텀 슬라이드 인증 */}
        <div className="space-y-1.5 pt-2">
          <label className="block font-bold text-gray-800 text-xs">
            보안 드래그 인증 *
          </label>

          <div
            ref={sliderTrackRef}
            className={`relative h-14 rounded-2xl border p-1 select-none overflow-hidden transition-all duration-300 flex items-center ${
              slideVerified
                ? 'bg-emerald-600 border-emerald-500 shadow-lg shadow-emerald-500/20'
                : 'bg-slate-100 border-slate-200/80 shadow-inner'
            }`}
          >
            {/* 채워지는 프로그레스 필 */}
            <div
              className={`absolute left-0 top-0 bottom-0 bg-gradient-to-r from-emerald-500 to-teal-400 transition-all ${
                isDragging ? 'duration-75' : 'duration-300 ease-out'
              }`}
              style={{
                width: slideVerified ? '100%' : `${sliderProgress}%`,
              }}
            />

            {/* 슬라이더 텍스트 */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
              <span
                className={`text-xs font-black tracking-wide transition-opacity duration-300 ${
                  slideVerified
                    ? 'text-white'
                    : sliderProgress > 40
                    ? 'text-white drop-shadow-sm'
                    : 'text-gray-400 animate-pulse'
                }`}
              >
                {slideVerified ? '✓ 보안 인증 완료' : '밀어서 회원가입 인증 🔓'}
              </span>
            </div>

            {/* 드래그 핸들 */}
            <div
              onMouseDown={handleMouseDown}
              onTouchStart={handleTouchStart}
              className={`relative z-20 w-12 h-12 rounded-xl bg-white shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing transition-all ${
                isDragging ? 'scale-105 shadow-xl' : 'scale-100'
              }`}
              style={{
                left: slideVerified ? 'calc(100% - 48px)' : `calc(${sliderProgress}% * 0.88)`,
              }}
            >
              {slideVerified ? (
                <svg className="w-6 h-6 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                </svg>
              ) : (
                <svg className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              )}
            </div>
          </div>
        </div>

        {/* 폼 메시지 피드백 */}
        {formMsg.text && (
          <div
            className={`p-3.5 rounded-2xl text-center text-xs font-bold border transition-all ${
              formMsg.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {formMsg.text}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-2xl transition shadow-xl shadow-emerald-500/20 active:scale-[0.99] disabled:bg-gray-200 disabled:shadow-none disabled:cursor-not-allowed"
        >
          {loading ? '가입 신청 중...' : '약관 동의 및 회원가입 완료'}
        </button>
      </form>

      <p className="text-center text-gray-400 text-[11px]">
        이미 계정이 있으신가요?{' '}
        <Link href="/login" className="text-emerald-600 font-bold hover:underline ml-1">
          로그인하러 가기
        </Link>
      </p>
    </div>
  );
}

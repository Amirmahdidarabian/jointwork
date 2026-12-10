'use client';

import React, { useState } from 'react';
import {
  Boxes,
  Eye,
  EyeOff,
  FolderKanban,
  GanttChartSquare,
  Loader2,
  Lock,
  LogIn,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import type { DisciplineKey } from '@/lib/types';

export function AuthScreen() {
  const { hasAnyUsers, login, register } = useJointwork();
  const [mode, setMode] = useState<'login' | 'register'>(hasAnyUsers ? 'login' : 'register');

  // Login fields
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Register fields
  const [fullName, setFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [jobTitle, setJobTitle] = useState('مدیر پروژه');
  const [primaryDiscipline, setPrimaryDiscipline] = useState<DisciplineKey>('architecture');
  const [showRegPw, setShowRegPw] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!loginUsername.trim() || !loginPassword) {
      setError('لطفاً نام کاربری و رمز عبور خود را وارد کنید.');
      return;
    }
    setSubmitting(true);
    try {
      await login({ username: loginUsername.trim(), password: loginPassword });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود ناموفق بود.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError('لطفاً نام و نام خانوادگی خود را وارد کنید.');
      return;
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/.test(regUsername.trim())) {
      setError(
        'نام کاربری باید بین ۳ تا ۳۲ کاراکتر و شامل حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.'
      );
      return;
    }
    if (regPassword.length < 8) {
      setError('رمز عبور باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (regPassword !== regConfirm) {
      setError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }
    setSubmitting(true);
    try {
      await register({
        fullName: fullName.trim(),
        username: regUsername.trim(),
        password: regPassword,
        jobTitle: jobTitle.trim() || 'مدیر پروژه',
        primaryDiscipline,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ساخت حساب کاربری ناموفق بود.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="auth-screen"
      className="min-h-screen bg-[#F2F6F8] text-[#0F2537] flex items-center justify-center p-4 sm:p-6 lg:p-10"
    >
      <div className="w-full max-w-5xl bg-white border border-slate-200/90 rounded-2xl shadow-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Brand / Architectural Overview Side (Right in RTL) */}
        <section className="lg:col-span-5 bg-[#0F2537] text-slate-100 p-7 sm:p-9 flex flex-col justify-between gap-8 relative overflow-hidden">
          <div className="space-y-6 relative z-10">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#0E7C7B]/25 border border-[#2DD4BF]/40 flex items-center justify-center text-[#2DD4BF]">
                <Boxes className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold tracking-tight text-white leading-none" dir="ltr">
                  Jointwork
                </h1>
                <p className="text-xs text-slate-300 mt-1">سامانه ERP و مدیریت پروژه ساختمانی</p>
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <h2 className="text-xl sm:text-2xl font-extrabold text-white leading-snug">
                پنل اختصاصی کنترل پروژه، طراحی و اجرا
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                حساب کاربری خود را بسازید و پروژه‌های معماری و ساختمانی خود را از فاز صفر تا اجرا در محیطی امن و تفکیک‌شده مدیریت کنید.
              </p>
            </div>

            <div className="space-y-3.5 pt-2">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-white/10 text-[#5EEAD4] flex items-center justify-center shrink-0 mt-0.5">
                  <FolderKanban className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white">چرخه کامل ساخت‌وساز ایران</div>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                    فاز ۰ مطالعات، فاز ۱ کانسپت، فاز ۲ نقشه‌های اجرایی و بخش اجرا با پیشنهاد هوشمند AI و RAG
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-white/10 text-[#5EEAD4] flex items-center justify-center shrink-0 mt-0.5">
                  <GanttChartSquare className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white">گانت، نمایشگر سه‌بعدی BIM و تدارکات</div>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                    مسیر بحرانی CPM، بررسی مدل IFC، کنترل خرید و فاکتور، و گزارش‌گیری ساختاریافته
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-white/10 text-[#5EEAD4] flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white">فضای کاری کاملاً مجزا و امن</div>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                    هر کاربر تنها به پروژه‌ها، فایل‌ها و تیم‌های پنل خود دسترسی دارد و اطلاعات حساب به‌صورت رمزنگاری‌شده محافظت می‌شود.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400 relative z-10">
            <span>فضای کاری یکپارچه طراحی و اجرا</span>
            <span className="inline-flex items-center gap-1 text-[#5EEAD4]">
              <Lock className="w-3.5 h-3.5" />
              <span>دسترسی حفاظت‌شده</span>
            </span>
          </div>
        </section>

        {/* Auth Form Side (Left in RTL) */}
        <section className="lg:col-span-7 p-6 sm:p-9 flex flex-col justify-center">
          <div className="max-w-md w-full mx-auto space-y-6">
            {/* Mode Switcher */}
            <div
              role="tablist"
              aria-label="انتخاب ورود یا ساخت حساب"
              className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 border border-slate-200/80"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                data-testid="auth-tab-login"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-[#0F2537] shadow-sm'
                    : 'text-slate-600 hover:text-[#0F2537]'
                }`}
              >
                <LogIn className="w-4 h-4 text-[#0E7C7B]" />
                <span>ورود به پنل</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                data-testid="auth-tab-register"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-[#0F2537] shadow-sm'
                    : 'text-slate-600 hover:text-[#0F2537]'
                }`}
              >
                <UserPlus className="w-4 h-4 text-[#0E7C7B]" />
                <span>ساخت حساب جدید</span>
              </button>
            </div>

            {error && (
              <div
                role="alert"
                data-testid="auth-error"
                className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 font-medium"
              >
                {error}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4" data-testid="login-form">
                <div>
                  <h2 className="text-lg font-extrabold text-[#0F2537]">ورود به حساب کاربری</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    نام کاربری (یا ایمیل) و رمز عبور خود را برای ورود به پنل اختصاصی وارد کنید.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="login-username" className="block text-xs font-bold text-slate-700">
                    نام کاربری یا ایمیل
                  </label>
                  <input
                    id="login-username"
                    name="username"
                    type="text"
                    dir="ltr"
                    autoComplete="username"
                    required
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    placeholder="e.g. ali_architect"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/15 text-left"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="login-password" className="block text-xs font-bold text-slate-700">
                    رمز عبور
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      name="password"
                      type={showLoginPw ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="current-password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/15 text-left"
                    />
                    <button
                      type="button"
                      aria-label={showLoginPw ? 'پنهان کردن رمز عبور' : 'نمایش رمز عبور'}
                      onClick={() => setShowLoginPw((v) => !v)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    >
                      {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="login-submit-btn"
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0E7C7B] hover:bg-[#0A6261] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>{submitting ? 'در حال بررسی...' : 'ورود به پنل شخصی'}</span>
                </button>

                <p className="text-center text-xs text-slate-500 pt-1">
                  هنوز حساب کاربری ندارید؟{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                    }}
                    className="font-bold text-[#0E7C7B] hover:underline"
                  >
                    ساخت حساب جدید
                  </button>
                </p>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5" data-testid="register-form">
                <div>
                  <h2 className="text-lg font-extrabold text-[#0F2537]">ساخت حساب کاربری جدید</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    مشخصات خود را وارد کنید تا پنل اختصاصی شما بلافاصله ساخته شود.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="reg-fullname" className="block text-xs font-bold text-slate-700">
                      نام و نام خانوادگی
                    </label>
                    <input
                      id="reg-fullname"
                      name="fullName"
                      type="text"
                      autoComplete="name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="مثلاً علی رضایی"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/15"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="reg-username" className="block text-xs font-bold text-slate-700">
                      نام کاربری (انگلیسی)
                    </label>
                    <input
                      id="reg-username"
                      name="username"
                      type="text"
                      dir="ltr"
                      autoComplete="username"
                      required
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="ali_architect"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/15 text-left"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="reg-jobtitle" className="block text-xs font-bold text-slate-700">
                      عنوان شغلی
                    </label>
                    <input
                      id="reg-jobtitle"
                      name="jobTitle"
                      type="text"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="مدیر پروژه / معمار"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/15"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="reg-discipline" className="block text-xs font-bold text-slate-700">
                      تخصص اصلی
                    </label>
                    <select
                      id="reg-discipline"
                      value={primaryDiscipline}
                      onChange={(e) => setPrimaryDiscipline(e.target.value as DisciplineKey)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#0E7C7B]"
                    >
                      <option value="architecture">معماری</option>
                      <option value="civil">عمران و سازه</option>
                      <option value="mep">تأسیسات مکانیکی</option>
                      <option value="electrical">تأسیسات برقی</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="reg-password" className="block text-xs font-bold text-slate-700">
                      رمز عبور (حداقل ۸ کاراکتر)
                    </label>
                    <div className="relative">
                      <input
                        id="reg-password"
                        name="password"
                        type={showRegPw ? 'text' : 'password'}
                        dir="ltr"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/15 text-left"
                      />
                      <button
                        type="button"
                        aria-label={showRegPw ? 'پنهان کردن رمز عبور' : 'نمایش رمز عبور'}
                        onClick={() => setShowRegPw((v) => !v)}
                        className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                      >
                        {showRegPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="reg-confirm" className="block text-xs font-bold text-slate-700">
                      تکرار رمز عبور
                    </label>
                    <input
                      id="reg-confirm"
                      name="confirmPassword"
                      type={showRegPw ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={regConfirm}
                      onChange={(e) => setRegConfirm(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/15 text-left"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="register-submit-btn"
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0E7C7B] hover:bg-[#0A6261] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm mt-1"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <UserPlus className="w-4 h-4" />
                  )}
                  <span>{submitting ? 'در حال ساخت پنل...' : 'ساخت حساب و ورود به پنل'}</span>
                </button>

                <p className="text-center text-xs text-slate-500 pt-1">
                  قبلاً حساب ساخته‌اید؟{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className="font-bold text-[#0E7C7B] hover:underline"
                  >
                    وارد شوید
                  </button>
                </p>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

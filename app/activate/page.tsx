'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';

function ActivationForm() {
  const token = useSearchParams().get('token') || '';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <main className="mx-auto my-12 max-w-md space-y-4 rounded-2xl border bg-white p-6" dir="rtl">
      <h1 className="text-xl font-bold">فعال‌سازی حساب جوین‌ورک</h1>
      <p className="text-sm text-slate-600">برای حسابی که در پروژه براتون تعریف شده نام کاربری و رمز عبور بسازید.</p>
      <form className="space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        try {
          const fields = new FormData(event.currentTarget);
          const response = await fetch('/api/auth/activate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Jointwork' },
            body: JSON.stringify({ token, username: fields.get('username'), password: fields.get('password') }),
          });
          if (!response.ok) throw new Error((await response.json()).error);
          window.location.replace('/');
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'خطا در فعال‌سازی حساب');
        } finally {
          setBusy(false);
        }
      }}>
        <label className="block text-sm">نام کاربری<input className="mt-1 w-full rounded-lg border p-2" name="username" autoComplete="username" required dir="ltr" /></label>
        <label className="block text-sm">رمز عبور<input className="mt-1 w-full rounded-lg border p-2" name="password" type="password" autoComplete="new-password" required dir="ltr" /></label>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {!token && <p role="alert" className="text-sm text-rose-700">پیوند دعوت‌نامه را باز کنید.</p>}
        <button disabled={busy || !token} className="rounded-lg bg-teal-800 px-4 py-2 text-white disabled:opacity-50">فعال‌سازی حساب</button>
      </form>
    </main>
  );
}

export default function ActivatePage() {
  return <Suspense fallback={null}><ActivationForm /></Suspense>;
}

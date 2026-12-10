'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useUserAuth } from '@/contexts/UserAuthContext';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const { confirmPasswordResetLink } = useUserAuth();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!token) {
    return (
      <div className="rounded-2xl bg-card-bg p-6 text-center shadow-sm">
        <h1 className="text-xl font-bold">Invalid reset link (தவறான கடவுச்சொல் மீட்டமைப்பு இணைப்பு)</h1>
        <p className="mt-2 text-sm text-foreground/60">
          This password reset link is missing its token. Request a new one from the sign-in screen. (இந்தக் கடவுச்சொல் மீட்டமைப்பு இணைப்பில் தேவையான குறியீடு இல்லை. உள்நுழைவுத் திரையில் புதிய இணைப்பைக் கோரவும்.)
        </p>
        <Link href="/" className="mt-4 inline-block text-sm font-medium text-accent-red hover:underline">
          Back to home (முகப்புக்குத் திரும்பு)
        </Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="rounded-2xl bg-card-bg p-6 text-center shadow-sm">
        <h1 className="text-xl font-bold">Password updated (கடவுச்சொல் புதுப்பிக்கப்பட்டது)</h1>
        <p className="mt-2 text-sm text-foreground/60">
          Your password has been changed successfully. You can now sign in with your new password. (உங்கள் கடவுச்சொல் வெற்றிகரமாக மாற்றப்பட்டது. இப்போது புதிய கடவுச்சொல்லைக் கொண்டு உள்நுழையலாம்.)
        </p>
        <Link href="/" className="mt-4 inline-block rounded-lg bg-accent-red px-4 py-2 text-sm font-medium text-white hover:bg-accent-red/90">
          Go to home (முகப்புக்குச் செல்)
        </Link>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match (கடவுச்சொற்கள் பொருந்தவில்லை)');
      return;
    }
    setSubmitting(true);
    try {
      await confirmPasswordResetLink(token, password, confirmPassword);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password (கடவுச்சொல்லை மாற்ற முடியவில்லை)');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl bg-card-bg p-6 shadow-sm">
      <h1 className="text-xl font-bold">Choose a new password (புதிய கடவுச்சொல்லைத் தேர்ந்தெடுக்கவும்)</h1>
      <p className="mt-1 text-sm text-foreground/60">
        This link works once and expires 15 minutes after it was sent. (இந்த இணைப்பை ஒருமுறை மட்டுமே பயன்படுத்த முடியும்; அனுப்பப்பட்ட 15 நிமிடங்களுக்குப் பிறகு காலாவதியாகும்.)
      </p>
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div>
          <label htmlFor="rp-password" className="block text-sm font-medium">New password (புதிய கடவுச்சொல்)</label>
          <input
            id="rp-password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-accent-red focus:outline-none"
          />
          <p className="mt-1 text-xs text-foreground/40">At least 8 characters with a letter and a number. (குறைந்தது 8 எழுத்துகள், ஓர் ஆங்கில எழுத்து மற்றும் ஓர் எண் இருக்க வேண்டும்.)</p>
        </div>
        <div>
          <label htmlFor="rp-confirm" className="block text-sm font-medium">Confirm new password (புதிய கடவுச்சொல் உறுதிப்படுத்தல்)</label>
          <input
            id="rp-confirm"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-accent-red focus:outline-none"
          />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-accent-red py-2.5 text-sm font-medium text-white hover:bg-accent-red/90 disabled:opacity-50"
        >
          {submitting ? 'Updating… (புதுப்பிக்கிறது)' : 'Update password (கடவுச்சொல்லைப் புதுப்பி)'}
        </button>
      </form>
      <p className="mt-3 text-center text-xs text-foreground/40">
        Link expired or already used? (இணைப்பு காலாவதியாகிவிட்டதா அல்லது ஏற்கனவே பயன்படுத்தப்பட்டதா?){' '}
        <Link href="/" className="text-accent-red hover:underline">Request a new reset (புதிய மீட்டல் கோரு)</Link>
      </p>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md items-center px-4 py-12">
      <div className="w-full">
        <Suspense>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </main>
  );
}

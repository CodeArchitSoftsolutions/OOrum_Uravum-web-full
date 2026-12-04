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
        <h1 className="text-xl font-bold">Invalid reset link</h1>
        <p className="mt-2 text-sm text-foreground/60">
          This password reset link is missing its token. Request a new one from the sign-in screen.
        </p>
        <Link href="/" className="mt-4 inline-block text-sm font-medium text-accent-red hover:underline">
          Back to home
        </Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="rounded-2xl bg-card-bg p-6 text-center shadow-sm">
        <h1 className="text-xl font-bold">Password updated</h1>
        <p className="mt-2 text-sm text-foreground/60">
          Your password has been changed successfully. You can now sign in with your new password.
        </p>
        <Link href="/" className="mt-4 inline-block rounded-lg bg-accent-red px-4 py-2 text-sm font-medium text-white hover:bg-accent-red/90">
          Go to home
        </Link>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setSubmitting(true);
    try {
      await confirmPasswordResetLink(token, password, confirmPassword);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl bg-card-bg p-6 shadow-sm">
      <h1 className="text-xl font-bold">Choose a new password</h1>
      <p className="mt-1 text-sm text-foreground/60">
        This link works once and expires 15 minutes after it was sent.
      </p>
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div>
          <label htmlFor="rp-password" className="block text-sm font-medium">New password</label>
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
          <p className="mt-1 text-xs text-foreground/40">At least 8 characters with a letter and a number.</p>
        </div>
        <div>
          <label htmlFor="rp-confirm" className="block text-sm font-medium">Confirm new password</label>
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
          {submitting ? 'Updating…' : 'Update password'}
        </button>
      </form>
      <p className="mt-3 text-center text-xs text-foreground/40">
        Link expired or already used?{' '}
        <Link href="/" className="text-accent-red hover:underline">Request a new reset</Link>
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

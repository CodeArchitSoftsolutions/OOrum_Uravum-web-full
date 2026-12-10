'use client';

import { useState } from 'react';
import { useUserAuth } from '@/contexts/UserAuthContext';

/**
 * Blocking overlay shown when the signed-in user must set a new password
 * (e.g. after an admin-issued temporary password). The user cannot dismiss
 * it — they must change the password or log out.
 */
export default function ForcePasswordChangeGate() {
  const { user, changePassword, logout } = useUserAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!user?.mustChangePassword) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match (புதிய கடவுச்சொற்கள் பொருந்தவில்லை)');
      return;
    }
    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword, confirmPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password (கடவுச்சொல்லை மாற்ற முடியவில்லை)');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <h2 className="text-lg font-bold text-gray-900">Set a new password (புதிய கடவுச்சொல்லை அமைக்கவும்)</h2>
        <p className="mt-1 text-sm text-gray-600">
          Your account was reset by an administrator. Choose a new password to continue. (நிர்வாகி உங்கள் கணக்கை மீட்டமைத்துள்ளார். தொடர புதிய கடவுச்சொல்லைத் தேர்ந்தெடுக்கவும்.)
        </p>
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="gate-current" className="block text-sm font-medium text-gray-700">Temporary password (தற்காலிக கடவுச்சொல்)</label>
            <input
              id="gate-current"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-accent-red focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="gate-new" className="block text-sm font-medium text-gray-700">New password (புதிய கடவுச்சொல்)</label>
            <input
              id="gate-new"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-accent-red focus:outline-none"
            />
            <p className="mt-1 text-xs text-gray-400">At least 8 characters with a letter and a number. (குறைந்தது 8 எழுத்துகள், ஓர் ஆங்கில எழுத்து மற்றும் ஓர் எண் இருக்க வேண்டும்.)</p>
          </div>
          <div>
            <label htmlFor="gate-confirm" className="block text-sm font-medium text-gray-700">Confirm new password (புதிய கடவுச்சொல் உறுதிப்படுத்தல்)</label>
            <input
              id="gate-confirm"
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
            {submitting ? 'Saving… (சேமிக்கிறது)' : 'Set new password (புதிய கடவுச்சொல்லை அமைக்கவும்)'}
          </button>
        </form>
        <button
          onClick={logout}
          className="mt-3 w-full text-center text-xs text-gray-400 hover:text-gray-600"
        >
          Log out instead (அதற்குப் பதிலாக வெளியேறு)
        </button>
      </div>
    </div>
  );
}

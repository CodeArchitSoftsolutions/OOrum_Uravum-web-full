'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useUserAuth } from '@/contexts/UserAuthContext';

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function AuthModal({ isOpen, onClose }: AuthModalProps) {
  const { login, requestRegistrationCode, verifyRegistrationCode, requestPasswordReset, confirmPasswordReset, loginWithGoogle } = useUserAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [verificationCodeSent, setVerificationCodeSent] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [googleClientId, setGoogleClientId] = useState('');
  const googleButtonRef = useRef<HTMLDivElement>(null);

  // Login fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Register fields
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotCodeSent, setForgotCodeSent] = useState(false);
  const [forgotPassword, setForgotPassword] = useState('');
  const [forgotConfirm, setForgotConfirm] = useState('');

  const resetFields = useCallback(() => {
    setEmail(''); setPassword('');
    setRegFirstName(''); setRegLastName(''); setRegEmail(''); setRegPhone(''); setRegAddress(''); setRegPassword(''); setRegConfirm('');
    setForgotEmail(''); setForgotCode(''); setForgotCodeSent(false); setForgotPassword(''); setForgotConfirm('');
    setVerificationCode(''); setVerificationCodeSent(false);
    setError(''); setNotice('');
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    fetch(`${API_URL}/public-auth/config`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load sign-in options');
        return response.json();
      })
      .then((config: { googleClientId?: string }) => {
        if (active) setGoogleClientId(config.googleClientId || '');
      })
      .catch(() => {
        if (active) setGoogleClientId('');
      });
    return () => { active = false; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !googleClientId) return;
    let cancelled = false;
    const handleGoogleSignIn = async (credential: string) => {
      setError('');
      setSubmitting(true);
      try {
        await loginWithGoogle(credential);
        resetFields();
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed (Google மூலம் உள்நுழைய முடியவில்லை)');
      } finally {
        setSubmitting(false);
      }
    };
    window.oorumGoogleSignInCallback = handleGoogleSignIn;
    const renderGoogleButton = () => {
      if (cancelled || !window.google || !googleButtonRef.current) return;
      googleButtonRef.current.replaceChildren();
      if (window.oorumGoogleInitializedClientId !== googleClientId) {
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: ({ credential }) => {
            void window.oorumGoogleSignInCallback?.(credential);
          },
        });
        window.oorumGoogleInitializedClientId = googleClientId;
      }
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        width: 360,
      });
    };

    if (window.google) {
      renderGoogleButton();
    } else {
      const scriptId = 'google-identity-services';
      let script = document.getElementById(scriptId) as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = scriptId;
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderGoogleButton);
      return () => {
        cancelled = true;
        if (window.oorumGoogleSignInCallback === handleGoogleSignIn) {
          window.oorumGoogleSignInCallback = undefined;
        }
        script?.removeEventListener('load', renderGoogleButton);
      };
    }

    return () => {
      cancelled = true;
      if (window.oorumGoogleSignInCallback === handleGoogleSignIn) {
        window.oorumGoogleSignInCallback = undefined;
      }
    };
  }, [isOpen, googleClientId, loginWithGoogle, onClose, resetFields]);

  if (!isOpen) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSubmitting(true);
    try {
      await login(email, password);
      resetFields();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed (உள்நுழைய முடியவில்லை)');
    } finally { setSubmitting(false); }
  };

  const registrationData = () => {
    const firstName = regFirstName.trim();
    const lastName = regLastName.trim();
    return {
      firstName,
      lastName,
      name: `${firstName} ${lastName}`.trim(),
      email: regEmail,
      phone: regPhone || undefined,
      address: regAddress || undefined,
      password: regPassword,
      confirmPassword: regConfirm,
    };
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (verificationCodeSent) {
        await verifyRegistrationCode({ ...registrationData(), verificationCode });
        resetFields();
        onClose();
      } else {
        if (!regFirstName.trim() || !regLastName.trim()) throw new Error('First name and surname are required (முதல் பெயரும் குடும்பப் பெயரும் தேவை)');
        if (regPassword !== regConfirm) throw new Error('Passwords do not match (கடவுச்சொற்கள் பொருந்தவில்லை)');
        if (regPassword.length < 8) throw new Error('Password must be at least 8 characters (கடவுச்சொல் குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்)');
        if (!/[a-zA-Z]/.test(regPassword) || !/[0-9]/.test(regPassword)) {
          throw new Error('Password must contain at least one letter and one number (கடவுச்சொல்லில் குறைந்தது ஓர் ஆங்கில எழுத்தும் ஓர் எண்ணும் இருக்க வேண்டும்)');
        }
        await requestRegistrationCode(registrationData());
        setVerificationCodeSent(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed (பதிவு செய்ய முடியவில்லை)');
    } finally { setSubmitting(false); }
  };

  const handleResendCode = async () => {
    setError('');
    setSubmitting(true);
    try {
      await requestRegistrationCode(registrationData());
      setVerificationCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend verification code (சரிபார்ப்புக் குறியீட்டை மீண்டும் அனுப்ப முடியவில்லை)');
    } finally { setSubmitting(false); }
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setVerificationCodeSent(false);
    setVerificationCode('');
    setForgotEmail('');
    setForgotCodeSent(false);
    setForgotCode('');
    setForgotPassword('');
    setForgotConfirm('');
    setError('');
    setNotice('');
  };

  const openForgotPassword = () => {
    setMode('forgot');
    setForgotEmail(email);
    setForgotCode('');
    setForgotCodeSent(false);
    setForgotPassword('');
    setForgotConfirm('');
    setError('');
    setNotice('');
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setNotice(''); setSubmitting(true);
    try {
      await requestPasswordReset(forgotEmail);
      setForgotCodeSent(true);
      setForgotCode('');
      setNotice('If an account with that email exists, a password reset code has been sent. (அந்த மின்னஞ்சலுடன் கணக்கு இருந்தால், கடவுச்சொல் மீட்டமைப்புக் குறியீடு அனுப்பப்பட்டுள்ளது.)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send password reset code (கடவுச்சொல் மீட்டமைப்புக் குறியீட்டை அனுப்ப முடியவில்லை)');
    } finally { setSubmitting(false); }
  };

  const handleForgotResend = async () => {
    setError(''); setNotice(''); setSubmitting(true);
    try {
      await requestPasswordReset(forgotEmail);
      setForgotCode('');
      setNotice('If an account with that email exists, a password reset code has been sent. (அந்த மின்னஞ்சலுடன் கணக்கு இருந்தால், கடவுச்சொல் மீட்டமைப்புக் குறியீடு அனுப்பப்பட்டுள்ளது.)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend password reset code (கடவுச்சொல் மீட்டமைப்புக் குறியீட்டை மீண்டும் அனுப்ப முடியவில்லை)');
    } finally { setSubmitting(false); }
  };

  const handleForgotConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setNotice(''); setSubmitting(true);
    try {
      if (forgotCode.length !== 6) throw new Error('Enter the 6-digit reset code (6 இலக்க மீட்டமைப்புக் குறியீட்டை உள்ளிடவும்)');
      if (forgotPassword !== forgotConfirm) throw new Error('Passwords do not match (கடவுச்சொற்கள் பொருந்தவில்லை)');
      if (forgotPassword.length < 8) throw new Error('Password must be at least 8 characters (கடவுச்சொல் குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்)');
      if (!/[a-zA-Z]/.test(forgotPassword) || !/[0-9]/.test(forgotPassword)) {
        throw new Error('Password must contain at least one letter and one number (கடவுச்சொல்லில் குறைந்தது ஓர் ஆங்கில எழுத்தும் ஓர் எண்ணும் இருக்க வேண்டும்)');
      }
      await confirmPasswordReset({
        email: forgotEmail,
        verificationCode: forgotCode,
        password: forgotPassword,
        confirmPassword: forgotConfirm,
      });
      const resetEmail = forgotEmail;
      resetFields();
      setMode('login');
      setEmail(resetEmail);
      setNotice('Password updated successfully. Please log in. (கடவுச்சொல் வெற்றிகரமாகப் புதுப்பிக்கப்பட்டது. உள்நுழையவும்.)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password (கடவுச்சொல்லை மீட்டமைக்க முடியவில்லை)');
    } finally { setSubmitting(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[100] p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] max-h-[90dvh] overscroll-contain overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b">
          <div className="flex gap-1">
            <button
              onClick={() => switchMode('login')}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${mode === 'login' ? 'bg-accent-red text-white' : 'text-gray-500 hover:bg-gray-100'}`}
            >
              Log In (உள்நுழைய)
            </button>
            <button
              onClick={() => switchMode('register')}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${mode === 'register' ? 'bg-accent-red text-white' : 'text-gray-500 hover:bg-gray-100'}`}
            >
              Sign Up (பதிவு செய்ய)
            </button>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400" aria-label="Close (மூடு)">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="p-5">
          {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{error}</div>}
          {notice && <div className="mb-4 p-3 bg-green-50 border border-green-200 text-green-700 rounded-lg text-sm">{notice}</div>}

          {/* Login Form */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Email (மின்னஞ்சல்)</label>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="your@email.com" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-sm font-medium">Password (கடவுச்சொல்)</label>
                  <button type="button" onClick={openForgotPassword} className="text-xs text-accent-red font-medium hover:underline">
                    Forgot password? (கடவுச்சொல் மறந்துவிட்டதா?)
                  </button>
                </div>
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required placeholder="••••••" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
              </div>
              <button type="submit" disabled={submitting} className="w-full bg-accent-red text-white py-2.5 rounded-lg text-sm font-bold hover:bg-accent-red/90 disabled:opacity-50 transition-colors">
                {submitting ? 'Logging in... (உள்நுழைகிறது)' : 'Log In (உள்நுழைய)'}
              </button>
              <p className="text-center text-xs text-gray-500">
                Don&apos;t have an account? (கணக்கு இல்லையா?) <button type="button" onClick={() => { setMode('register'); setError(''); }} className="text-accent-red font-medium hover:underline">Sign up (பதிவு செய்யவும்)</button>
              </p>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={forgotCodeSent ? handleForgotConfirm : handleForgotRequest} className="space-y-4">
              {!forgotCodeSent ? (
                <>
                  <p className="text-sm text-gray-600">
                    Enter your account email and we will send a 6-digit reset code if the account exists. (உங்கள் கணக்கின் மின்னஞ்சல் முகவரியை உள்ளிடவும்; கணக்கு இருந்தால் 6 இலக்க மீட்டமைப்புக் குறியீட்டை அனுப்புவோம்.)
                  </p>
                  <div>
                    <label className="block text-sm font-medium mb-1" htmlFor="forgot-email">Email (மின்னஞ்சல்)</label>
                    <input
                      id="forgot-email"
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      required
                      placeholder="your@email.com"
                      className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                    />
                  </div>
                  <button type="submit" disabled={submitting} className="w-full bg-accent-red text-white py-2.5 rounded-lg text-sm font-bold hover:bg-accent-red/90 disabled:opacity-50 transition-colors">
                    {submitting ? 'Sending code... (குறியீடு அனுப்புகிறது)' : 'Send reset code (மீட்டுக் குறியீட்டை அனுப்பு)'}
                  </button>
                  <p className="text-center text-xs text-gray-500">
                    Remembered it? (நினைவுக்கு வந்துவிட்டதா?) <button type="button" onClick={() => switchMode('login')} className="text-accent-red font-medium hover:underline">Back to log in (உள்நுழைவுக்குத் திரும்பு)</button>
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm text-gray-600" role="status">
                    We sent a reset code to <strong>{forgotEmail}</strong>. Enter it with your new password. (<strong>{forgotEmail}</strong> முகவரிக்கு மீட்டமைப்புக் குறியீட்டை அனுப்பியுள்ளோம். புதிய கடவுச்சொல்லுடன் குறியீட்டையும் உள்ளிடவும்.)
                  </p>
                  <div>
                    <label className="block text-sm font-medium mb-1" htmlFor="forgot-reset-code">Reset code (மீட்டமைப்புக் குறியீடு)</label>
                    <input
                      id="forgot-reset-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      value={forgotCode}
                      onChange={(e) => setForgotCode(e.target.value.replace(/\D/g, ''))}
                      required
                      placeholder="6-digit code (6 இலக்கக் குறியீடு)"
                      className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1" htmlFor="forgot-new-password">New password (புதிய கடவுச்சொல்)</label>
                    <input
                      id="forgot-new-password"
                      type="password"
                      autoComplete="new-password"
                      value={forgotPassword}
                      onChange={(e) => setForgotPassword(e.target.value)}
                      required
                      placeholder="Min 8 characters, letter + number (குறைந்தது 8 எழுத்துகள்; எழுத்தும் எண்ணும்)"
                      className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1" htmlFor="forgot-confirm-password">Confirm new password (புதிய கடவுச்சொல் உறுதிப்படுத்தல்)</label>
                    <input
                      id="forgot-confirm-password"
                      type="password"
                      autoComplete="new-password"
                      value={forgotConfirm}
                      onChange={(e) => setForgotConfirm(e.target.value)}
                      required
                      placeholder="Confirm new password (புதிய கடவுச்சொல்லை உறுதிப்படுத்தவும்)"
                      className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                    />
                  </div>
                  <button type="submit" disabled={submitting || forgotCode.length !== 6} className="w-full bg-accent-red text-white py-2.5 rounded-lg text-sm font-bold hover:bg-accent-red/90 disabled:opacity-50 transition-colors">
                    {submitting ? 'Resetting password... (கடவுச்சொல்லை மாற்றுகிறது)' : 'Reset password (கடவுச்சொல்லை மாற்று)'}
                  </button>
                  <div className="flex items-center justify-between text-xs">
                    <button type="button" disabled={submitting} onClick={handleForgotResend} className="text-accent-red font-medium hover:underline disabled:opacity-50">
                      Resend code (குறியீட்டை மீண்டும் அனுப்பு)
                    </button>
                    <button type="button" onClick={() => { setForgotCodeSent(false); setForgotCode(''); setForgotPassword(''); setForgotConfirm(''); setError(''); setNotice(''); }} className="text-gray-500 hover:underline">
                      Use a different email (வேறு மின்னஞ்சலைப் பயன்படுத்து)
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {/* Register Form */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3">
              {verificationCodeSent ? (
                <>
                  <p className="text-sm text-gray-600" role="status">
                    We sent a verification code to <strong>{regEmail}</strong>. Enter it below to finish creating your account. (<strong>{regEmail}</strong> முகவரிக்கு சரிபார்ப்புக் குறியீட்டை அனுப்பியுள்ளோம். கணக்கை உருவாக்கக் குறியீட்டை கீழே உள்ளிடவும்.)
                  </p>
                  <div>
                    <label className="block text-sm font-medium mb-1" htmlFor="signup-verification-code">Email verification code (மின்னஞ்சல் சரிபார்ப்புக் குறியீடு)</label>
                    <input
                      id="signup-verification-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ''))}
                      required
                      placeholder="6-digit code (6 இலக்கக் குறியீடு)"
                      className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                    />
                  </div>
                  <button type="submit" disabled={submitting || verificationCode.length !== 6} className="w-full bg-accent-red text-white py-2.5 rounded-lg text-sm font-bold hover:bg-accent-red/90 disabled:opacity-50 transition-colors">
                    {submitting ? 'Verifying... (சரிபார்க்கிறது)' : 'Verify email and create account (மின்னஞ்சலைச் சரிபார்த்து கணக்கை உருவாக்கு)'}
                  </button>
                  <div className="flex items-center justify-between text-xs">
                    <button type="button" disabled={submitting} onClick={handleResendCode} className="text-accent-red font-medium hover:underline disabled:opacity-50">
                      Resend code (குறியீட்டை மீண்டும் அனுப்பு)
                    </button>
                    <button type="button" onClick={() => { setVerificationCodeSent(false); setVerificationCode(''); setError(''); }} className="text-gray-500 hover:underline">
                      Edit registration details (பதிவு விவரங்களைத் திருத்து)
                    </button>
                  </div>
                </>
              ) : (
                <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1" htmlFor="reg-first-name">First Name * (முதல் பெயர்)</label>
                  <input id="reg-first-name" type="text" autoComplete="given-name" maxLength={100} value={regFirstName} onChange={(e) => setRegFirstName(e.target.value)} required placeholder="First name (முதல் பெயர்)" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1" htmlFor="reg-last-name">Surname * (குடும்பப் பெயர்)</label>
                  <input id="reg-last-name" type="text" autoComplete="family-name" maxLength={100} value={regLastName} onChange={(e) => setRegLastName(e.target.value)} required placeholder="Surname (குடும்பப் பெயர்)" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Email * (மின்னஞ்சல்)</label>
                <input type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required placeholder="your@email.com" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Phone (தொலைபேசி)</label>
                <input type="tel" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} placeholder="+94 77 123 4567" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Address (முகவரி)</label>
                <input type="text" value={regAddress} onChange={(e) => setRegAddress(e.target.value)} placeholder="Your address (உங்கள் முகவரி)" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Password * (கடவுச்சொல்)</label>
                <input type="password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required placeholder="Min 8 characters, letter + number (குறைந்தது 8 எழுத்துகள்; எழுத்தும் எண்ணும்)" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Confirm Password * (கடவுச்சொல் உறுதிப்படுத்தல்)</label>
                <input type="password" value={regConfirm} onChange={(e) => setRegConfirm(e.target.value)} required placeholder="Confirm password (கடவுச்சொல்லை உறுதிப்படுத்தவும்)" className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red" />
              </div>
              <button type="submit" disabled={submitting} className="w-full bg-accent-red text-white py-2.5 rounded-lg text-sm font-bold hover:bg-accent-red/90 disabled:opacity-50 transition-colors">
                {submitting ? 'Sending code... (குறியீடு அனுப்புகிறது)' : 'Send Verification Code (சரிபார்ப்பு குறியீட்டை அனுப்பு)'}
              </button>
              <p className="text-center text-xs text-gray-500">
                Already have an account? (ஏற்கனவே கணக்கு உள்ளதா?) <button type="button" onClick={() => { setMode('login'); setError(''); }} className="text-accent-red font-medium hover:underline">Log in (உள்நுழையவும்)</button>
              </p>
                </>
              )}
            </form>
          )}

          {googleClientId && (mode === 'login' || (mode === 'register' && !verificationCodeSent)) && (
            <div className="mt-5">
              <div className="mb-3 flex items-center gap-3 text-xs text-gray-400">
                <span className="h-px flex-1 bg-gray-200" />
                <span>or continue with Google (அல்லது Google மூலம் தொடரவும்)</span>
                <span className="h-px flex-1 bg-gray-200" />
              </div>
              <div ref={googleButtonRef} className="flex justify-center" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import nodemailer from 'nodemailer';

const OTP_LIFETIME_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

export const emailVerificationLimits = {
  lifetimeMs: OTP_LIFETIME_MS,
  resendCooldownMs: RESEND_COOLDOWN_MS,
  maxAttempts: MAX_OTP_ATTEMPTS,
};

export function isEmailDeliveryConfigured(): boolean {
  const host = process.env.SMTP_HOST || '';
  if (host === 'localhost' || host === '127.0.0.1') return true;
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function createMailer() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.replace(/\s/g, '');
  if (!isLocal && (!user || !pass)) {
    throw new Error('SMTP_USER and SMTP_PASS must be configured to send verification emails.');
  }

  const port = Number(process.env.SMTP_PORT || (isLocal ? 25 : 465));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid TCP port.');
  }

  return {
    transporter: nodemailer.createTransport({
      host,
      port,
      secure: isLocal ? false : (process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465),
      tls: isLocal ? { rejectUnauthorized: false } : undefined,
      auth: isLocal ? undefined : { user, pass },
    }),
    from: process.env.SMTP_FROM || `Oorum Uravum <${user ?? 'no-reply@localhost'}>`,
  };
}

export async function sendSignupVerificationEmail(email: string, name: string, code: string): Promise<void> {
  const { transporter, from } = createMailer();
  await transporter.sendMail({
    from,
    to: email,
    subject: 'Verify your Oorum Uravum account',
    text: [
      `Hello ${name},`,
      '',
      `Your verification code is ${code}.`,
      'It expires in 10 minutes and can only be used once.',
      '',
      'If you did not request this account, you can ignore this email.',
    ].join('\n'),
  });
}

export function frontendBaseUrl(): string {
  return (process.env.FRONTEND_URL || process.env.SITE_URL || 'https://oorumuravum.com').replace(/\/+$/, '');
}

export async function sendPasswordResetEmail(email: string, name: string, code: string, resetUrl?: string): Promise<void> {
  const { transporter, from } = createMailer();
  await transporter.sendMail({
    from,
    to: email,
    subject: 'Reset your Oorum Uravum password',
    text: [
      `Hello ${name},`,
      '',
      resetUrl
        ? `Reset your password using this single-use link (valid for 15 minutes):\n${resetUrl}\n\nOr enter this code in the app: ${code}`
        : `Your password reset code is ${code}.`,
      'The code expires in 10 minutes and can only be used once.',
      '',
      'If you did not request a password reset, you can ignore this email.',
    ].join('\n'),
  });
}

export async function sendTempPasswordEmail(email: string, name: string, tempPassword: string, loginUrl?: string): Promise<void> {
  const { transporter, from } = createMailer();
  await transporter.sendMail({
    from,
    to: email,
    subject: 'Your Oorum Uravum temporary password',
    text: [
      `Hello ${name},`,
      '',
      'An administrator has reset your account password. Your sign-in details:',
      '',
      `  Account email: ${email}`,
      loginUrl ? `  Login page: ${loginUrl}` : null,
      `  Temporary password: ${tempPassword}`,
      '',
      'Sign in with the temporary password above — you will be required to choose a new password immediately afterwards.',
      'For your security, this temporary password stops working as soon as you set a new one.',
      '',
      'If you did not expect this, contact the administrator right away.',
    ].filter((line): line is string => line !== null).join('\n'),
  });
}

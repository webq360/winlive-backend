import nodemailer from 'nodemailer';
import { EmailToken } from '../models/EmailToken';
import crypto from 'crypto';

// Create transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: false, // true for 465, false for other ports
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

/**
 * Generate token for email verification/password reset
 */
export const generateEmailToken = async (
  email: string,
  type: 'verification' | 'password_reset'
): Promise<string> => {
  // Generate random token
  const token = crypto.randomBytes(32).toString('hex');

  // Save token to database
  await EmailToken.create({
    email: email.toLowerCase().trim(),
    token,
    type,
  });

  return token;
};

/**
 * Generate 6-digit OTP for password reset
 */
export const generatePasswordResetOtp = async (
  email: string
): Promise<string> => {
  const normalizedEmail = email.toLowerCase().trim();

  // Delete old password reset tokens for this email
  await EmailToken.deleteMany({ email: normalizedEmail, type: 'password_reset' });

  // Generate cryptographically secure 6-digit numeric OTP
  const otp = crypto.randomInt(100000, 1000000).toString();

  // Save token with 15 minutes expiry
  await EmailToken.create({
    email: normalizedEmail,
    token: otp,
    type: 'password_reset',
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });

  return otp;
};

/**
 * Generate 6-digit OTP for email binding/verification
 */
export const generateVerificationOtp = async (
  email: string
): Promise<string> => {
  const normalizedEmail = email.toLowerCase().trim();
  await EmailToken.deleteMany({ email: normalizedEmail, type: 'verification' });

  const otp = crypto.randomInt(100000, 1000000).toString();
  await EmailToken.create({
    email: normalizedEmail,
    token: otp,
    type: 'verification',
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });

  return otp;
};

/**
 * Send 6-digit OTP email for binding/verifying account email
 */
export const sendEmailBindingOtpEmail = async (
  email: string,
  otp: string,
  username?: string
): Promise<boolean> => {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return false;
  }

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; padding: 20px; background: #0F0C29; color: #FFFFFF; border-radius: 12px;">
      <h2 style="color: #F3BD48;">WinLive Email Verification</h2>
      <p>Hi ${username || 'User'},</p>
      <p>Use the verification code below to bind and verify your email address:</p>
      <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #F3BD48; padding: 14px 0;">
        ${otp}
      </div>
      <p style="color: #CCCCCC; font-size: 12px;">This code expires in 15 minutes. If you did not request this, please ignore this email.</p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: email,
      subject: 'WinLive - Email Verification Code',
      html: htmlContent,
    });
    return true;
  } catch (err) {
    console.error('Error sending email binding OTP:', err);
    return false;
  }
};

/**
 * Verify email token or OTP
 */
export const verifyEmailToken = async (
  email: string,
  token: string,
  type: 'verification' | 'password_reset'
): Promise<boolean> => {
  const normalizedEmail = email.toLowerCase().trim();
  const normalizedToken = token.trim();

  const result = await EmailToken.findOne({
    email: normalizedEmail,
    token: normalizedToken,
    type,
    expiresAt: { $gt: new Date() }, // Not expired
  });

  if (result) {
    // Delete token after verification
    await EmailToken.deleteOne({ _id: result._id });
    return true;
  }

  return false;
};

/**
 * Send Email Verification Email
 */
export const sendVerificationEmail = async (
  email: string,
  username: string,
  verificationLink: string
): Promise<void> => {
  const htmlContent = `
    <h2>Welcome to WinLive, ${username}!</h2>
    <p>Please verify your email address to complete your registration.</p>
    <p>
      <a href="${verificationLink}" style="background-color: #FF2A85; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">
        Verify Email
      </a>
    </p>
    <p>Or copy this link: ${verificationLink}</p>
    <p>This link will expire in 24 hours.</p>
  `;

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || 'noreply@winlive.com',
    to: email,
    subject: 'Verify Your WinLive Email',
    html: htmlContent,
  });
};

/**
 * Send Password Reset OTP Email
 */
export const sendPasswordResetOtpEmail = async (
  email: string,
  otp: string,
  username?: string
): Promise<void> => {
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; background-color: #0f0c29; padding: 28px; color: #ffffff; border-radius: 14px; max-width: 500px; margin: auto;">
      <h2 style="color: #F3BD48; text-align: center; margin-bottom: 8px;">WinLive Password Reset</h2>
      <p style="color: #d1d5db; text-align: center; font-size: 14px;">Hello ${username || 'User'},</p>
      <p style="color: #d1d5db; text-align: center; font-size: 14px;">Use the following 6-digit verification code to reset your password:</p>
      <div style="background-color: #1e1035; border: 1.5px solid #F3BD48; border-radius: 12px; padding: 18px; text-align: center; margin: 24px 0;">
        <span style="font-size: 34px; font-weight: bold; letter-spacing: 10px; color: #F3BD48;">${otp}</span>
      </div>
      <p style="color: #9ca3af; font-size: 12px; text-align: center;">This code will expire in 15 minutes. If you did not request this, please ignore this email.</p>
      <hr style="border: 0; border-top: 1px solid #2d264f; margin: 20px 0;" />
      <p style="color: #6b7280; font-size: 11px; text-align: center;">© ${new Date().getFullYear()} WinLive. All rights reserved.</p>
    </div>
  `;

  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    console.log(`[WINLIVE DEV MODE] Password Reset OTP for ${email}: ${otp}`);
    return;
  }

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || 'noreply@winlive.com',
    to: email,
    subject: `Your WinLive Reset Code: ${otp}`,
    html: htmlContent,
  });
};

/**
 * Send Password Reset Email
 */
export const sendPasswordResetEmail = async (
  email: string,
  resetLink: string
): Promise<void> => {
  const htmlContent = `
    <h2>Reset Your Password</h2>
    <p>You requested a password reset. Click the link below to proceed.</p>
    <p>
      <a href="${resetLink}" style="background-color: #FF2A85; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">
        Reset Password
      </a>
    </p>
    <p>Or copy this link: ${resetLink}</p>
    <p>This link will expire in 24 hours.</p>
    <p>If you didn't request this, please ignore this email.</p>
  `;

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || 'noreply@winlive.com',
    to: email,
    subject: 'Reset Your WinLive Password',
    html: htmlContent,
  });
};

/**
 * Send Welcome Email
 */
export const sendWelcomeEmail = async (
  email: string,
  username: string
): Promise<void> => {
  const htmlContent = `
    <h2>Welcome to WinLive, ${username}! 🎉</h2>
    <p>Your account has been created successfully.</p>
    <p>Start exploring:</p>
    <ul>
      <li>Join live chat rooms</li>
      <li>Send and receive gifts</li>
      <li>Climb the ranking</li>
      <li>Unlock achievements</li>
    </ul>
    <p>Have fun!</p>
    <p>- The WinLive Team</p>
  `;

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || 'noreply@winlive.com',
    to: email,
    subject: 'Welcome to WinLive!',
    html: htmlContent,
  });
};

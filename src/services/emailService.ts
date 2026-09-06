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
    email,
    token,
    type,
  });

  return token;
};

/**
 * Verify email token
 */
export const verifyEmailToken = async (
  email: string,
  token: string,
  type: 'verification' | 'password_reset'
): Promise<boolean> => {
  const result = await EmailToken.findOne({
    email,
    token,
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

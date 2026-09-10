import { Request, Response } from 'express';
import { User } from '../models/User';
import { Admin } from '../models/Admin';
import { generateTokens } from '../utils/jwt';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';
import { IJWTPayload } from '../types';
import {
  generateEmailToken,
  generatePasswordResetOtp,
  verifyEmailToken,
  sendPasswordResetEmail,
  sendPasswordResetOtpEmail,
} from '../services/emailService';

/**
 * USER REGISTRATION
 */
export const userRegister = asyncHandler(async (req: Request, res: Response) => {
  let { username, fullName, email, password, phone, gender, country, dateOfBirth } = req.body;

  // Clean email
  email = email?.trim().toLowerCase();

  // Validate Date of Birth & Age Restriction (must be 18+)
  let parsedDob: Date | undefined;
  let calculatedAge: number | undefined;

  if (dateOfBirth) {
    parsedDob = new Date(dateOfBirth);
    if (isNaN(parsedDob.getTime())) {
      return responses.badRequest(res, 'Please provide a valid date of birth');
    }

    const today = new Date();
    calculatedAge = today.getFullYear() - parsedDob.getFullYear();
    const monthDiff = today.getMonth() - parsedDob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsedDob.getDate())) {
      calculatedAge--;
    }

    if (calculatedAge < 18) {
      return responses.badRequest(
        res,
        'You must be at least 18 years old to register on WinLive.'
      );
    }
  }

  // If username is not provided, generate from fullName or email
  if (!username || username.trim().length === 0) {
    const rawBase = (fullName || email?.split('@')[0] || 'user')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 18);
    const base = rawBase.length >= 3 ? rawBase : 'user';
    username = `${base}_${Math.floor(1000 + Math.random() * 9000)}`;
  } else {
    username = username.trim();
  }

  // Check if user already exists
  const existingUser = await User.findOne({ $or: [{ email }, { username }] });
  if (existingUser) {
    if (existingUser.email === email) {
      return responses.conflict(res, 'Email already registered');
    }
    return responses.conflict(res, 'Username already taken');
  }

  // Find highest numeric userId starting from 110000
  const lastUser = await User.findOne({ userId: { $exists: true, $ne: null } })
    .sort({ userId: -1 })
    .select('userId');
  let nextUserId = 110000;
  if (lastUser && lastUser.userId && lastUser.userId >= 110000) {
    nextUserId = lastUser.userId + 1;
  }

  // Create new user
  const user = new User({
    userId: nextUserId,
    username,
    fullName: fullName?.trim(),
    email,
    password,
    phone: phone?.trim(),
    gender: gender || 'Male',
    country: country || 'Bangladesh',
    dateOfBirth: parsedDob,
    age: calculatedAge,
    joinedDate: new Date(),
    level: 1,
    coins: 0,
    beans: 0,
    followers: 0,
    following: 0,
    visited: 0,
    visitors: 0,
    vipStatus: 'none',
    status: 'active',
    isEmailVerified: false,
    isPhoneVerified: false,
  });

  await user.save();

  // Generate tokens
  const jwtPayload: IJWTPayload = {
    id: user._id!.toString(),
    email: user.email,
    role: 'user',
  };

  const tokens = generateTokens(jwtPayload);

  // Return response
  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.created(res, 'User registered successfully', {
    user: userObj,
    tokens,
  });
});

/**
 * USER LOGIN (supports Email, numeric User ID, or Username)
 */
export const userLogin = asyncHandler(async (req: Request, res: Response) => {
  const { email, identifier, password } = req.body;
  const loginKey = (identifier || email || '').toString().trim();

  if (!loginKey) {
    return responses.badRequest(res, 'Email or User ID is required');
  }

  // Match by Email, Username, or numeric User ID
  const isNumeric = /^\d+$/.test(loginKey);
  const searchCriteria: any[] = [
    { email: loginKey.toLowerCase() },
    { username: loginKey },
  ];

  if (isNumeric) {
    searchCriteria.push({ userId: Number(loginKey) });
  }

  const user = await User.findOne({ $or: searchCriteria }).select('+password');
  if (!user) {
    return responses.unauthorized(res, 'Invalid email/ID or password');
  }

  // Check status
  if (user.status === 'banned') {
    return responses.forbidden(res, 'Your account is banned');
  }

  if (user.status === 'inactive') {
    return responses.forbidden(res, 'Your account is inactive');
  }

  // Compare password
  const isPasswordCorrect = await user.comparePassword(password);
  if (!isPasswordCorrect) {
    return responses.unauthorized(res, 'Invalid email/ID or password');
  }

  // Ensure userId exists if it was created before
  if (!user.userId) {
    const lastUser = await User.findOne({ userId: { $exists: true, $ne: null } })
      .sort({ userId: -1 })
      .select('userId');
    let nextUserId = 110000;
    if (lastUser && lastUser.userId && lastUser.userId >= 110000) {
      nextUserId = lastUser.userId + 1;
    }
    user.userId = nextUserId;
  }

  // Update last active
  user.lastActive = new Date();
  await user.save();

  // Generate tokens
  const jwtPayload: IJWTPayload = {
    id: user._id!.toString(),
    email: user.email,
    role: 'user',
  };

  const tokens = generateTokens(jwtPayload);

  // Return response
  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, 'Login successful', {
    user: userObj,
    tokens,
  });
});

/**
 * GOOGLE CHECK (Check if user already exists)
 */
export const googleCheck = asyncHandler(async (req: Request, res: Response) => {
  const { email, googleId } = req.body;

  if (!email) {
    return responses.badRequest(res, 'Google email is required');
  }

  const normalizedEmail = email.toString().toLowerCase().trim();

  // Find user by email or googleId
  let user = await User.findOne({
    $or: [
      { email: normalizedEmail },
      ...(googleId ? [{ googleId }] : []),
    ],
  });

  if (!user) {
    return responses.ok(res, 'New user', {
      exists: false,
    });
  }

  // Check status
  if (user.status === 'banned') {
    return responses.forbidden(res, 'Your account is banned');
  }
  if (user.status === 'inactive') {
    return responses.forbidden(res, 'Your account is inactive');
  }

  // Ensure userId exists
  if (!user.userId) {
    const lastUser = await User.findOne({ userId: { $exists: true, $ne: null } })
      .sort({ userId: -1 })
      .select('userId');
    let nextUserId = 110000;
    if (lastUser && lastUser.userId && lastUser.userId >= 110000) {
      nextUserId = lastUser.userId + 1;
    }
    user.userId = nextUserId;
  }

  // Update last active
  user.lastActive = new Date();
  await user.save();

  // Generate tokens
  const jwtPayload: IJWTPayload = {
    id: user._id!.toString(),
    email: user.email,
    role: 'user',
  };

  const tokens = generateTokens(jwtPayload);

  // Return response
  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, 'User exists and logged in', {
    exists: true,
    user: userObj,
    tokens,
  });
});

/**
 * GOOGLE LOGIN / SIGNUP
 */
export const googleLogin = asyncHandler(async (req: Request, res: Response) => {
  const { email, displayName, fullName, googleId, avatar, gender, country, dateOfBirth, phone } = req.body;

  if (!email) {
    return responses.badRequest(res, 'Google email is required');
  }

  const normalizedEmail = email.toString().toLowerCase().trim();

  // Find user by email or googleId
  let user = await User.findOne({
    $or: [
      { email: normalizedEmail },
      ...(googleId ? [{ googleId }] : []),
    ],
  });

  if (!user) {
    // Generate next sequential userId (starting from 110000)
    const lastUser = await User.findOne({ userId: { $exists: true, $ne: null } })
      .sort({ userId: -1 })
      .select('userId');
    let nextUserId = 110000;
    if (lastUser && lastUser.userId && lastUser.userId >= 110000) {
      nextUserId = lastUser.userId + 1;
    }

    // Generate unique username from displayName or email
    let baseUsername = (fullName || displayName || normalizedEmail.split('@')[0])
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 15);
    if (baseUsername.length < 3) baseUsername = `user_${nextUserId}`;

    let finalUsername = baseUsername;
    const existingUsername = await User.findOne({ username: finalUsername });
    if (existingUsername) {
      finalUsername = `${baseUsername}_${Math.floor(100 + Math.random() * 900)}`;
    }

    // Calculate age if dateOfBirth is provided
    let parsedDob: Date | null = null;
    let userAge: number | null = null;
    if (dateOfBirth) {
      parsedDob = new Date(dateOfBirth);
      const today = new Date();
      let calculatedAge = today.getFullYear() - parsedDob.getFullYear();
      const monthDiff = today.getMonth() - parsedDob.getMonth();
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsedDob.getDate())) {
        calculatedAge--;
      }
      userAge = calculatedAge;
    }

    user = new User({
      userId: nextUserId,
      username: finalUsername,
      fullName: (fullName || displayName || finalUsername).trim(),
      email: normalizedEmail,
      phone: (phone && phone.trim().length > 0) ? phone.trim() : undefined,
      googleId: (googleId && googleId.trim().length > 0) ? googleId.trim() : undefined,
      avatar: (avatar && avatar.trim().length > 0) ? avatar.trim() : null,
      gender: gender || 'Male',
      country: country || 'Bangladesh',
      dateOfBirth: parsedDob,
      age: userAge,
      level: 1,
      coins: 0,
      beans: 0,
      followers: 0,
      following: 0,
      visited: 0,
      visitors: 0,
      vipStatus: 'none',
      status: 'active',
      isEmailVerified: true,
      isPhoneVerified: false,
      joinedDate: new Date(),
      lastActive: new Date(),
    });

    await user.save();
    console.log(`[Google Signup Success] New user saved to MongoDB! UserID: ${user.userId}, Email: ${user.email}, Username: ${user.username}`);
  } else {
    // Check status
    if (user.status === 'banned') {
      return responses.forbidden(res, 'Your account is banned');
    }
    if (user.status === 'inactive') {
      return responses.forbidden(res, 'Your account is inactive');
    }

    // Link googleId or avatar if not present
    if (googleId && !user.googleId) user.googleId = googleId;
    if (avatar && !user.avatar) user.avatar = avatar;
    if (fullName && !user.fullName) user.fullName = fullName;
    if (gender && (!user.gender || user.gender === '')) user.gender = gender;
    if (country && !user.country) user.country = country;
    if (dateOfBirth && !user.dateOfBirth) {
      user.dateOfBirth = new Date(dateOfBirth);
    }

    // Ensure userId exists
    if (!user.userId) {
      const lastUser = await User.findOne({ userId: { $exists: true, $ne: null } })
        .sort({ userId: -1 })
        .select('userId');
      let nextUserId = 110000;
      if (lastUser && lastUser.userId && lastUser.userId >= 110000) {
        nextUserId = lastUser.userId + 1;
      }
      user.userId = nextUserId;
    }

    user.lastActive = new Date();
    await user.save();
  }

  // Generate tokens
  const jwtPayload: IJWTPayload = {
    id: user._id!.toString(),
    email: user.email,
    role: 'user',
  };

  const tokens = generateTokens(jwtPayload);

  // Return response
  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, 'Google login successful', {
    user: userObj,
    tokens,
  });
});

/**
 * ADMIN REGISTRATION (Super Admin only - needs setup route)
 */
export const adminRegister = asyncHandler(async (req: Request, res: Response) => {
  const { name, email, password, role = 'admin' } = req.body;

  // Check if admin already exists
  const existingAdmin = await Admin.findOne({ email });
  if (existingAdmin) {
    return responses.conflict(res, 'Email already registered');
  }

  // Create new admin
  const admin = new Admin({
    name,
    email,
    password,
    role,
    permissions: [],
    status: 'active',
  });

  await admin.save();

  // Generate tokens
  const jwtPayload: IJWTPayload = {
    id: admin._id!.toString(),
    email: admin.email,
    role: 'admin',
  };

  const tokens = generateTokens(jwtPayload);

  // Return response
  const adminObj = admin.toObject();
  delete (adminObj as any).password;

  return responses.created(res, 'Admin registered successfully', {
    admin: adminObj,
    tokens,
  });
});

/**
 * ADMIN LOGIN
 */
export const adminLogin = asyncHandler(async (req: Request, res: Response) => {
  const { email, password } = req.body;

  // Find admin
  const admin = await Admin.findOne({ email }).select('+password');
  if (!admin) {
    return responses.unauthorized(res, 'Invalid email or password');
  }

  // Check status
  if (admin.status === 'inactive') {
    return responses.forbidden(res, 'Your account is inactive');
  }

  // Compare password
  const isPasswordCorrect = await admin.comparePassword(password);
  if (!isPasswordCorrect) {
    return responses.unauthorized(res, 'Invalid email or password');
  }

  // Update last login
  admin.lastLogin = new Date();
  await admin.save();

  // Generate tokens
  const jwtPayload: IJWTPayload = {
    id: admin._id!.toString(),
    email: admin.email,
    role: 'admin',
  };

  const tokens = generateTokens(jwtPayload);

  // Return response
  const adminObj = admin.toObject();
  delete (adminObj as any).password;

  return responses.ok(res, 'Login successful', {
    admin: adminObj,
    tokens,
  });
});

/**
 * LOGOUT (invalidate tokens on client side)
 */
export const logout = asyncHandler(async (_req: any, res: Response) => {
  return responses.ok(res, 'Logout successful');
});

/**
 * GET CURRENT USER
 */
export const getCurrentUser = asyncHandler(async (req: any, res: Response) => {
  const user = await User.findById(req.user?.id);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // Ensure userId exists
  if (!user.userId) {
    const lastUser = await User.findOne({ userId: { $exists: true, $ne: null } })
      .sort({ userId: -1 })
      .select('userId');
    let nextUserId = 110000;
    if (lastUser && lastUser.userId && lastUser.userId >= 110000) {
      nextUserId = lastUser.userId + 1;
    }
    user.userId = nextUserId;
    await user.save();
  }

  return responses.ok(res, 'User fetched successfully', user);
});

/**
 * GET CURRENT ADMIN
 */
export const getCurrentAdmin = asyncHandler(async (req: any, res: Response) => {
  const admin = await Admin.findById(req.user?.id);
  if (!admin) {
    return responses.notFound(res, 'Admin not found');
  }

  return responses.ok(res, 'Admin fetched successfully', admin);
});

/**
 * REQUEST PASSWORD RESET (User)
 */
export const requestUserPasswordReset = asyncHandler(async (req: Request, res: Response) => {
  const { email, identifier } = req.body;
  const input = (identifier || email || '').toString().trim().toLowerCase();

  if (!input) {
    return responses.badRequest(res, 'Email, Username, or User ID is required');
  }

  // Find user by email or username or userId
  const user = await User.findOne({
    $or: [
      { email: input },
      { username: input },
      ...(isNaN(Number(input)) ? [] : [{ userId: Number(input) }]),
    ],
  });

  if (!user) {
    return responses.notFound(res, 'No account found with this email or User ID');
  }

  if (!user.email) {
    return responses.badRequest(res, 'No email address linked to this account');
  }

  try {
    // Generate 6-digit OTP
    const otp = await generatePasswordResetOtp(user.email);

    // Send email with OTP
    await sendPasswordResetOtpEmail(user.email, otp, user.fullName || user.username);

    return responses.ok(res, `Verification code sent to ${user.email}`, {
      email: user.email,
      username: user.username,
      userId: user.userId,
      ...(process.env.NODE_ENV !== 'production' ? { debugOtp: otp } : {}),
    });
  } catch (error) {
    console.error('Error sending password reset email:', error);
    return responses.serverError(res, 'Failed to send reset code. Please try again.');
  }
});

/**
 * RESET PASSWORD (User)
 */
export const resetUserPassword = asyncHandler(async (req: Request, res: Response) => {
  const { email, identifier, token, otp, newPassword } = req.body;
  const resetCode = (token || otp || '').toString().trim();
  const targetEmail = (email || identifier || '').toString().trim().toLowerCase();

  if (!targetEmail) {
    return responses.badRequest(res, 'Email or User ID is required');
  }

  if (!resetCode) {
    return responses.badRequest(res, '6-digit verification code is required');
  }

  if (!newPassword || newPassword.length < 6) {
    return responses.badRequest(res, 'New password must be at least 6 characters');
  }

  // Find user
  const user = await User.findOne({
    $or: [
      { email: targetEmail },
      { username: targetEmail },
      ...(isNaN(Number(targetEmail)) ? [] : [{ userId: Number(targetEmail) }]),
    ],
  }).select('+password');

  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // Verify OTP or token
  const isValidToken = await verifyEmailToken(user.email, resetCode, 'password_reset');
  if (!isValidToken) {
    return responses.unauthorized(res, 'Invalid or expired verification code');
  }

  // Update password
  user.password = newPassword;
  user.lastActive = new Date();
  await user.save();

  // Generate tokens so user can log in immediately
  const jwtPayload: IJWTPayload = {
    id: user._id!.toString(),
    email: user.email,
    role: 'user',
  };
  const tokens = generateTokens(jwtPayload);

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, 'Password reset successful!', {
    user: userObj,
    tokens,
  });
});

/**
 * VERIFY EMAIL (User)
 */
export const verifyUserEmail = asyncHandler(async (req: Request, res: Response) => {
  const { email, token } = req.body;

  // Verify token
  const isValidToken = await verifyEmailToken(email, token, 'verification');
  if (!isValidToken) {
    return responses.unauthorized(res, 'Invalid or expired verification token');
  }

  // Find user and mark as verified
  const user = await User.findOne({ email });
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  user.isEmailVerified = true;
  await user.save();

  return responses.ok(res, 'Email verified successfully');
});

/**
 * REQUEST PASSWORD RESET (Admin)
 */
export const requestAdminPasswordReset = asyncHandler(async (req: Request, res: Response) => {
  const { email } = req.body;

  // Find admin
  const admin = await Admin.findOne({ email });
  if (!admin) {
    // Don't reveal if email exists
    return responses.ok(res, 'If email exists, reset link has been sent');
  }

  try {
    // Generate reset token
    const token = await generateEmailToken(email, 'password_reset');

    // Create reset link
    const resetLink = `${process.env.ADMIN_DASHBOARD_URL}/admin/reset-password?token=${token}&email=${email}`;

    // Send email
    await sendPasswordResetEmail(email, resetLink);

    return responses.ok(res, 'Password reset link sent to your email');
  } catch (error) {
    console.error('Error sending password reset email:', error);
    return responses.serverError(res, 'Failed to send reset email');
  }
});

/**
 * RESET PASSWORD (Admin)
 */
export const resetAdminPassword = asyncHandler(async (req: Request, res: Response) => {
  const { email, token, newPassword } = req.body;

  // Verify token
  const isValidToken = await verifyEmailToken(email, token, 'password_reset');
  if (!isValidToken) {
    return responses.unauthorized(res, 'Invalid or expired reset token');
  }

  // Find admin
  const admin = await Admin.findOne({ email });
  if (!admin) {
    return responses.notFound(res, 'Admin not found');
  }

  // Update password
  admin.password = newPassword;
  await admin.save();

  return responses.ok(res, 'Password updated successfully');
});

/**
 * UPDATE USER PROFILE
 */
export const updateUserProfile = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const { fullName, avatar, gender, country, bio } = req.body;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  if (fullName !== undefined) user.fullName = fullName;
  if (avatar !== undefined) user.avatar = avatar;
  if (gender !== undefined) user.gender = gender;
  if (country !== undefined) user.country = country;
  if (bio !== undefined) (user as any).bio = bio;

  user.lastActive = new Date();
  await user.save();

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, 'Profile updated successfully', { user: userObj });
});

/**
 * VERIFY HOST
 */
export const verifyHost = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const { realName } = req.body;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  user.isVerifiedHost = true;
  user.verificationStatus = 'verified';
  user.verifiedRealName = realName || user.fullName || user.username;
  user.verifiedDate = new Date();

  await user.save();

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, 'Host verified successfully', { user: userObj });
});

/**
 * GET REFERRAL STATS
 */
export const getReferralStats = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // Ensure referral code exists
  if (!user.referralCode) {
    user.referralCode = `WIN${user.userId || 110000}`;
    await user.save();
  }

  const invitees = await User.find({ referredBy: user.referralCode })
    .select('userId username fullName avatar joinedDate level')
    .sort({ joinedDate: -1 })
    .limit(20);

  return responses.ok(res, 'Referral stats retrieved successfully', {
    referralCode: user.referralCode,
    totalInvitees: user.invitedCount || invitees.length || 0,
    activeGamers: user.activeGamersCount || 0,
    totalBonus: user.referralEarnings || 0,
    unclaimedReward: user.unclaimedReferralBonus || 0,
    coins: user.coins || 0,
    beans: user.beans || 0,
    referredBy: user.referredBy || null,
    inviteesList: invitees,
  });
});

/**
 * CLAIM REFERRAL REWARD
 */
export const claimReferralReward = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const unclaimed = user.unclaimedReferralBonus || 0;
  if (unclaimed <= 0) {
    return responses.badRequest(res, 'No unclaimed referral reward available to collect');
  }

  user.coins = (user.coins || 0) + unclaimed;
  user.referralEarnings = (user.referralEarnings || 0) + unclaimed;
  user.unclaimedReferralBonus = 0;

  await user.save();

  return responses.ok(res, `Successfully claimed ${unclaimed} Coins! 🎁✨`, {
    claimedAmount: unclaimed,
    coins: user.coins,
    totalBonus: user.referralEarnings,
    unclaimedReward: 0,
  });
});

/**
 * BIND REFERRAL CODE
 */
export const bindReferralCode = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const { code } = req.body;

  if (!code || typeof code !== 'string' || code.trim().length === 0) {
    return responses.badRequest(res, 'Please provide a valid referral code');
  }

  const cleanCode = code.trim().toUpperCase();

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  if (user.referredBy) {
    return responses.badRequest(res, 'You have already bound an invitation code');
  }

  if (user.referralCode === cleanCode || cleanCode === `WIN${user.userId}`) {
    return responses.badRequest(res, 'You cannot bind your own invitation code');
  }

  // Find inviter by referralCode or numeric userId
  let inviter = await User.findOne({ referralCode: cleanCode });
  if (!inviter) {
    const numericId = Number(cleanCode.replace(/\D/g, ''));
    if (numericId && !isNaN(numericId)) {
      inviter = await User.findOne({ userId: numericId });
    }
  }

  if (!inviter) {
    return responses.notFound(res, 'Invalid invitation code. User not found.');
  }

  // Bind code
  user.referredBy = inviter.referralCode || `WIN${inviter.userId}`;
  // Welcome gift for user
  const welcomeGiftCoins = 300;
  user.coins = (user.coins || 0) + welcomeGiftCoins;
  await user.save();

  // Credit inviter with invite bonus
  const inviterBonusCoins = 600;
  inviter.invitedCount = (inviter.invitedCount || 0) + 1;
  inviter.unclaimedReferralBonus = (inviter.unclaimedReferralBonus || 0) + inviterBonusCoins;
  await inviter.save();

  return responses.ok(res, `Invitation code bound! You received ${welcomeGiftCoins} Coins as welcome gift! 🎁`, {
    referredBy: user.referredBy,
    coins: user.coins,
    rewardGiven: welcomeGiftCoins,
  });
});

/**
 * GET HOST APPLICATION STATUS
 */
export const getHostApplicationStatus = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  return responses.ok(res, 'Host application status retrieved', {
    isVerifiedHost: user.isVerifiedHost || false,
    hostApplicationStatus: user.hostApplicationStatus || 'none',
    hostApplicationData: user.hostApplicationData || null,
    verifiedRealName: user.verifiedRealName || user.fullName || user.username,
  });
});

/**
 * DEFAULT OFFICIAL AGENCIES LIST
 */
const OFFICIAL_AGENCIES = [
  {
    code: 'AG1001',
    name: 'Star Media BD',
    logo: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    leader: 'Tanvir Hossain',
    membersCount: 1420,
    commissionRate: '75%',
    tag: 'Top Agency ⭐',
    description: 'Premier talent agency with guaranteed bonuses & monthly gifts.',
  },
  {
    code: 'AG1002',
    name: 'Royal Talent Agency',
    logo: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
    leader: 'Arman Malik',
    membersCount: 980,
    commissionRate: '72%',
    tag: 'VIP Partner 👑',
    description: 'Global PK training and weekly bKash/Nagad instant salary.',
  },
  {
    code: 'AG1003',
    name: 'WinLive Official Guild',
    logo: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150&auto=format&fit=crop&q=80',
    leader: 'Admin Official',
    membersCount: 3500,
    commissionRate: '75%',
    tag: 'Direct Official 🛡️',
    description: 'Official WinLive headquarters managed host development team.',
  },
  {
    code: 'AG1004',
    name: 'Diamond Streamers Studio',
    logo: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=150&auto=format&fit=crop&q=80',
    leader: 'Sajid Khan',
    membersCount: 640,
    commissionRate: '70%',
    tag: 'Fast Growing 🚀',
    description: 'Gaming and singing talent academy with dedicated management.',
  },
  {
    code: 'AG1005',
    name: 'Galaxy Voice & PK Agency',
    logo: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=150&auto=format&fit=crop&q=80',
    leader: 'Nusrat Jahan',
    membersCount: 820,
    commissionRate: '72%',
    tag: 'PK Champions 🏆',
    description: 'Specialized in global PK battles and highest room rebate rewards.',
  },
  {
    code: 'AG1006',
    name: 'Dreamers Entertainment',
    logo: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
    leader: 'Farhan Ahmed',
    membersCount: 510,
    commissionRate: '70%',
    tag: 'Rising Stars 🌟',
    description: 'Friendly support for new beginners and student broadcasters.',
  },
];

/**
 * GET AGENCY LIST & SEARCH
 */
export const getAgencyList = asyncHandler(async (req: Request, res: Response) => {
  const query = (req.query.q || '').toString().trim().toLowerCase();

  let agencies = OFFICIAL_AGENCIES;
  if (query) {
    agencies = OFFICIAL_AGENCIES.filter(
      (a) =>
        a.name.toLowerCase().includes(query) ||
        a.code.toLowerCase().includes(query) ||
        a.leader.toLowerCase().includes(query)
    );
  }

  return responses.ok(res, 'Agencies retrieved successfully', agencies);
});

/**
 * JOIN AGENCY REQUEST
 */
export const joinAgencyRequest = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const { agencyCode } = req.body;

  if (!agencyCode || typeof agencyCode !== 'string' || agencyCode.trim().length === 0) {
    return responses.badRequest(res, 'Please provide a valid Agency ID or Code');
  }

  const cleanCode = agencyCode.trim().toUpperCase();

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // RULE 1: User MUST be verified first!
  const isUserVerified = user.isVerifiedHost || user.verificationStatus === 'verified';
  if (!isUserVerified) {
    return responses.badRequest(
      res,
      'Host হওয়ার ১ম শর্ত: আপনাকে আগে Identity Verification (ভেরিফিকেশন) সম্পন্ন করতে হবে।'
    );
  }

  // Find agency details or default match
  const matchedAgency = OFFICIAL_AGENCIES.find((a) => a.code.toUpperCase() === cleanCode) || {
    code: cleanCode,
    name: `Agency ${cleanCode}`,
    logo: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    leader: 'Agency Manager',
    membersCount: 100,
    commissionRate: '70%',
    tag: 'Partner 🌟',
    description: 'Official Partner Agency',
  };

  // RULE 2 & 3: Save agency binding and approve host status
  user.agencyCode = matchedAgency.code;
  user.agencyName = matchedAgency.name;
  user.agencyLogo = matchedAgency.logo;
  user.agencyJoinStatus = 'approved';
  user.agencyJoinDate = user.agencyJoinDate || new Date();
  user.isVerifiedHost = true;
  user.hostApplicationStatus = 'approved';

  await user.save();

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, `🎉 Congratulations! Agency ${matchedAgency.name} has approved your application. You are now an Official Host!`, {
    user: userObj,
    agency: matchedAgency,
  });
});

/**
 * GET HOST CENTER DATA
 */
export const getHostCenterData = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const isVerified = user.isVerifiedHost || user.verificationStatus === 'verified';
  const hasAgency = user.agencyJoinStatus === 'approved' && Boolean(user.agencyCode);

  let daysJoined = 0;
  if (user.agencyJoinDate) {
    const diffTime = Math.abs(new Date().getTime() - new Date(user.agencyJoinDate).getTime());
    daysJoined = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  }

  // Return full dynamic metrics matching Host Center screenshot
  const hostCenterData = {
    isVerified,
    agencyJoinStatus: user.agencyJoinStatus || 'none',
    user: {
      userId: user.userId || 5287372,
      username: user.username,
      fullName: user.fullName || user.username,
      avatar: user.avatar,
    },
    agency: hasAgency
      ? {
          code: user.agencyCode,
          name: user.agencyName || 'My Agency',
          logo: user.agencyLogo || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
          daysJoined: daysJoined,
        }
      : null,
    metrics: {
      giftIncome7Days: 0,
      salaryPerHour: '2,500/h',
      subsidyBonus: 0,
      invitedCount: user.invitedCount || 0,
      roomPartnerCount: 0,
      effectiveGamers: user.activeGamersCount || 0,
      beansTarget: 50000,
      beansAchieved: 0,
      neededBeansText: '50,000 more Gold Beans needed for 800/h.',
      dailyTaskReward: 0,
      idolTaskReward: 0,
      violationCount: 0,
    },
    workDetails: [
      {
        date: '2026-09-10',
        micDurationMins: 0,
        giftIncome: 0,
      },
      {
        date: '2026-09-09',
        micDurationMins: 0,
        giftIncome: 0,
      },
      {
        date: '2026-09-08',
        micDurationMins: 0,
        giftIncome: 0,
      },
    ],
  };

  return responses.ok(res, 'Host center data retrieved successfully', hostCenterData);
});




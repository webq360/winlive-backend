import { Request, Response } from 'express';
import { User } from '../models/User';
import { Admin } from '../models/Admin';
import { generateTokens } from '../utils/jwt';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';
import { IJWTPayload } from '../types';
import {
  generateEmailToken,
  verifyEmailToken,
  sendPasswordResetEmail,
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
      phone: phone?.trim() || undefined,
      googleId: googleId || undefined,
      avatar: avatar || null,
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
  const { email } = req.body;

  // Find user
  const user = await User.findOne({ email });
  if (!user) {
    // Don't reveal if email exists
    return responses.ok(res, 'If email exists, reset link has been sent');
  }

  try {
    // Generate reset token
    const token = await generateEmailToken(email, 'password_reset');

    // Create reset link
    const resetLink = `${process.env.ADMIN_DASHBOARD_URL}/reset-password?token=${token}&email=${email}`;

    // Send email
    await sendPasswordResetEmail(email, resetLink);

    return responses.ok(res, 'Password reset link sent to your email');
  } catch (error) {
    console.error('Error sending password reset email:', error);
    return responses.serverError(res, 'Failed to send reset email');
  }
});

/**
 * RESET PASSWORD (User)
 */
export const resetUserPassword = asyncHandler(async (req: Request, res: Response) => {
  const { email, token, newPassword } = req.body;

  // Verify token
  const isValidToken = await verifyEmailToken(email, token, 'password_reset');
  if (!isValidToken) {
    return responses.unauthorized(res, 'Invalid or expired reset token');
  }

  // Find user
  const user = await User.findOne({ email });
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // Update password
  user.password = newPassword;
  await user.save();

  return responses.ok(res, 'Password updated successfully');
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

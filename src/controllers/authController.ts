import { Request, Response } from 'express';
import axios from 'axios';
import mongoose from 'mongoose';
import { User } from '../models/User';
import { Admin } from '../models/Admin';
import { Staff } from '../models/Staff';
import { Agency } from '../models/Agency';
import { Room } from '../models/Room';
import { GameHistory } from '../models/GameHistory';
import { SalaryTier } from '../models/SalaryTier';
import { WalletTransaction } from '../models/WalletTransaction';
import { Report } from '../models/Report';
import { Message } from '../models/Message';
import { CoinSellerApplication } from '../models/CoinSellerApplication';
import { CoinSeller } from '../models/CoinSeller';
import { generateTokens } from '../utils/jwt';
import { responses } from '../utils/response';
import { calculateLevelFromExp } from '../utils/levelHelper';
import {
  ensureHostPolicyTiersSeeded,
  normalizeHostTier,
  computeHostRegistrationDays,
  resolveHostSalaryTier,
} from '../utils/hostSalaryHelper';
import { asyncHandler } from '../middleware/errorHandler';
import { IJWTPayload } from '../types';
import {
  generateEmailToken,
  generatePasswordResetOtp,
  generateVerificationOtp,
  sendEmailBindingOtpEmail,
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
    loginCount: 1,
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
    return responses.forbidden(res, 'Your account has been permanently banned');
  }

  if (user.status === 'suspended') {
    if (user.suspendedUntil && new Date() >= new Date(user.suspendedUntil)) {
      // Suspension period expired -> automatically restore to active
      user.status = 'active';
      user.suspendedUntil = null;
      user.suspensionReason = null;
      await user.save();
    } else {
      const untilStr = user.suspendedUntil ? ` until ${new Date(user.suspendedUntil).toLocaleString()}` : '';
      const reasonStr = user.suspensionReason ? ` (Reason: ${user.suspensionReason})` : '';
      return responses.forbidden(res, `Your account is temporarily suspended${untilStr}.${reasonStr}`);
    }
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
  user.loginCount = (user.loginCount || 0) + 1;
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
 * Verify a Google OAuth idToken or accessToken directly with Google before issuing JWTs.
 */
async function verifyGoogleOAuthIdentity(params: {
  idToken?: string;
  accessToken?: string;
  expectedEmail: string;
  expectedGoogleId?: string;
}): Promise<{ verifiedEmail: string; googleSub: string } | null> {
  const { idToken, accessToken, expectedEmail, expectedGoogleId } = params;
  const cleanExpectedEmail = expectedEmail.toLowerCase().trim();

  if (idToken && typeof idToken === 'string' && idToken.trim().length > 20) {
    try {
      const resp = await axios.get('https://oauth2.googleapis.com/tokeninfo', {
        params: { id_token: idToken.trim() },
        timeout: 6000,
      });
      const data = resp.data || {};
      const tokenEmail = String(data.email || '').toLowerCase().trim();
      const emailVerified = data.email_verified === true || data.email_verified === 'true';
      const tokenSub = String(data.sub || '').trim();
      const allowedAuds = (process.env.GOOGLE_CLIENT_IDS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const audOk = allowedAuds.length === 0 || allowedAuds.includes(String(data.aud || '').trim());

      if (
        emailVerified &&
        audOk &&
        tokenEmail === cleanExpectedEmail &&
        (!expectedGoogleId || !tokenSub || tokenSub === String(expectedGoogleId).trim())
      ) {
        return { verifiedEmail: tokenEmail, googleSub: tokenSub };
      }
      return null;
    } catch {
      return null;
    }
  }

  if (accessToken && typeof accessToken === 'string' && accessToken.trim().length > 20) {
    try {
      const resp = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken.trim()}` },
        timeout: 6000,
      });
      const data = resp.data || {};
      const tokenEmail = String(data.email || '').toLowerCase().trim();
      const emailVerified = data.email_verified === true || data.email_verified === 'true';
      const tokenSub = String(data.sub || '').trim();

      if (
        emailVerified &&
        tokenEmail === cleanExpectedEmail &&
        (!expectedGoogleId || !tokenSub || tokenSub === String(expectedGoogleId).trim())
      ) {
        return { verifiedEmail: tokenEmail, googleSub: tokenSub };
      }
      return null;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * GOOGLE CHECK (Check if user already exists)
 */
export const googleCheck = asyncHandler(async (req: Request, res: Response) => {
  const { email, googleId, idToken, accessToken } = req.body;

  if (!email) {
    return responses.badRequest(res, 'Google email is required');
  }

  const normalizedEmail = email.toString().toLowerCase().trim();
  const verifiedGoogle = await verifyGoogleOAuthIdentity({
    idToken,
    accessToken,
    expectedEmail: normalizedEmail,
    expectedGoogleId: googleId,
  });

  if (!verifiedGoogle) {
    return responses.unauthorized(res, 'Invalid or unverified Google authentication token');
  }

  // Find user by verified email or verified Google sub
  let user = await User.findOne({
    $or: [
      { email: verifiedGoogle.verifiedEmail },
      ...(verifiedGoogle.googleSub ? [{ googleId: verifiedGoogle.googleSub }] : []),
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
  const { email, displayName, fullName, googleId, idToken, accessToken, avatar, gender, country, dateOfBirth, phone } = req.body;

  if (!email) {
    return responses.badRequest(res, 'Google email is required');
  }

  const normalizedEmail = email.toString().toLowerCase().trim();
  const verifiedGoogle = await verifyGoogleOAuthIdentity({
    idToken,
    accessToken,
    expectedEmail: normalizedEmail,
    expectedGoogleId: googleId,
  });

  if (!verifiedGoogle) {
    return responses.unauthorized(res, 'Invalid or unverified Google authentication token');
  }

  // Find user by verified email or verified Google sub
  let user = await User.findOne({
    $or: [
      { email: verifiedGoogle.verifiedEmail },
      ...(verifiedGoogle.googleSub ? [{ googleId: verifiedGoogle.googleSub }] : []),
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
      loginCount: 1,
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
    user.loginCount = (user.loginCount || 0) + 1;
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
export const adminRegister = asyncHandler(async (req: any, res: Response) => {
  const { name, email, password, role = 'admin' } = req.body;

  const requesterRole = req.user?.role;
  if (requesterRole !== 'superadmin') {
    return responses.forbidden(res, 'Only a superadmin can register new admin accounts');
  }

  const normalizedEmail = String(email || '').toLowerCase().trim();
  const existingAdmin = await Admin.findOne({ email: normalizedEmail });
  if (existingAdmin) {
    return responses.conflict(res, 'Email already registered');
  }

  const allowedRoles = ['admin', 'moderator', 'staff'];
  const assignedRole = allowedRoles.includes(role) ? role : 'admin';

  // Create new admin
  const admin = new Admin({
    name,
    email: normalizedEmail,
    password,
    role: assignedRole,
    permissions: [],
    status: 'active',
  });

  await admin.save();

  // Generate tokens
  const jwtPayload: IJWTPayload = {
    id: admin._id!.toString(),
    email: admin.email,
    role: assignedRole as any,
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
  const cleanEmail = (email || '').toString().toLowerCase().trim();

  // 1. Check Admin collection in Database
  const admin = await Admin.findOne({ email: cleanEmail }).select('+password');

  // If found in Admin collection
  if (admin) {
    if (admin.status === 'inactive' || admin.status === 'suspended') {
      return responses.forbidden(res, `Your account is ${admin.status}`);
    }

    const isPasswordCorrect = await admin.comparePassword(password);
    if (!isPasswordCorrect) {
      return responses.unauthorized(res, 'Invalid email or password');
    }

    // Update last login, IP and session history
    admin.lastLogin = new Date();
    admin.lastLoginIp = req.ip || (req.headers['x-forwarded-for'] as string) || '127.0.0.1';

    if (!admin.loginHistory) admin.loginHistory = [];
    admin.loginHistory.unshift({
      ip: admin.lastLoginIp,
      device: (req.headers['user-agent'] as string)?.slice(0, 50) || 'Web Browser',
      location: 'Dhaka, Bangladesh',
      timestamp: new Date(),
      status: 'success',
    });
    if (admin.loginHistory.length > 30) admin.loginHistory = admin.loginHistory.slice(0, 30);

    if (!admin.activityLogs) admin.activityLogs = [];
    admin.activityLogs.unshift({
      action: 'Admin Login',
      details: 'Logged into administrative console',
      timestamp: new Date(),
      ip: admin.lastLoginIp,
    });
    if (admin.activityLogs.length > 50) admin.activityLogs = admin.activityLogs.slice(0, 50);

    await admin.save();

    const jwtPayload: IJWTPayload = {
      id: admin._id!.toString(),
      email: admin.email,
      role: 'admin',
    };

    const tokens = generateTokens(jwtPayload);
    const adminObj = admin.toObject();
    delete (adminObj as any).password;

    return responses.ok(res, 'Login successful', {
      admin: adminObj,
      tokens,
    });
  }

  // 2. Fallback check Staff collection
  const staff = await Staff.findOne({ email: cleanEmail }).select('+password');
  if (staff) {
    if (staff.status === 'inactive') {
      return responses.forbidden(res, 'Your staff account is inactive');
    }

    const isMatch = await staff.comparePassword(password);
    if (!isMatch) {
      return responses.unauthorized(res, 'Invalid email or password');
    }

    staff.lastLogin = new Date();
    await staff.save();

    const jwtPayload: IJWTPayload = {
      id: staff._id!.toString(),
      email: staff.email,
      role: 'admin',
    };

    const tokens = generateTokens(jwtPayload);
    const staffObj = staff.toObject();
    delete (staffObj as any).password;

    return responses.ok(res, 'Login successful', {
      admin: {
        _id: staffObj._id,
        name: staffObj.name,
        email: staffObj.email,
        phone: staffObj.phone,
        avatar: staffObj.avatar,
        role: 'staff',
        roleTitle: staffObj.roleName || 'Staff Member',
        permissions: ['users_manage', 'hosts_manage', 'moderation_manage'],
        status: staffObj.status,
        lastLogin: staffObj.lastLogin,
      },
      tokens,
    });
  }

  return responses.unauthorized(res, 'Invalid email or password');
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
  const user = await User.findById(req.user?.id).select('+password +payPassword');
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

  // Check if approved agency owner
  const approvedAgency = await Agency.findOne({
    $or: [
      { ownerId: user._id },
      ...(user.userId ? [{ ownerUserId: String(user.userId) }] : []),
      ...(user.phone ? [{ ownerPhone: user.phone.trim() }] : []),
      ...(user.email ? [{ ownerEmail: user.email.toLowerCase().trim() }] : []),
    ],
    status: 'approved',
  });

  const userObj: any = user.toObject();
  userObj.hasPassword = Boolean(user.password && user.password.length > 0);
  userObj.hasPayPassword = Boolean(user.payPassword && user.payPassword.length > 0);
  delete userObj.password;
  delete userObj.payPassword;
  userObj.isAgencyOwner = !!approvedAgency;

  if (approvedAgency) {
    userObj.agencyStatus = approvedAgency.status;
    if (!approvedAgency.ownerId || approvedAgency.ownerId.toString() !== user._id.toString()) {
      approvedAgency.ownerId = user._id;
      await approvedAgency.save();
    }
  }

  // Check if approved coin seller (Strictly requires active approved agency ownership)
  if (userObj.isAgencyOwner && approvedAgency) {
    const [directCoinSeller, coinSellerApp] = await Promise.all([
      CoinSeller.findOne({
        $or: [
          { userId: user._id },
          { agencyId: approvedAgency._id },
          ...(approvedAgency.agencyCode ? [{ agencyCode: approvedAgency.agencyCode }] : []),
        ],
        status: 'active',
      }),
      CoinSellerApplication.findOne({
        userId: user._id,
        agencyCode: approvedAgency.agencyCode,
        status: 'approved',
      }),
    ]);
    const isSeller = Boolean(directCoinSeller || coinSellerApp);
    userObj.isCoinSeller = isSeller;
    userObj.coinSellerStatus = isSeller ? 'approved' : 'none';
    if (user.isCoinSeller !== isSeller || user.coinSellerStatus !== userObj.coinSellerStatus) {
      user.isCoinSeller = isSeller;
      user.coinSellerStatus = userObj.coinSellerStatus;
      await user.save();
    }
  } else {
    userObj.isCoinSeller = false;
    userObj.coinSellerStatus = 'none';
  }

  // Dynamic mutual friends calculation
  if (user.followingList && user.followersList && Array.isArray(user.followingList) && Array.isArray(user.followersList)) {
    const followingSet = new Set(user.followingList);
    const followerSet = new Set(user.followersList);
    userObj.friends = Array.from(followerSet).filter((id: string) => followingSet.has(id)).length;
    userObj.followers = followerSet.size;
    userObj.following = followingSet.size;
  }

  // Ensure host verification status is strictly preserved
  userObj.isVerifiedHost = user.verificationStatus === 'verified' || !!user.isVerifiedHost;
  userObj.verificationStatus = user.verificationStatus || (userObj.isVerifiedHost ? 'verified' : 'unverified');

  // Dynamically calculate wealth level & charm level from DB level configs
  try {
    const wealthCalc = await calculateLevelFromExp(user.wealthExp || 0, 'wealth');
    const charmCalc = await calculateLevelFromExp(user.charmExp || 0, 'charm');
    userObj.richLevel = wealthCalc.levelNumber;
    userObj.charmLevel = charmCalc.levelNumber;
    userObj.wealthLevel = wealthCalc.levelNumber;
    userObj.wealthProgress = wealthCalc.progress;
    userObj.charmProgress = charmCalc.progress;

    if (user.richLevel !== wealthCalc.levelNumber || user.charmLevel !== charmCalc.levelNumber) {
      user.richLevel = wealthCalc.levelNumber;
      user.charmLevel = charmCalc.levelNumber;
      await user.save();
    }
  } catch (err) {
    userObj.richLevel = user.richLevel ?? 0;
    userObj.charmLevel = user.charmLevel ?? 0;
  }

  return responses.ok(res, 'User fetched successfully', userObj);
});

/**
 * GET CURRENT ADMIN
 */
export const getCurrentAdmin = asyncHandler(async (req: any, res: Response) => {
  const admin = await Admin.findById(req.user?.id) || await Staff.findById(req.user?.id);
  if (!admin) {
    return responses.notFound(res, 'Admin not found');
  }

  if (admin.status !== 'active') return responses.unauthorized(res, 'Your portal account is unavailable');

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
 * POST /api/auth/user/set-password
 * Set initial login password (e.g., Google-only account) or change existing password
 */
export const setUserPassword = asyncHandler(async (req: any, res: Response) => {
  const { currentPassword, newPassword } = req.body;

  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
    return responses.badRequest(res, 'New password must be between 6 and 128 characters');
  }

  const user = await User.findById(req.user?.id).select('+password');
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const hadPassword = Boolean(user.password && user.password.length > 0);
  if (hadPassword) {
    if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
      return responses.badRequest(res, 'Current password is required');
    }
    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return responses.unauthorized(res, 'Current password is incorrect');
    }
    if (currentPassword === newPassword) {
      return responses.badRequest(res, 'New password must be different from current password');
    }
  }

  user.password = newPassword;
  await user.save();

  return responses.ok(
    res,
    hadPassword ? 'Password updated successfully' : 'Password set successfully',
    { hasPassword: true }
  );
});

/**
 * POST /api/auth/user/set-pay-password
 * Set or update authenticated user's 6-digit Pay Password
 */
export const setUserPayPassword = asyncHandler(async (req: any, res: Response) => {
  const { currentPin, newPin } = req.body;
  const normalizedNew = typeof newPin === 'string' ? newPin.trim() : '';

  if (!/^\d{6}$/.test(normalizedNew)) {
    return responses.badRequest(res, 'Pay password must be a 6-digit number');
  }

  const user = await User.findById(req.user?.id).select('+payPassword');
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const hadPayPassword = Boolean(user.payPassword && user.payPassword.length > 0);
  if (hadPayPassword) {
    const normalizedCurrent = typeof currentPin === 'string' ? currentPin.trim() : '';
    if (!/^\d{6}$/.test(normalizedCurrent)) {
      return responses.badRequest(res, 'Current 6-digit pay password is required');
    }
    const isMatch = await user.comparePayPassword(normalizedCurrent);
    if (!isMatch) {
      return responses.unauthorized(res, 'Current pay password is incorrect');
    }
    if (normalizedCurrent === normalizedNew) {
      return responses.badRequest(res, 'New pay password must be different from current PIN');
    }
  }

  user.payPassword = normalizedNew;
  await user.save();

  return responses.ok(
    res,
    hadPayPassword ? 'Pay password updated successfully' : 'Pay password set successfully',
    { hasPayPassword: true }
  );
});

/**
 * POST /api/auth/user/verify-pay-password
 * Verify 6-digit Pay Password for sensitive wallet actions
 */
export const verifyUserPayPassword = asyncHandler(async (req: any, res: Response) => {
  const pin = typeof req.body.pin === 'string' ? req.body.pin.trim() : '';
  if (!/^\d{6}$/.test(pin)) {
    return responses.badRequest(res, 'Pay password must be a 6-digit number');
  }

  const user = await User.findById(req.user?.id).select('+payPassword');
  if (!user) {
    return responses.notFound(res, 'User not found');
  }
  if (!user.payPassword) {
    return responses.badRequest(res, 'Pay password is not set yet');
  }

  const valid = await user.comparePayPassword(pin);
  if (!valid) {
    return responses.unauthorized(res, 'Incorrect pay password');
  }

  return responses.ok(res, 'Pay password verified', { verified: true });
});

/**
 * POST /api/auth/user/bind-email/request-otp
 * Send 6-digit OTP to bind/verify a user's email
 */
export const requestBindEmailOtp = asyncHandler(async (req: any, res: Response) => {
  const rawEmail = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return responses.badRequest(res, 'Please enter a valid email address');
  }

  const user = await User.findById(req.user?.id);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const existingOther = await User.findOne({
    email: rawEmail,
    _id: { $ne: user._id },
  }).select('_id');
  if (existingOther) {
    return responses.badRequest(res, 'This email is already linked to another account');
  }

  const otp = await generateVerificationOtp(rawEmail);
  const emailSent = await sendEmailBindingOtpEmail(rawEmail, otp, user.fullName || user.username);

  return responses.ok(
    res,
    emailSent
      ? `Verification code sent to ${rawEmail}`
      : `Verification code generated for ${rawEmail}`,
    {
      email: rawEmail,
      emailSent,
      ...(!emailSent && process.env.NODE_ENV !== 'production' ? { debugOtp: otp } : {}),
    }
  );
});

/**
 * POST /api/auth/user/bind-email/confirm
 * Verify OTP and bind email to the authenticated user
 */
export const confirmBindEmail = asyncHandler(async (req: any, res: Response) => {
  const rawEmail = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const otp = typeof req.body.otp === 'string' ? req.body.otp.trim() : '';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return responses.badRequest(res, 'Please enter a valid email address');
  }
  if (!/^\d{6}$/.test(otp)) {
    return responses.badRequest(res, 'Please enter the 6-digit verification code');
  }

  const user = await User.findById(req.user?.id);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const existingOther = await User.findOne({
    email: rawEmail,
    _id: { $ne: user._id },
  }).select('_id');
  if (existingOther) {
    return responses.badRequest(res, 'This email is already linked to another account');
  }

  const isValid = await verifyEmailToken(rawEmail, otp, 'verification');
  if (!isValid) {
    return responses.badRequest(res, 'Invalid or expired verification code');
  }

  user.email = rawEmail;
  user.isEmailVerified = true;
  await user.save();

  return responses.ok(res, 'Email bound and verified successfully', {
    email: user.email,
    isEmailVerified: true,
    user: user.toJSON(),
  });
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
  const { username, fullName, phone, gender, country, dateOfBirth, avatar, bio } = req.body;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  if (username !== undefined && username.trim() !== '') {
    const cleanUsername = username.trim();
    if (cleanUsername !== user.username) {
      const existing = await User.findOne({ username: cleanUsername, _id: { $ne: userId } });
      if (existing) {
        return responses.badRequest(res, 'This username is already taken');
      }
      user.username = cleanUsername;
    }
  }

  if (fullName !== undefined) user.fullName = fullName.trim();
  if (phone !== undefined) user.phone = phone.trim() || undefined;
  if (gender !== undefined) user.gender = gender;
  if (country !== undefined) user.country = country;
  if (avatar !== undefined) user.avatar = avatar;
  if (bio !== undefined) (user as any).bio = bio;

  if (dateOfBirth !== undefined) {
    if (dateOfBirth) {
      const parsedDob = new Date(dateOfBirth);
      if (!isNaN(parsedDob.getTime())) {
        user.dateOfBirth = parsedDob;
        const today = new Date();
        let calculatedAge = today.getFullYear() - parsedDob.getFullYear();
        const monthDiff = today.getMonth() - parsedDob.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsedDob.getDate())) {
          calculatedAge--;
        }
        user.age = calculatedAge;
      }
    } else {
      user.dateOfBirth = undefined as any;
      user.age = undefined as any;
    }
  }

  user.lastActive = new Date();
  await user.save();

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, 'Profile updated successfully', { user: userObj });
});

/**
 * VERIFY HOST (Legacy route converted to pending verification request — no self-approval)
 */
export const verifyHost = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const { realName } = req.body;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  if (user.isVerifiedHost) {
    const existingObj = user.toObject();
    delete (existingObj as any).password;
    return responses.ok(res, 'Host is already verified', { user: existingObj });
  }

  user.verificationStatus = 'pending';
  user.isVerifiedHost = false;
  user.verifiedRealName = realName || user.fullName || user.username;
  user.verificationSubmittedDate = new Date();
  user.verificationRejectReason = undefined;

  await user.save();

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, 'Host verification submitted for moderation review', { user: userObj });
});

/**
 * GET HOST VERIFICATION STATUS
 * GET /api/auth/user/verification-status
 */
export const getVerificationStatus = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const perks = [
    { id: 'badge', title: 'Official Host Shield Badge', desc: 'Golden glowing verified checkmark on profile and live streams', icon: 'shield' },
    { id: 'hd_live', title: '1080p Ultra-HD Streaming', desc: 'Higher bitrate and priority bandwidth in voice and video rooms', icon: 'live' },
    { id: 'income', title: 'Gift Monetization & Cashout', desc: 'Exchange diamonds to beans or direct bank withdrawal', icon: 'money' },
    { id: 'boost', title: 'Top Recommendation Boost', desc: 'Featured priority in Discover, Hot, and Party sections', icon: 'rocket' },
    { id: 'support', title: '24/7 Dedicated Support', desc: 'Direct VIP access to host managers and technical helpdesk', icon: 'support' },
  ];

  return responses.ok(res, 'Verification status retrieved', {
    status: user.verificationStatus || (user.isVerifiedHost ? 'verified' : 'unverified'),
    isVerifiedHost: !!user.isVerifiedHost,
    realName: user.verifiedRealName || user.fullName || user.username,
    rejectReason: user.verificationRejectReason || null,
    submittedDate: user.verificationSubmittedDate || null,
    verifiedDate: user.verifiedDate || null,
    documents: user.verificationDocuments || null,
    perks,
  });
});

/**
 * SUBMIT HOST VERIFICATION
 * POST /api/auth/user/submit-verification
 */
export const submitHostVerification = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const {
    realName,
    idType = 'face_verification',
    idNumber,
    idFrontUrl,
    idBackUrl,
    faceVideoUrl,
    livenessScore = 0,
    livenessPassedSteps = [],
    verificationMethod = 'active_biometric_3_challenge',
  } = req.body;

  if (verificationMethod === 'guided_face_video') {
    try {
      const videoUri = typeof faceVideoUrl === 'string' ? new URL(faceVideoUrl) : null;
      const isSecureUrl = videoUri?.protocol === 'https:';
      const isDevelopmentHttpUrl = process.env.NODE_ENV !== 'production' && videoUri?.protocol === 'http:';
      if (!videoUri || !videoUri.hostname || (!isSecureUrl && !isDevelopmentHttpUrl)) {
        return responses.badRequest(res, 'Upload your face recording before submitting verification.');
      }
    } catch {
      return responses.badRequest(res, 'Upload your face recording before submitting verification.');
    }

    const requiredSteps = ['center_face', 'turn_left', 'turn_right'];
    const submittedSteps = Array.isArray(livenessPassedSteps)
      ? livenessPassedSteps.filter((step: unknown): step is string => typeof step === 'string')
      : [];
    const normalizedSteps = [...new Set(submittedSteps)];
    const score = Number(livenessScore);
    if (
      normalizedSteps.length !== requiredSteps.length ||
      !requiredSteps.every((step) => normalizedSteps.includes(step)) ||
      !Number.isFinite(score) || score < 0 || score > 100
    ) {
      return responses.badRequest(res, 'Complete all face and head-turn challenges before submitting verification.');
    }
  }

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // Never trust client autoApprove; enforce pending review unless already verified by admin
  const isApproved = !!user.isVerifiedHost;
  if (!isApproved) {
    user.verificationStatus = 'pending';
    user.isVerifiedHost = false;
  }
  user.verifiedRealName = realName || user.fullName || user.username;
  user.verificationSubmittedDate = new Date();
  user.verificationRejectReason = undefined;

  const safeScore = Math.max(0, Math.min(100, Number(livenessScore) || 0));
  user.verificationDocuments = {
    idType,
    idNumber: idNumber || '',
    idFrontUrl: idFrontUrl || '',
    idBackUrl: idBackUrl || '',
    faceVideoUrl: faceVideoUrl || '',
    livenessScore: safeScore,
    livenessPassedSteps: Array.isArray(livenessPassedSteps) ? livenessPassedSteps : [],
    verificationMethod: verificationMethod || 'active_biometric_liveness',
    verifiedAt: isApproved ? (user.verifiedDate || new Date()) : undefined,
  };

  await user.save();

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(
    res,
    isApproved
      ? 'Your account is already verified.'
      : 'Verification submitted successfully! Our moderation team is reviewing your documents.',
    {
      user: userObj,
      status: user.verificationStatus,
      isVerifiedHost: user.isVerifiedHost,
      livenessScore: user.verificationDocuments.livenessScore,
      livenessPassedSteps: user.verificationDocuments.livenessPassedSteps,
      verificationMethod: user.verificationDocuments.verificationMethod,
    }
  );
});

/**
 * ADMIN: GET ALL VERIFICATION REQUESTS
 * GET /api/auth/admin/verifications
 */
export const adminGetVerifications = asyncHandler(async (req: any, res: Response) => {
  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.max(1, Math.min(100, parseInt(req.query.limit as string) || 15));
  const status = req.query.status as string;
  const search = (req.query.search as string || '').trim();

  const filter: any = {};
  if (status && status !== 'all') {
    filter.verificationStatus = status;
  } else {
    filter.verificationStatus = { $in: ['pending', 'verified', 'rejected'] };
  }

  if (search) {
    filter.$or = [
      { username: { $regex: search, $options: 'i' } },
      { fullName: { $regex: search, $options: 'i' } },
      { verifiedRealName: { $regex: search, $options: 'i' } },
      { userDisplayId: { $regex: search, $options: 'i' } },
    ];
  }

  const skip = (page - 1) * limit;
  const [total, verifications] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter)
      .select('username fullName userDisplayId avatar isVerifiedHost verificationStatus verifiedRealName verifiedDate verificationSubmittedDate verificationRejectReason verificationDocuments country phone createdAt')
      .sort({ verificationSubmittedDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  return responses.ok(res, 'Verifications retrieved', {
    verifications,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    },
  });
});

/**
 * ADMIN: APPROVE VERIFICATION
 * POST /api/auth/admin/verifications/:id/approve
 */
export const adminApproveVerification = asyncHandler(async (req: any, res: Response) => {
  const { id } = req.params;

  const user = await User.findById(id);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  if (user.verificationStatus !== 'pending' && user.verificationStatus !== 'rejected' && user.verificationStatus !== 'verified') {
    return responses.badRequest(res, 'This user has no verification request to approve.');
  }

  user.isVerifiedHost = true;
  user.verificationStatus = 'verified';
  user.verifiedDate = new Date();
  user.verificationRejectReason = undefined;

  await user.save();

  return responses.ok(res, `Host verification approved for ${user.username || user.fullName}`, {
    status: user.verificationStatus,
    isVerifiedHost: user.isVerifiedHost,
    verifiedDate: user.verifiedDate,
    userId: user._id,
  });
});

/**
 * ADMIN: REJECT VERIFICATION
 * POST /api/auth/admin/verifications/:id/reject
 */
export const adminRejectVerification = asyncHandler(async (req: any, res: Response) => {
  const { id } = req.params;
  const { reason = 'ID document or live face verification did not meet official guidelines.' } = req.body;

  const user = await User.findById(id);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  if (user.verificationStatus !== 'pending') {
    return responses.badRequest(res, 'Only pending verification requests can be rejected.');
  }

  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500) {
    return responses.badRequest(res, 'Enter a rejection reason of 1 to 500 characters.');
  }

  user.isVerifiedHost = false;
  user.verificationStatus = 'rejected';
  user.verificationRejectReason = reason.trim();

  await user.save();

  return responses.ok(res, `Host verification rejected for ${user.username || user.fullName}`, {
    status: user.verificationStatus,
    isVerifiedHost: user.isVerifiedHost,
    rejectReason: user.verificationRejectReason,
    userId: user._id,
  });
});

/** ADMIN: REVOKE AN EXISTING VERIFIED HOST BADGE */
export const adminRevokeVerification = asyncHandler(async (req: any, res: Response) => {
  const { id } = req.params;
  const user = await User.findById(id);
  if (!user) return responses.notFound(res, 'User not found');
  if (!user.isVerifiedHost && user.verificationStatus !== 'verified') {
    return responses.badRequest(res, 'This user does not have verified host status.');
  }

  user.isVerifiedHost = false;
  user.verificationStatus = 'unverified';
  user.verifiedDate = undefined;
  user.verificationRejectReason = 'Unverified by Admin';
  await user.save();

  return responses.ok(res, `Verified host badge revoked for ${user.username || user.fullName}`, {
    status: user.verificationStatus,
    isVerifiedHost: user.isVerifiedHost,
    userId: user._id,
  });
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

  const existing = await User.findById(userId).select('unclaimedReferralBonus');
  if (!existing) {
    return responses.notFound(res, 'User not found');
  }

  const unclaimed = existing.unclaimedReferralBonus || 0;
  if (unclaimed <= 0) {
    return responses.badRequest(res, 'No unclaimed referral reward available to collect');
  }

  // Atomic check-and-zero so concurrent requests cannot double-claim
  const updatedUser = await User.findOneAndUpdate(
    { _id: userId, unclaimedReferralBonus: unclaimed },
    {
      $inc: { coins: unclaimed, referralEarnings: unclaimed },
      $set: { unclaimedReferralBonus: 0 },
    },
    { new: true }
  );

  if (!updatedUser) {
    return responses.badRequest(res, 'Referral reward was already claimed or updated concurrently');
  }

  return responses.ok(res, `Successfully claimed ${unclaimed} Coins! 🎁✨`, {
    claimedAmount: unclaimed,
    coins: updatedUser.coins,
    totalBonus: updatedUser.referralEarnings,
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

  const welcomeGiftCoins = 300;
  const boundCode = inviter.referralCode || `WIN${inviter.userId}`;
  // Atomic bind so concurrent calls cannot credit duplicate welcome/inviter bonuses
  const updatedUser = await User.findOneAndUpdate(
    {
      _id: userId,
      $or: [{ referredBy: null }, { referredBy: { $exists: false } }, { referredBy: '' }],
    },
    {
      $set: { referredBy: boundCode },
      $inc: { coins: welcomeGiftCoins },
    },
    { new: true }
  );

  if (!updatedUser) {
    return responses.badRequest(res, 'You have already bound an invitation code');
  }

  const inviterBonusCoins = 600;
  await User.findByIdAndUpdate(inviter._id, {
    $inc: { invitedCount: 1, unclaimedReferralBonus: inviterBonusCoins },
  });

  return responses.ok(res, `Invitation code bound! You received ${welcomeGiftCoins} Coins as welcome gift! 🎁`, {
    referredBy: updatedUser.referredBy,
    coins: updatedUser.coins,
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
 * GET AGENCY LIST & SEARCH (100% Real DB Agencies)
 */
export const getAgencyList = asyncHandler(async (req: Request, res: Response) => {
  const query = (req.query.q || '').toString().trim();

  const filter: any = {
    status: { $in: ['approved', 'active'] },
  };

  if (query) {
    filter.$or = [
      { agencyName: { $regex: query, $options: 'i' } },
      { agencyCode: { $regex: query, $options: 'i' } },
      { ownerName: { $regex: query, $options: 'i' } },
    ];
  }

  const dbAgencies = await Agency.find(filter).sort({ totalHosts: -1, createdAt: -1 }).limit(50);

  const dynamicAgencies = await Promise.all(
    dbAgencies.map(async (a) => {
      // Calculate real active hosts count
      const activeHosts = await User.countDocuments({
        agencyCode: a.agencyCode,
        agencyJoinStatus: 'approved',
      });

      return {
        code: a.agencyCode,
        agencyCode: a.agencyCode,
        name: a.agencyName,
        agencyName: a.agencyName,
        logo: a.logo || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
        leader: a.ownerName || 'Agency Owner',
        ownerName: a.ownerName || 'Agency Owner',
        ownerId: a.ownerId?.toString() || '',
        ownerUserId: a.ownerUserId || '',
        whatsapp: a.whatsapp || a.ownerPhone || '',
        ownerPhone: a.ownerPhone || '',
        membersCount: Math.max(activeHosts, a.totalHosts || 0),
        commissionRate: `${a.commissionRate || 20}%`,
        tag: a.status === 'approved' ? 'Verified Agency ⭐' : 'Partner Agency',
        description: a.description || `${a.agencyName} Official WinLive Agency`,
        country: a.country || 'Bangladesh',
      };
    })
  );

  return responses.ok(res, 'Agencies retrieved successfully', dynamicAgencies);
});

/**
 * JOIN AGENCY REQUEST (100% Dynamic DB Lookup & Pending Status)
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

  // Find real agency in MongoDB database
  const dbAgency = await Agency.findOne({
    agencyCode: cleanCode,
    status: { $in: ['approved', 'active'] },
  });

  if (!dbAgency) {
    return responses.badRequest(
      res,
      `Agency '${cleanCode}' পাওয়া যায়নি অথবা এটি এখনো অনুমোদিত নয়। অনুগ্রহ করে সঠিক এজেন্সি কোড দিন।`
    );
  }

  const matchedAgency = {
    code: dbAgency.agencyCode,
    name: dbAgency.agencyName,
    logo: dbAgency.logo || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    leader: dbAgency.ownerName || 'Agency Owner',
    membersCount: dbAgency.totalHosts || 0,
    commissionRate: `${dbAgency.commissionRate || 20}%`,
    tag: 'Verified Agency ⭐',
    description: dbAgency.description || `${dbAgency.agencyName} Official Partner Agency`,
  };

  // Save agency binding as PENDING (waiting for agency approval)
  user.agencyCode = matchedAgency.code;
  user.agencyName = matchedAgency.name;
  user.agencyLogo = matchedAgency.logo;
  user.agencyJoinStatus = 'pending';
  user.agencyJoinDate = new Date();
  user.hostApplicationStatus = 'pending';

  await user.save();

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, `Application submitted! Waiting for agency approval from ${matchedAgency.name}.`, {
    user: userObj,
    agency: matchedAgency,
    status: 'pending',
  });
});

/**
 * LEAVE / CANCEL AGENCY REQUEST
 * POST /api/auth/agency/leave
 */
export const leaveAgency = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // Hosts who are already approved members of an agency cannot leave unilaterally.
  // Only the agency owner/admin can release or remove a host.
  if (user.agencyJoinStatus === 'approved') {
    return responses.badRequest(res, 'Approved hosts cannot leave an agency. You must be removed by the agency owner.');
  }

  const previousAgency = user.agencyName || 'Agency';

  user.agencyCode = undefined;
  user.agencyName = undefined;
  user.agencyLogo = undefined;
  user.agencyJoinStatus = 'none';
  user.agencyJoinDate = undefined;
  user.hostApplicationStatus = 'none';

  await user.save();

  const userObj = user.toObject();
  delete (userObj as any).password;

  return responses.ok(res, `Successfully canceled application to ${previousAgency}.`, {
    user: userObj,
  });
});

/**
 * GET HOST CENTER DATA (100% Real Dynamic Metrics from DB)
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

  // Ensure user's referral code exists
  if (!user.referralCode) {
    user.referralCode = `WIN${user.userId || 110000}`;
    await user.save();
  }
  const referralCode = user.referralCode;

  // 1. Query real invited users under this host (supports WIN-code, numeric userId, or ObjectId)
  const invitedFilters: any[] = [
    { referredBy: referralCode },
    { referredBy: user._id.toString() },
  ];
  if (user.userId) {
    invitedFilters.push({ referredBy: String(user.userId) });
  }

  const [invitedDocs, invitedHostsCount] = await Promise.all([
    User.find({ $or: invitedFilters })
      .select('_id userId username fullName avatar gender level joinedDate createdAt coins beans')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    User.countDocuments({ $or: invitedFilters }),
  ]);

  // 2. Query host's active/latest voice room & enrich Room Partners (roomAdmins)
  const hostRoom = await Room.findOne({
    $or: [
      { host: user._id },
      { owner: user._id },
      ...(user.userId ? [{ 'hostInfo.displayId': String(user.userId) }] : []),
    ],
  })
    .sort({ updatedAt: -1 })
    .select('roomId title roomAdmins topFans viewers seats messages isLive startedAt')
    .lean();

  const roomPartners = await enrichRoomPartnersList(hostRoom?.roomAdmins || []);

  // 3. Query real Effective Gamers from GameHistory across invited users & host's room network
  let effectiveGamersList: any[] = [];
  const gamerUserIdSet = new Set<string>();
  try {
    const invitedIdSet = new Set<string>();
    const partnerIdSet = new Set<string>();
    const networkObjectIds: mongoose.Types.ObjectId[] = [];
    const networkNumericIds: string[] = [];

    const addNetworkId = (rawId: any, numericId?: any) => {
      if (rawId && mongoose.Types.ObjectId.isValid(String(rawId))) {
        const oidStr = String(rawId);
        if (!networkObjectIds.some((o) => o.toString() === oidStr)) {
          networkObjectIds.push(new mongoose.Types.ObjectId(oidStr));
        }
      }
      if (numericId && String(numericId).trim().length > 0) {
        const nStr = String(numericId).trim();
        if (!networkNumericIds.includes(nStr)) {
          networkNumericIds.push(nStr);
        }
      }
    };

    for (const inv of invitedDocs) {
      invitedIdSet.add(inv._id.toString());
      if (inv.userId) invitedIdSet.add(String(inv.userId));
      addNetworkId(inv._id, inv.userId);
    }
    for (const rp of roomPartners) {
      if (rp.id) partnerIdSet.add(String(rp.id));
      if (rp.userId) partnerIdSet.add(String(rp.userId));
      addNetworkId(rp.id, rp.userId);
    }
    for (const tf of (hostRoom?.topFans || [])) {
      addNetworkId((tf as any).userId, (tf as any).userId);
    }
    for (const v of (hostRoom?.viewers || [])) {
      addNetworkId(v, v);
    }

    if (networkObjectIds.length > 0 || networkNumericIds.length > 0) {
      const matchOr: any[] = [];
      if (networkObjectIds.length > 0) matchOr.push({ userId: { $in: networkObjectIds } });
      if (networkNumericIds.length > 0) matchOr.push({ userNumericId: { $in: networkNumericIds } });

      const gamerAgg = await GameHistory.aggregate([
        { $match: { $or: matchOr } },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: { $ifNull: ['$userId', '$userNumericId'] },
            userNumericId: { $first: '$userNumericId' },
            userName: { $first: '$userName' },
            userAvatar: { $first: '$userAvatar' },
            gamesPlayed: { $sum: 1 },
            totalBetCoins: { $sum: '$totalAddCoin' },
            totalWinCoins: { $sum: '$winnerCoinMinus' },
            favoriteGame: { $first: '$gameName' },
            lastPlayedAt: { $max: '$createdAt' },
          },
        },
        { $sort: { totalBetCoins: -1, gamesPlayed: -1 } },
        { $limit: 50 },
      ]);

      effectiveGamersList = await Promise.all(
        gamerAgg.map(async (g: any) => {
          const idKey = g._id ? String(g._id) : '';
          const numKey = g.userNumericId ? String(g.userNumericId) : '';
          let gamerUser: any = null;
          if (idKey && mongoose.Types.ObjectId.isValid(idKey)) {
            gamerUser = await User.findById(idKey)
              .select('_id userId fullName username avatar gender level')
              .lean();
          } else if (numKey) {
            const numVal = Number(numKey);
            gamerUser = await User.findOne(
              !isNaN(numVal) && numVal > 0 ? { userId: numVal } : { username: numKey }
            )
              .select('_id userId fullName username avatar gender level')
              .lean();
          }

          const resolvedId = gamerUser?._id?.toString() || idKey;
          const resolvedNumeric = gamerUser?.userId ? String(gamerUser.userId) : numKey;
          if (resolvedId) gamerUserIdSet.add(resolvedId);
          if (resolvedNumeric) gamerUserIdSet.add(resolvedNumeric);

          const source =
            invitedIdSet.has(resolvedId) || invitedIdSet.has(resolvedNumeric)
              ? 'Invited'
              : partnerIdSet.has(resolvedId) || partnerIdSet.has(resolvedNumeric)
              ? 'Room Partner'
              : 'Room Player';

          return {
            id: resolvedId,
            userId: resolvedNumeric || resolvedId,
            name: gamerUser?.fullName || gamerUser?.username || g.userName || 'Gamer',
            avatar: gamerUser?.avatar || g.userAvatar || '',
            gender: gamerUser?.gender || 'Male',
            level: gamerUser?.level || 1,
            gamesPlayed: g.gamesPlayed || 0,
            totalBetCoins: g.totalBetCoins || 0,
            totalWinCoins: g.totalWinCoins || 0,
            favoriteGame: g.favoriteGame || 'Game',
            lastPlayedAt: g.lastPlayedAt ? new Date(g.lastPlayedAt).toISOString().split('T')[0] : null,
            source,
          };
        })
      );
    }
  } catch (gamerErr) {
    console.error('Error aggregating effective gamers in getHostCenterData:', gamerErr);
  }

  const invitedUsers = invitedDocs.map((inv: any) => {
    const invId = inv._id.toString();
    const invNumId = inv.userId ? String(inv.userId) : '';
    const joined = inv.joinedDate || inv.createdAt;
    return {
      id: invId,
      userId: invNumId || invId,
      name: inv.fullName || inv.username || 'User',
      username: inv.username || '',
      avatar: inv.avatar || '',
      gender: inv.gender || 'Male',
      level: inv.level || 1,
      joinedDate: joined ? new Date(joined).toISOString().split('T')[0] : null,
      isGamer: gamerUserIdSet.has(invId) || (invNumId ? gamerUserIdSet.has(invNumId) : false),
    };
  });

  const totalBeans = user.beans || 0;

  // Fetch active host salary tiers dynamically from DB (auto-seeds official 13-level policy if empty)
  await ensureHostPolicyTiersSeeded();
  const rawHostTiers = await SalaryTier.find({ targetType: 'host', isActive: true })
    .sort({ order: 1, minIncome7Days: -1, minBeansReceived: -1 })
    .lean();
  const hostTiers = rawHostTiers.map(normalizeHostTier);

  const formatShortNum = (value: number): string => {
    const v = Number(value) || 0;
    if (v <= 0) return '0';
    if (v < 100) return `${Math.round(v)}`;
    if (v < 100000) {
      const f = (v / 1000).toFixed(1);
      return `${f.endsWith('.0') ? f.slice(0, -2) : f}k`;
    }
    if (v < 1000000000) {
      const f = (v / 1000000).toFixed(1);
      return `${f.endsWith('.0') ? f.slice(0, -2) : f}M`;
    }
    if (v < 1000000000000) {
      const f = (v / 1000000000).toFixed(1);
      return `${f.endsWith('.0') ? f.slice(0, -2) : f}B`;
    }
    const f = (v / 1000000000000).toFixed(1);
    return `${f.endsWith('.0') ? f.slice(0, -2) : f}T`;
  };

  // Calculate monthly cycle days remaining
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const cycleDaysLeft = Math.max(1, daysInMonth - now.getDate());

  // Aggregate Top 5 Gifters / Supporters from real WalletTransactions
  let topGifters: any[] = [];
  try {
    const gifterAgg = await WalletTransaction.aggregate([
      {
        $match: {
          userId: user._id,
          transactionType: 'gift_receive',
        },
      },
      {
        $group: {
          _id: '$metadata.senderId',
          senderName: { $first: '$metadata.senderName' },
          totalAmount: { $sum: '$amount' },
        },
      },
      { $sort: { totalAmount: -1 } },
      { $limit: 5 },
    ]);

    topGifters = await Promise.all(
      gifterAgg.map(async (g) => {
        let senderUser: any = null;
        const rawSenderId = g._id ? String(g._id).trim() : '';

        if (rawSenderId) {
          const orConds: any[] = [];
          if (mongoose.Types.ObjectId.isValid(rawSenderId)) {
            orConds.push({ _id: rawSenderId });
          }
          const numId = Number(rawSenderId);
          if (!isNaN(numId) && numId > 0) {
            orConds.push({ userId: numId });
          }
          orConds.push({ username: rawSenderId });
          senderUser = await User.findOne({ $or: orConds })
            .select('_id userId avatar username fullName gender equippedFrame level')
            .lean();
        } else if (g.senderName) {
          senderUser = await User.findOne({
            $or: [{ username: g.senderName }, { fullName: g.senderName }],
          })
            .select('_id userId avatar username fullName gender equippedFrame level')
            .lean();
        }

        return {
          id: senderUser?._id?.toString() || rawSenderId || '',
          userId: senderUser?.userId ? String(senderUser.userId) : rawSenderId || '',
          username: senderUser?.username || '',
          name: senderUser?.fullName || senderUser?.username || g.senderName || 'Top Fan',
          avatar: senderUser?.avatar || '',
          equippedFrame: senderUser?.equippedFrame || null,
          gender: senderUser?.gender || 'Male',
          level: senderUser?.level || 1,
          totalBeans: g.totalAmount,
        };
      })
    );
  } catch (aggErr) {
    console.error('Error aggregating top gifters in getHostCenterData:', aggErr);
  }

  // Aggregate real Gift Income (Last 7 days & full current year day-by-day) + Bonus/Earning logs
  const todayDate = new Date();
  const todayStr = todayDate.toISOString().split('T')[0];
  const currentMonthPrefix = todayStr.slice(0, 7); // YYYY-MM
  const startOfYear = new Date(todayDate.getFullYear(), 0, 1);
  const sevenDaysAgoDate = new Date(todayDate);
  sevenDaysAgoDate.setHours(0, 0, 0, 0);
  sevenDaysAgoDate.setDate(sevenDaysAgoDate.getDate() - 6);
  const sevenDaysAgoStr = sevenDaysAgoDate.toISOString().split('T')[0];

  const dailyIncomeMap: Record<string, { giftIncome: number; dailyTaskReward: number; idolTaskReward: number }> = {};
  let giftIncome7Days = 0;
  let earnedBonusBeans = 0;

  try {
    const txAgg = await WalletTransaction.aggregate([
      {
        $match: {
          userId: user._id,
          transactionType: { $in: ['gift_receive', 'bonus', 'earning'] },
          createdAt: { $gte: startOfYear },
        },
      },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            type: '$transactionType',
          },
          totalAmount: { $sum: '$amount' },
        },
      },
    ]);

    for (const row of txAgg) {
      const d = row._id?.date;
      const t = row._id?.type;
      const amt = Number(row.totalAmount) || 0;
      if (!d) continue;
      if (!dailyIncomeMap[d]) {
        dailyIncomeMap[d] = { giftIncome: 0, dailyTaskReward: 0, idolTaskReward: 0 };
      }
      if (t === 'gift_receive') {
        dailyIncomeMap[d].giftIncome += amt;
        if (d >= sevenDaysAgoStr) {
          giftIncome7Days += amt;
        }
      } else if (t === 'bonus') {
        dailyIncomeMap[d].dailyTaskReward += amt;
        if (d.startsWith(currentMonthPrefix)) earnedBonusBeans += amt;
      } else if (t === 'earning') {
        dailyIncomeMap[d].idolTaskReward += amt;
        if (d.startsWith(currentMonthPrefix)) earnedBonusBeans += amt;
      }
    }
  } catch (txErr) {
    console.error('Error aggregating host 7-day gift & daily income:', txErr);
  }

  // Real Work Duration Logs (Voice Mic + Video Live) from User.hostMetrics.dailyWorkLogs + ongoing session
  const rawWorkLogs: Record<string, any> =
    (user as any).hostMetrics?.dailyWorkLogs && typeof (user as any).hostMetrics.dailyWorkLogs === 'object'
      ? { ...(user as any).hostMetrics.dailyWorkLogs }
      : {};

  // Include ongoing active mic / live duration for today if host is broadcasting right now
  let activeOngoingMicMins = 0;
  let activeOngoingLiveMins = 0;
  if (hostRoom) {
    if (hostRoom.isLive && hostRoom.startedAt) {
      const diff = Math.round((Date.now() - new Date(hostRoom.startedAt).getTime()) / 60000);
      if (diff > 0 && diff <= 960) activeOngoingLiveMins = diff;
    }
    const mySeat = (hostRoom.seats || []).find(
      (s: any) =>
        !s.isEmpty &&
        s.userId &&
        (s.userId.toString() === user._id.toString() || (user.userId && s.userId.toString() === String(user.userId))) &&
        s.joinedAt
    );
    if (mySeat?.joinedAt) {
      const diff = Math.round((Date.now() - new Date(mySeat.joinedAt).getTime()) / 60000);
      if (diff > 0 && diff <= 960) activeOngoingMicMins = diff;
    }
  }

  // Recompute real current month validDays, validHours & todayLiveMinutes
  let totalMonthMinutes = 0;
  let validDays = 0;
  const allMonthDates = new Set<string>([
    ...Object.keys(rawWorkLogs).filter((k) => k.startsWith(currentMonthPrefix)),
    ...(activeOngoingMicMins > 0 || activeOngoingLiveMins > 0 ? [todayStr] : []),
  ]);

  for (const dKey of allMonthDates) {
    const log = rawWorkLogs[dKey] || { micMinutes: 0, liveMinutes: 0 };
    const micM = (Number(log.micMinutes) || 0) + (dKey === todayStr ? activeOngoingMicMins : 0);
    const liveM = (Number(log.liveMinutes) || 0) + (dKey === todayStr ? activeOngoingLiveMins : 0);
    const daySum = micM + liveM;
    if (daySum > 0) {
      totalMonthMinutes += daySum;
      validDays += 1;
    }
  }
  const validHours = Math.round((totalMonthMinutes / 60) * 10) / 10;

  const todayWorkLog = rawWorkLogs[todayStr] || { micMinutes: 0, liveMinutes: 0 };
  const todayMicMinutes = (Number(todayWorkLog.micMinutes) || 0) + activeOngoingMicMins;
  const todayVideoLiveMinutes = (Number(todayWorkLog.liveMinutes) || 0) + activeOngoingLiveMins;
  const todayLiveMinutes = todayMicMinutes + todayVideoLiveMinutes;
  const todayGiftIncome = dailyIncomeMap[todayStr]?.giftIncome || 0;

  // Build real 7-day Work Details array (Today back 6 days)
  const workDetails7Days = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(todayDate);
    d.setDate(todayDate.getDate() - idx);
    const dStr = d.toISOString().split('T')[0];
    const log = rawWorkLogs[dStr] || { micMinutes: 0, liveMinutes: 0 };
    const micMinutes = (Number(log.micMinutes) || 0) + (dStr === todayStr ? activeOngoingMicMins : 0);
    const liveMinutes = (Number(log.liveMinutes) || 0) + (dStr === todayStr ? activeOngoingLiveMins : 0);
    const giftIncome = dailyIncomeMap[dStr]?.giftIncome || 0;
    return {
      date: dStr,
      micMinutes,
      liveMinutes,
      giftIncome,
    };
  });

  // Query real violations / active reports against this host or their room
  const violationTargetIds: string[] = [user._id.toString()];
  if (user.userId) violationTargetIds.push(String(user.userId));
  if (hostRoom?.roomId) violationTargetIds.push(String(hostRoom.roomId));

  let activeViolations: any[] = [];
  const dailyViolationMap: Record<string, number> = {};
  try {
    activeViolations = await Report.find({
      reportedId: { $in: violationTargetIds },
      status: { $ne: 'dismissed' },
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    for (const v of activeViolations) {
      if (v.createdAt) {
        const dKey = new Date(v.createdAt).toISOString().split('T')[0];
        dailyViolationMap[dKey] = (dailyViolationMap[dKey] || 0) + 1;
      }
    }
  } catch (vErr) {
    console.error('Error fetching host violations:', vErr);
  }
  const violationCount = activeViolations.length;

  // Build unified dailyStatsMap for calendar date selection (full year + work logs + violations)
  const dailyStatsMap: Record<string, any> = {};
  const allDates = new Set<string>([
    ...Object.keys(dailyIncomeMap),
    ...Object.keys(rawWorkLogs),
    ...Object.keys(dailyViolationMap),
    todayStr,
  ]);
  for (const dKey of allDates) {
    const inc = dailyIncomeMap[dKey] || { giftIncome: 0, dailyTaskReward: 0, idolTaskReward: 0 };
    const wl = rawWorkLogs[dKey] || { micMinutes: 0, liveMinutes: 0 };
    const micM = (Number(wl.micMinutes) || 0) + (dKey === todayStr ? activeOngoingMicMins : 0);
    const liveM = (Number(wl.liveMinutes) || 0) + (dKey === todayStr ? activeOngoingLiveMins : 0);
    dailyStatsMap[dKey] = {
      giftIncome: inc.giftIncome,
      dailyTaskReward: inc.dailyTaskReward,
      idolTaskReward: inc.idolTaskReward,
      totalBeans: inc.giftIncome + inc.dailyTaskReward + inc.idolTaskReward,
      micMinutes: micM,
      liveMinutes: liveM,
      violationCount: dailyViolationMap[dKey] || 0,
    };
  }

  // Resolve dynamic host tier from Admin-configured 7-day policy + 1-7Days registration boost
  const hostAgeDays = computeHostRegistrationDays(user as any);
  const resolvedSalary = resolveHostSalaryTier({
    tiers: hostTiers,
    giftIncome7Days,
    hostAgeDays,
  });
  const currentTier = resolvedSalary.currentTier;
  const nextTier = resolvedSalary.nextTier;
  const targetBeans = resolvedSalary.targetIncome7Days;
  const neededBeans = resolvedSalary.neededIncome7Days;
  const hourlySalaryBeans = Number(currentTier?.hourlySalaryBeans) || 6000;
  const salaryPerHour = `${formatShortNum(hourlySalaryBeans)}/h`;
  const giftCommissionPercent = Number(currentTier?.giftCommissionPercent) || 60;
  const dailyValidHours = Number(currentTier?.dailyValidHours) || 1;
  const dailyValidMinutesTarget = Math.max(1, Math.round(dailyValidHours * 60));
  const dailyRewardBeans = Number(currentTier?.dailyRewardBeans) || hourlySalaryBeans * dailyValidHours;
  const dailyRewardUsd = Number(currentTier?.dailyRewardUsd) || Math.round((dailyRewardBeans / 100000) * 100) / 100;
  const subsidyBonus = Number(currentTier?.targetBonusBeans) || dailyRewardBeans;

  // Compute REAL daily interactions for Mission 3 ('Interact with 5 Viewers')
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const interactedUserIds = new Set<string>();
  const selfIds = new Set<string>([user._id.toString(), ...(user.userId ? [String(user.userId)] : [])]);

  if (hostRoom) {
    for (const msg of (hostRoom.messages || [])) {
      const msgTime = msg.createdAt ? new Date(msg.createdAt) : null;
      const uid = msg.userId ? String(msg.userId) : '';
      if (uid && !selfIds.has(uid) && (!msgTime || msgTime >= startOfToday)) {
        interactedUserIds.add(uid);
      }
    }
    for (const seat of (hostRoom.seats || [])) {
      const uid = !seat.isEmpty && seat.userId ? String(seat.userId) : '';
      if (uid && !selfIds.has(uid)) {
        interactedUserIds.add(uid);
      }
    }
    for (const viewerId of (hostRoom.viewers || [])) {
      const uid = viewerId ? String(viewerId) : '';
      if (uid && !selfIds.has(uid)) {
        interactedUserIds.add(uid);
      }
    }
  }
  try {
    const dmRecipients = await Message.distinct('recipientId', {
      senderId: { $in: Array.from(selfIds) },
      createdAt: { $gte: startOfToday },
    });
    for (const rid of dmRecipients) {
      if (rid && !selfIds.has(String(rid))) {
        interactedUserIds.add(String(rid));
      }
    }
  } catch (dmErr) {
    console.error('Error counting daily DM interactions:', dmErr);
  }
  const todayInteractionsCount = interactedUserIds.size;

  // Daily Tasks with Claim Status for today (100% REAL progress & Admin policy rewards)
  const claimedTasks: string[] = (user as any).hostMetrics?.claimedDailyTasks?.[todayStr] || [];
  const giftTaskReward = Math.max(1500, Math.round(dailyRewardBeans * 0.25));
  const todayViolationsCount = dailyViolationMap[todayStr] || 0;
  const qualityTargetMins = 15;

  const dailyTasks = [
    {
      key: 'live_1h',
      title: `Stream ${dailyValidHours} Hour${dailyValidHours > 1 ? 's' : ''} Today (${currentTier?.name || 'Host'})`,
      desc: `Streamed ${todayLiveMinutes}/${dailyValidMinutesTarget} mins today ($${dailyRewardUsd.toFixed(2)})`,
      rewardBeans: dailyRewardBeans,
      icon: '🎙️',
      progress: Math.min(1.0, todayLiveMinutes / dailyValidMinutesTarget),
      isCompleted: todayLiveMinutes >= dailyValidMinutesTarget,
      isClaimed: claimedTasks.includes('live_1h'),
    },
    {
      key: 'gift_target',
      title: 'Receive 5k Diamonds from Gifts Today',
      desc: `Received ${formatShortNum(todayGiftIncome)} / 5k Diamonds today`,
      rewardBeans: giftTaskReward,
      icon: '🎁',
      progress: Math.min(1.0, todayGiftIncome / 5000),
      isCompleted: todayGiftIncome >= 5000,
      isClaimed: claimedTasks.includes('gift_target'),
    },
    {
      key: 'chat_interact',
      title: 'Interact with 5 Viewers Today',
      desc: `Interacted with ${Math.min(todayInteractionsCount, 5)}/5 viewers in room or chat`,
      rewardBeans: 500,
      icon: '💬',
      progress: Math.min(1.0, todayInteractionsCount / 5),
      isCompleted: todayInteractionsCount >= 5,
      isClaimed: claimedTasks.includes('chat_interact'),
    },
    {
      key: 'stream_quality',
      title: 'Clean & Stable 15m Broadcast',
      desc:
        todayViolationsCount > 0
          ? `${todayViolationsCount} violation reported today`
          : `Streamed ${Math.min(todayLiveMinutes, qualityTargetMins)}/${qualityTargetMins} mins with 0 violations`,
      rewardBeans: 500,
      icon: '⭐',
      progress: todayViolationsCount > 0 ? 0 : Math.min(1.0, todayLiveMinutes / qualityTargetMins),
      isCompleted: todayLiveMinutes >= qualityTargetMins && todayViolationsCount === 0,
      isClaimed: claimedTasks.includes('stream_quality'),
    },
  ];

  let agencyDetails: any = null;
  if (hasAgency && user.agencyCode) {
    const escapedCode = user.agencyCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const agencyDoc = await Agency.findOne({
      agencyCode: { $regex: new RegExp(`^${escapedCode}$`, 'i') },
    }).lean();

    let ownerDoc: any = null;
    if (agencyDoc?.ownerId) {
      ownerDoc = await User.findById(agencyDoc.ownerId)
        .select('_id userId fullName username avatar phone gender equippedFrame')
        .lean();
    } else if (agencyDoc?.ownerUserId) {
      ownerDoc = await User.findOne({ userId: Number(agencyDoc.ownerUserId) || agencyDoc.ownerUserId })
        .select('_id userId fullName username avatar phone gender equippedFrame')
        .lean();
    }

    const whatsappNumber = agencyDoc?.whatsapp || agencyDoc?.ownerPhone || ownerDoc?.phone || '';
    const rawAgencyLogo = (agencyDoc?.logo || user.agencyLogo || '').trim();
    const hasCustomAgencyLogo =
      rawAgencyLogo.length > 0 &&
      rawAgencyLogo !== 'assets/icons/agency_application.png';

    agencyDetails = {
      code: agencyDoc?.agencyCode || user.agencyCode,
      agencyCode: agencyDoc?.agencyCode || user.agencyCode,
      name: agencyDoc?.agencyName || user.agencyName || 'My Agency',
      agencyName: agencyDoc?.agencyName || user.agencyName || 'My Agency',
      logo: hasCustomAgencyLogo ? rawAgencyLogo : null,
      daysJoined: daysJoined,
      ownerId: ownerDoc?._id?.toString() || agencyDoc?.ownerId?.toString() || '',
      ownerName: agencyDoc?.ownerName || ownerDoc?.fullName || ownerDoc?.username || 'Agency Owner',
      ownerUserId: agencyDoc?.ownerUserId || (ownerDoc?.userId ? String(ownerDoc.userId) : ''),
      ownerAvatar: ownerDoc?.avatar || null,
      ownerEquippedFrame: ownerDoc?.equippedFrame || null,
      ownerGender: ownerDoc?.gender || 'Male',
      ownerPhone: agencyDoc?.ownerPhone || ownerDoc?.phone || '',
      whatsapp: whatsappNumber,
      country: agencyDoc?.country || user.country || 'Bangladesh',
      status: agencyDoc?.status || 'approved',
      totalHosts: agencyDoc?.totalHosts || 1,
      totalBeansReceived: totalBeans,
      monthlyReceived: user.monthlyReceived || (totalBeans ? `${(totalBeans / 1000).toFixed(1)}K` : '0'),
      joinDate: user.agencyJoinDate ? new Date(user.agencyJoinDate).toISOString().split('T')[0] : null,
      hourlySalary: salaryPerHour,
    };
  }

  const todayStats = dailyStatsMap[todayStr] || {
    giftIncome: 0,
    dailyTaskReward: 0,
    idolTaskReward: 0,
    totalBeans: 0,
  };

  const hostCenterData = {
    isVerified,
    agencyJoinStatus: user.agencyJoinStatus || 'none',
    user: {
      userId: user.userId || 110000,
      username: user.username,
      fullName: user.fullName || user.username,
      avatar: user.avatar,
      equippedFrame: user.equippedFrame,
      beans: totalBeans,
      coins: user.coins || 0,
    },
    agency: agencyDetails,
    currentTier: currentTier || {
      name: 'After 7 Days (forever)',
      code: 'AFTER_7_DAYS',
      tierGroup: 'newbie_boost',
      badgeIcon: '🌱',
      color: '#64748B',
      giftCommissionPercent: 60,
      hourlySalaryBeans: 6000,
      dailyValidHours: 1,
      dailyRewardBeans: 6000,
      dailyRewardUsd: 0.06,
      targetBonusBeans: 6000,
      minActiveDays: 1,
      minLiveHours: 1,
    },
    nextTier,
    salaryTiers: hostTiers,
    metrics: {
      giftIncome7Days,
      todayGiftIncome,
      salaryPerHour,
      hourlySalaryBeans,
      dailyValidHours,
      dailyRewardBeans,
      dailyRewardUsd,
      hostAgeDays,
      isNewbieBoosted: resolvedSalary.isNewbieBoosted,
      giftCommissionPercent,
      subsidyBonus,
      earnedBonusBeans,
      invitedCount: invitedHostsCount,
      roomPartnerCount: roomPartners.length,
      effectiveGamers: effectiveGamersList.length,
      beansTarget: targetBeans,
      beansAchieved: giftIncome7Days,
      neededBeans,
      neededBeansText: nextTier
        ? `${formatShortNum(neededBeans)} more Diamonds needed for Level ${nextTier.name} (${formatShortNum(nextTier.hourlySalaryBeans || 8000)}/h).`
        : 'Maximum Level Reached! Highest hourly rate unlocked! 👑',
      dailyTaskReward: todayStats.dailyTaskReward || dailyTasks.filter((t) => t.isClaimed).reduce((acc, t) => acc + t.rewardBeans, 0),
      idolTaskReward: todayStats.idolTaskReward || 0,
      totalDailyBeans: todayStats.totalBeans || 0,
      violationCount,
      todayViolationsCount,
      todayInteractionsCount,
      validDays,
      targetValidDays:
        currentTier?.minActiveDays && currentTier.minActiveDays > 0
          ? currentTier.minActiveDays
          : (nextTier?.minActiveDays || 7),
      validHours,
      targetValidHours:
        currentTier?.minLiveHours && currentTier.minLiveHours > 0
          ? currentTier.minLiveHours
          : (nextTier?.minLiveHours || dailyValidHours * 7),
      todayLiveMinutes,
      cycleDaysLeft,
    },
    referralCode,
    hostRoom: hostRoom
      ? {
          roomId: hostRoom.roomId,
          title: hostRoom.title,
        }
      : null,
    invitedUsers,
    roomPartners,
    effectiveGamersList,
    workDetails7Days,
    dailyStatsMap,
    topGifters,
    dailyTasks,
  };

  return responses.ok(res, 'Host center data retrieved successfully', hostCenterData);
});

/**
 * Helper: Enrich roomAdmins list with live User profiles
 */
async function enrichRoomPartnersList(rawAdmins: any[]) {
  return Promise.all(
    (rawAdmins || []).map(async (admin: any) => {
      const rawId = (admin.userId || '').toString().trim();
      let partnerUser: any = null;
      if (rawId) {
        const orConds: any[] = [];
        if (mongoose.Types.ObjectId.isValid(rawId)) {
          orConds.push({ _id: rawId });
        }
        const numId = Number(rawId);
        if (!isNaN(numId) && numId > 0) {
          orConds.push({ userId: numId });
        }
        if (orConds.length > 0) {
          partnerUser = await User.findOne({ $or: orConds })
            .select('_id userId fullName username avatar gender level')
            .lean();
        }
      }
      return {
        id: partnerUser?._id?.toString() || rawId,
        targetUserId: rawId,
        userId: partnerUser?.userId ? String(partnerUser.userId) : rawId,
        name: partnerUser?.fullName || partnerUser?.username || admin.name || 'Room Partner',
        avatar: partnerUser?.avatar || admin.avatar || '',
        gender: partnerUser?.gender || 'Male',
        level: partnerUser?.level || 1,
        addedAt: admin.addedAt ? new Date(admin.addedAt).toISOString().split('T')[0] : null,
      };
    })
  );
}

/**
 * HOST CENTER: Add Room Partner (Room Admin) by User ID or username
 * POST /api/auth/host/room-partners/add
 */
export const addHostRoomPartner = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const rawTarget = (req.body?.targetUserId || '').toString().trim();

  if (!rawTarget) {
    return responses.badRequest(res, 'Please enter a valid User ID or username');
  }

  const hostUser = await User.findById(userId);
  if (!hostUser) {
    return responses.notFound(res, 'Host user not found');
  }

  const room = await Room.findOne({
    $or: [
      { host: hostUser._id },
      { owner: hostUser._id },
      ...(hostUser.userId ? [{ 'hostInfo.displayId': String(hostUser.userId) }] : []),
    ],
  }).sort({ updatedAt: -1 });

  if (!room) {
    return responses.notFound(res, 'No room found yet. Please create your room first using "Enter My Room".');
  }

  // Look up target user in MongoDB
  const orConds: any[] = [{ username: new RegExp(`^${rawTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }];
  if (mongoose.Types.ObjectId.isValid(rawTarget)) {
    orConds.push({ _id: rawTarget });
  }
  const numId = Number(rawTarget);
  if (!isNaN(numId) && numId > 0) {
    orConds.push({ userId: numId });
  }

  const targetUser = await User.findOne({ $or: orConds })
    .select('_id userId fullName username avatar gender level')
    .lean();

  if (!targetUser) {
    return responses.notFound(res, 'No user found with this ID or username');
  }

  if (targetUser._id.toString() === hostUser._id.toString()) {
    return responses.badRequest(res, 'You are already the owner of this room');
  }

  if (!room.roomAdmins) {
    room.roomAdmins = [];
  }

  const targetMongoId = targetUser._id.toString();
  const targetNumStr = targetUser.userId ? String(targetUser.userId) : '';

  const alreadyPartner = room.roomAdmins.some(
    (a) => a.userId === targetMongoId || (targetNumStr && a.userId === targetNumStr)
  );
  if (alreadyPartner) {
    return responses.badRequest(res, 'This user is already a Room Partner');
  }

  room.roomAdmins.push({
    userId: targetMongoId,
    name: targetUser.fullName || targetUser.username || 'Room Partner',
    avatar: targetUser.avatar || undefined,
    addedAt: new Date(),
  });
  await room.save();

  const socketService = (global as any).socketService;
  if (socketService) {
    socketService.broadcastToRoom(room.roomId, 'room-admins-updated', {
      roomId: room.roomId,
      admins: room.roomAdmins,
    });
  }

  const roomPartners = await enrichRoomPartnersList(room.roomAdmins);

  return responses.ok(res, `${targetUser.fullName || targetUser.username} added as Room Partner!`, {
    roomPartners,
    roomPartnerCount: roomPartners.length,
  });
});

/**
 * HOST CENTER: Remove Room Partner (Room Admin)
 * POST /api/auth/host/room-partners/remove
 */
export const removeHostRoomPartner = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const rawTarget = (req.body?.targetUserId || '').toString().trim();

  if (!rawTarget) {
    return responses.badRequest(res, 'Target user ID is required');
  }

  const hostUser = await User.findById(userId);
  if (!hostUser) {
    return responses.notFound(res, 'Host user not found');
  }

  const room = await Room.findOne({
    $or: [
      { host: hostUser._id },
      { owner: hostUser._id },
      ...(hostUser.userId ? [{ 'hostInfo.displayId': String(hostUser.userId) }] : []),
    ],
  }).sort({ updatedAt: -1 });

  if (!room) {
    return responses.notFound(res, 'Room not found');
  }

  // Also resolve alternate ID (Mongo _id vs numeric userId) so removal always works
  const removeIds = new Set<string>([rawTarget]);
  const orConds: any[] = [];
  if (mongoose.Types.ObjectId.isValid(rawTarget)) orConds.push({ _id: rawTarget });
  const numId = Number(rawTarget);
  if (!isNaN(numId) && numId > 0) orConds.push({ userId: numId });
  if (orConds.length > 0) {
    const matchedUser = await User.findOne({ $or: orConds }).select('_id userId').lean();
    if (matchedUser) {
      removeIds.add(matchedUser._id.toString());
      if (matchedUser.userId) removeIds.add(String(matchedUser.userId));
    }
  }

  room.roomAdmins = (room.roomAdmins || []).filter((a) => !removeIds.has(String(a.userId)));
  await room.save();

  const socketService = (global as any).socketService;
  if (socketService) {
    socketService.broadcastToRoom(room.roomId, 'room-admins-updated', {
      roomId: room.roomId,
      admins: room.roomAdmins,
    });
  }

  const roomPartners = await enrichRoomPartnersList(room.roomAdmins);

  return responses.ok(res, 'Room partner removed successfully', {
    roomPartners,
    roomPartnerCount: roomPartners.length,
  });
});

/**
 * HOST CENTER: Full Work Details with Filter Ranges (7d | 30d | 1y | lifetime | custom)
 * GET /api/auth/host/work-details?range=7d|30d|1y|lifetime|custom&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 */
export const getHostWorkDetails = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const rangeParam = String(req.query.range || '7d').toLowerCase();
  const customStartParam = String(req.query.startDate || '').trim();
  const customEndParam = String(req.query.endDate || '').trim();

  const user = await User.findById(userId)
    .select('_id userId createdAt agencyJoinDate hostMetrics')
    .lean();
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];

  // Parse requested range bounds
  let startDateObj = new Date(now);
  startDateObj.setHours(0, 0, 0, 0);
  let endDateObj = new Date(now);
  endDateObj.setHours(23, 59, 59, 999);
  let effectiveRange = rangeParam;

  const rawWorkLogs: Record<string, any> =
    (user as any).hostMetrics?.dailyWorkLogs && typeof (user as any).hostMetrics.dailyWorkLogs === 'object'
      ? { ...(user as any).hostMetrics.dailyWorkLogs }
      : {};

  if (rangeParam === '7d') {
    startDateObj.setDate(startDateObj.getDate() - 6);
  } else if (rangeParam === '30d') {
    startDateObj.setDate(startDateObj.getDate() - 29);
  } else if (rangeParam === '1y' || rangeParam === 'year') {
    effectiveRange = '1y';
    startDateObj.setDate(startDateObj.getDate() - 364);
  } else if (rangeParam === 'lifetime') {
    const earliestCandidates: Date[] = [];
    if (user.agencyJoinDate) earliestCandidates.push(new Date(user.agencyJoinDate));
    if ((user as any).createdAt) earliestCandidates.push(new Date((user as any).createdAt));
    for (const k of Object.keys(rawWorkLogs)) {
      const parsed = new Date(`${k}T00:00:00.000Z`);
      if (!isNaN(parsed.getTime())) earliestCandidates.push(parsed);
    }
    const earliestTx = await WalletTransaction.findOne({
      userId: user._id,
      transactionType: { $in: ['gift_receive', 'bonus', 'earning'] },
    })
      .sort({ createdAt: 1 })
      .select('createdAt')
      .lean();
    if (earliestTx?.createdAt) earliestCandidates.push(new Date(earliestTx.createdAt));

    if (earliestCandidates.length > 0) {
      startDateObj = new Date(Math.min(...earliestCandidates.map((d) => d.getTime())));
    }
    startDateObj.setHours(0, 0, 0, 0);
  } else if (rangeParam === 'custom' && customStartParam && customEndParam) {
    const parsedStart = new Date(`${customStartParam}T00:00:00.000Z`);
    const parsedEnd = new Date(`${customEndParam}T23:59:59.999Z`);
    if (isNaN(parsedStart.getTime()) || isNaN(parsedEnd.getTime())) {
      return responses.badRequest(res, 'Invalid custom date format. Use YYYY-MM-DD.');
    }
    if (parsedStart > parsedEnd) {
      startDateObj = new Date(parsedEnd);
      startDateObj.setHours(0, 0, 0, 0);
      endDateObj = new Date(parsedStart);
      endDateObj.setHours(23, 59, 59, 999);
    } else {
      startDateObj = parsedStart;
      endDateObj = parsedEnd;
    }
  } else {
    effectiveRange = '7d';
    startDateObj.setDate(startDateObj.getDate() - 6);
  }

  const startDateStr = startDateObj.toISOString().split('T')[0];
  const endDateStr = endDateObj.toISOString().split('T')[0];

  // Include active ongoing mic / video live session for today if today is in range
  let activeOngoingMicMins = 0;
  let activeOngoingLiveMins = 0;
  if (todayStr >= startDateStr && todayStr <= endDateStr) {
    const hostRoom = await Room.findOne({
      $or: [
        { host: user._id },
        { owner: user._id },
        ...(user.userId ? [{ 'hostInfo.displayId': String(user.userId) }] : []),
      ],
    })
      .sort({ updatedAt: -1 })
      .select('seats isLive startedAt')
      .lean();

    if (hostRoom) {
      if (hostRoom.isLive && hostRoom.startedAt) {
        const diff = Math.round((Date.now() - new Date(hostRoom.startedAt).getTime()) / 60000);
        if (diff > 0 && diff <= 960) activeOngoingLiveMins = diff;
      }
      const mySeat = (hostRoom.seats || []).find(
        (s: any) =>
          !s.isEmpty &&
          s.userId &&
          (s.userId.toString() === user._id.toString() || (user.userId && s.userId.toString() === String(user.userId))) &&
          s.joinedAt
      );
      if (mySeat?.joinedAt) {
        const diff = Math.round((Date.now() - new Date(mySeat.joinedAt).getTime()) / 60000);
        if (diff > 0 && diff <= 960) activeOngoingMicMins = diff;
      }
    }
  }

  // Aggregate real WalletTransactions across selected range
  const txAgg = await WalletTransaction.aggregate([
    {
      $match: {
        userId: user._id,
        transactionType: { $in: ['gift_receive', 'bonus', 'earning'] },
        createdAt: { $gte: startDateObj, $lte: endDateObj },
      },
    },
    {
      $group: {
        _id: {
          date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          type: '$transactionType',
        },
        totalAmount: { $sum: '$amount' },
      },
    },
  ]);

  const txMap: Record<string, { giftIncome: number; dailyTaskReward: number; idolTaskReward: number }> = {};
  for (const row of txAgg) {
    const d = row._id?.date;
    const t = row._id?.type;
    const amt = Number(row.totalAmount) || 0;
    if (!d) continue;
    if (!txMap[d]) txMap[d] = { giftIncome: 0, dailyTaskReward: 0, idolTaskReward: 0 };
    if (t === 'gift_receive') txMap[d].giftIncome += amt;
    else if (t === 'bonus') txMap[d].dailyTaskReward += amt;
    else if (t === 'earning') txMap[d].idolTaskReward += amt;
  }

  const totalCalendarDays = Math.max(
    1,
    Math.floor((endDateObj.getTime() - startDateObj.getTime()) / (1000 * 60 * 60 * 24)) + 1
  );

  // Build date keys: full continuous days if <= 62 days (7d, 30d, short custom); otherwise all active dates + today
  const dateKeySet = new Set<string>();
  if (totalCalendarDays <= 62) {
    for (let i = 0; i < totalCalendarDays; i++) {
      const d = new Date(endDateObj);
      d.setDate(endDateObj.getDate() - i);
      dateKeySet.add(d.toISOString().split('T')[0]);
    }
  } else {
    for (const dKey of Object.keys(txMap)) {
      if (dKey >= startDateStr && dKey <= endDateStr) dateKeySet.add(dKey);
    }
    for (const dKey of Object.keys(rawWorkLogs)) {
      if (dKey >= startDateStr && dKey <= endDateStr) dateKeySet.add(dKey);
    }
    if (todayStr >= startDateStr && todayStr <= endDateStr) {
      dateKeySet.add(todayStr);
    }
  }

  const sortedDates = Array.from(dateKeySet).sort((a, b) => b.localeCompare(a));

  let totalMicMinutes = 0;
  let totalLiveMinutes = 0;
  let validDays = 0;
  let totalGiftIncome = 0;
  let totalDailyTaskReward = 0;
  let totalIdolTaskReward = 0;

  const rows = sortedDates.map((dKey) => {
    const wl = rawWorkLogs[dKey] || { micMinutes: 0, liveMinutes: 0 };
    const inc = txMap[dKey] || { giftIncome: 0, dailyTaskReward: 0, idolTaskReward: 0 };
    const micMinutes = (Number(wl.micMinutes) || 0) + (dKey === todayStr ? activeOngoingMicMins : 0);
    const liveMinutes = (Number(wl.liveMinutes) || 0) + (dKey === todayStr ? activeOngoingLiveMins : 0);
    const totalMinutes = micMinutes + liveMinutes;

    totalMicMinutes += micMinutes;
    totalLiveMinutes += liveMinutes;
    if (totalMinutes > 0) validDays += 1;
    totalGiftIncome += inc.giftIncome;
    totalDailyTaskReward += inc.dailyTaskReward;
    totalIdolTaskReward += inc.idolTaskReward;

    return {
      date: dKey,
      micMinutes,
      liveMinutes,
      totalMinutes,
      giftIncome: inc.giftIncome,
      dailyTaskReward: inc.dailyTaskReward,
      idolTaskReward: inc.idolTaskReward,
      totalEarnings: inc.giftIncome + inc.dailyTaskReward + inc.idolTaskReward,
    };
  });

  const totalMinutes = totalMicMinutes + totalLiveMinutes;

  return responses.ok(res, 'Host work details retrieved successfully', {
    range: effectiveRange,
    startDate: startDateStr,
    endDate: endDateStr,
    summary: {
      totalMicMinutes,
      totalLiveMinutes,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      validDays,
      totalGiftIncome,
      totalDailyTaskReward,
      totalIdolTaskReward,
      totalEarnings: totalGiftIncome + totalDailyTaskReward + totalIdolTaskReward,
    },
    rows,
  });
});

/**
 * HOST CENTER: Detailed Daily Rewards, Transactions & Violations Breakdown
 * GET /api/auth/host/daily-details?date=YYYY-MM-DD
 */
export const getHostDailyDetails = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const dateParam = String(req.query.date || new Date().toISOString().split('T')[0]).trim();
  const parsedDay = new Date(`${dateParam}T00:00:00.000Z`);
  if (isNaN(parsedDay.getTime())) {
    return responses.badRequest(res, 'Invalid date format. Expected YYYY-MM-DD');
  }

  const dayStart = new Date(`${dateParam}T00:00:00.000Z`);
  const dayEnd = new Date(`${dateParam}T23:59:59.999Z`);

  const user = await User.findById(userId)
    .select('_id userId hostMetrics')
    .lean();
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const hostRoom = await Room.findOne({
    $or: [
      { host: user._id },
      { owner: user._id },
      ...(user.userId ? [{ 'hostInfo.displayId': String(user.userId) }] : []),
    ],
  })
    .sort({ updatedAt: -1 })
    .select('roomId seats isLive startedAt')
    .lean();

  const violationTargetIds: string[] = [user._id.toString()];
  if (user.userId) violationTargetIds.push(String(user.userId));
  if (hostRoom?.roomId) violationTargetIds.push(String(hostRoom.roomId));

  const [txs, dayViolations, allActiveViolations] = await Promise.all([
    WalletTransaction.find({
      userId: user._id,
      transactionType: { $in: ['gift_receive', 'bonus', 'earning'] },
      createdAt: { $gte: dayStart, $lte: dayEnd },
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    Report.find({
      reportedId: { $in: violationTargetIds },
      status: { $ne: 'dismissed' },
      createdAt: { $gte: dayStart, $lte: dayEnd },
    })
      .sort({ createdAt: -1 })
      .lean(),
    Report.find({
      reportedId: { $in: violationTargetIds },
      status: { $ne: 'dismissed' },
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
  ]);

  const giftTransactions: any[] = [];
  const taskTransactions: any[] = [];
  const idolTransactions: any[] = [];
  let giftIncome = 0;
  let dailyTaskReward = 0;
  let idolTaskReward = 0;

  for (const tx of txs as any[]) {
    const amt = Number(tx.amount) || 0;
    const item = {
      id: tx._id?.toString(),
      title: tx.title || tx.description || tx.transactionType,
      amount: amt,
      senderName: tx.metadata?.senderName || '',
      giftName: tx.metadata?.giftName || '',
      quantity: tx.metadata?.quantity || 1,
      taskKey: tx.metadata?.taskKey || '',
      createdAt: tx.createdAt,
    };
    if (tx.transactionType === 'gift_receive') {
      giftIncome += amt;
      giftTransactions.push(item);
    } else if (tx.transactionType === 'bonus') {
      dailyTaskReward += amt;
      taskTransactions.push(item);
    } else if (tx.transactionType === 'earning') {
      idolTaskReward += amt;
      idolTransactions.push(item);
    }
  }

  const todayStr = new Date().toISOString().split('T')[0];
  const rawWorkLog = (user as any).hostMetrics?.dailyWorkLogs?.[dateParam] || { micMinutes: 0, liveMinutes: 0 };
  let micMinutes = Number(rawWorkLog.micMinutes) || 0;
  let liveMinutes = Number(rawWorkLog.liveMinutes) || 0;

  if (dateParam === todayStr && hostRoom) {
    if (hostRoom.isLive && hostRoom.startedAt) {
      const diff = Math.round((Date.now() - new Date(hostRoom.startedAt).getTime()) / 60000);
      if (diff > 0 && diff <= 960) liveMinutes += diff;
    }
    const mySeat = (hostRoom.seats || []).find(
      (s: any) =>
        !s.isEmpty &&
        s.userId &&
        (s.userId.toString() === user._id.toString() || (user.userId && s.userId.toString() === String(user.userId))) &&
        s.joinedAt
    );
    if (mySeat?.joinedAt) {
      const diff = Math.round((Date.now() - new Date(mySeat.joinedAt).getTime()) / 60000);
      if (diff > 0 && diff <= 960) micMinutes += diff;
    }
  }

  const mapViolation = (v: any) => ({
    id: v._id?.toString(),
    reportType: v.reportType,
    reason: v.reason,
    description: v.description || '',
    actionTaken: v.actionTaken || 'Under Review',
    status: v.status,
    date: v.createdAt ? new Date(v.createdAt).toISOString().split('T')[0] : dateParam,
    createdAt: v.createdAt,
  });

  return responses.ok(res, 'Host daily details retrieved successfully', {
    date: dateParam,
    summary: {
      giftIncome,
      dailyTaskReward,
      idolTaskReward,
      totalBeans: giftIncome + dailyTaskReward + idolTaskReward,
      micMinutes,
      liveMinutes,
      violationCount: dayViolations.length,
      totalViolationCount: allActiveViolations.length,
    },
    giftTransactions,
    taskTransactions,
    idolTransactions,
    dayViolations: dayViolations.map(mapViolation),
    allViolations: allActiveViolations.map(mapViolation),
  });
});

/**
 * HOST CENTER: Full Top Supporters / Gifters Leaderboard
 * GET /api/auth/host/top-supporters?range=all|30d|7d|today
 */
export const getHostTopSupporters = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const rangeParam = String(req.query.range || 'all').toLowerCase();

  const user = await User.findById(userId).select('_id userId').lean();
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const matchQuery: any = {
    userId: user._id,
    transactionType: 'gift_receive',
  };

  const now = new Date();
  if (rangeParam === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    matchQuery.createdAt = { $gte: start };
  } else if (rangeParam === '7d') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);
    matchQuery.createdAt = { $gte: start };
  } else if (rangeParam === '30d') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 29);
    matchQuery.createdAt = { $gte: start };
  }

  const gifterAgg = await WalletTransaction.aggregate([
    { $match: matchQuery },
    {
      $group: {
        _id: '$metadata.senderId',
        senderName: { $first: '$metadata.senderName' },
        totalAmount: { $sum: '$amount' },
        giftCount: { $sum: 1 },
        lastGiftAt: { $max: '$createdAt' },
      },
    },
    { $sort: { totalAmount: -1 } },
    { $limit: 100 },
  ]);

  let totalDiamonds = 0;
  const supporters = await Promise.all(
    gifterAgg.map(async (g, idx) => {
      totalDiamonds += Number(g.totalAmount) || 0;
      let senderUser: any = null;
      const rawSenderId = g._id ? String(g._id).trim() : '';

      if (rawSenderId) {
        const orConds: any[] = [];
        if (mongoose.Types.ObjectId.isValid(rawSenderId)) {
          orConds.push({ _id: rawSenderId });
        }
        const numId = Number(rawSenderId);
        if (!isNaN(numId) && numId > 0) {
          orConds.push({ userId: numId });
        }
        orConds.push({ username: rawSenderId });
        senderUser = await User.findOne({ $or: orConds })
          .select('_id userId avatar username fullName gender equippedFrame level')
          .lean();
      } else if (g.senderName) {
        senderUser = await User.findOne({
          $or: [{ username: g.senderName }, { fullName: g.senderName }],
        })
          .select('_id userId avatar username fullName gender equippedFrame level')
          .lean();
      }

      return {
        rank: idx + 1,
        id: senderUser?._id?.toString() || rawSenderId || '',
        userId: senderUser?.userId ? String(senderUser.userId) : rawSenderId || '',
        username: senderUser?.username || '',
        name: senderUser?.fullName || senderUser?.username || g.senderName || 'Top Fan',
        avatar: senderUser?.avatar || '',
        equippedFrame: senderUser?.equippedFrame || null,
        gender: senderUser?.gender || 'Male',
        level: senderUser?.level || 1,
        totalBeans: Number(g.totalAmount) || 0,
        giftCount: Number(g.giftCount) || 0,
        lastGiftAt: g.lastGiftAt ? new Date(g.lastGiftAt).toISOString().split('T')[0] : null,
      };
    })
  );

  return responses.ok(res, 'Host top supporters retrieved successfully', {
    range: rangeParam,
    totalSupporters: supporters.length,
    totalDiamonds,
    supporters,
  });
});

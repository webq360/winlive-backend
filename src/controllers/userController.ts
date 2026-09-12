import { Request, Response } from 'express';
import { User } from '../models/User';
import { responses } from '../utils/response';

/**
 * Get all users with pagination, search, and filtering
 */
export const getUsers = async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit as string) || 10));
    const search = (req.query.search as string || '').trim();
    const status = req.query.status as string;
    const vipStatus = req.query.vipStatus as string;
    const sortBy = (req.query.sortBy as string) || 'createdAt';
    const order = req.query.order === 'asc' ? 1 : -1;

    const filter: any = {};

    // Status filter
    if (status && status !== 'all') {
      filter.status = status;
    }

    // VIP filter
    if (vipStatus && vipStatus !== 'all') {
      filter.vipStatus = vipStatus;
    }

    // Search query
    if (search) {
      const searchRegex = new RegExp(search, 'i');
      const isNumeric = !isNaN(Number(search));

      if (isNumeric) {
        filter.$or = [
          { userId: Number(search) },
          { username: searchRegex },
          { email: searchRegex },
          { fullName: searchRegex },
          { phone: searchRegex },
        ];
      } else {
        filter.$or = [
          { username: searchRegex },
          { email: searchRegex },
          { fullName: searchRegex },
          { phone: searchRegex },
        ];
      }
    }

    // Auto-lift expired suspensions before querying
    await User.updateMany(
      {
        status: 'suspended',
        suspendedUntil: { $exists: true, $ne: null, $lte: new Date() },
      },
      {
        $set: { status: 'active', suspendedUntil: null, suspensionReason: null },
      }
    );

    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find(filter)
        .sort({ [sortBy]: order })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;

    return responses.ok(
      res,
      'Users retrieved successfully',
      {
        users: users.map((u: any) => ({
          id: u._id.toString(),
          _id: u._id.toString(),
          userId: u.userId,
          username: u.username,
          fullName: u.fullName || u.username,
          email: u.email,
          phone: u.phone || 'N/A',
          gender: u.gender || 'Not specified',
          country: u.country || 'Bangladesh',
          dateOfBirth: u.dateOfBirth || null,
          age: u.age || null,
          avatar: u.avatar || null,
          level: u.level || 1,
          coins: u.coins || 0,
          beans: u.beans || 0,
          followers: u.followers || 0,
          following: u.following || 0,
          vipStatus: u.vipStatus || 'none',
          status: u.status || 'active',
          suspendedUntil: u.suspendedUntil || null,
          suspensionReason: u.suspensionReason || null,
          isEmailVerified: u.isEmailVerified || false,
          isPhoneVerified: u.isPhoneVerified || false,
          joinedDate: u.joinedDate || u.createdAt || new Date(),
          lastActive: u.lastActive || u.updatedAt || new Date(),
        })),
        pagination: {
          total,
          page,
          limit,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      }
    );
  } catch (error: any) {
    console.error('Error fetching users:', error);
    return responses.serverError(res, error.message || 'Failed to fetch users');
  }
};

/**
 * Get single user by ID
 */
export const getUserById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user: any = await User.findById(id).lean();

    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    return responses.ok(res, 'User details retrieved', {
      id: user._id.toString(),
      _id: user._id.toString(),
      userId: user.userId,
      username: user.username,
      fullName: user.fullName || user.username,
      email: user.email,
      phone: user.phone || 'N/A',
      gender: user.gender || 'Not specified',
      country: user.country || 'Bangladesh',
      avatar: user.avatar || null,
      level: user.level || 1,
      coins: user.coins || 0,
      beans: user.beans || 0,
      followers: user.followers || 0,
      following: user.following || 0,
      vipStatus: user.vipStatus || 'none',
      status: user.status || 'active',
      isEmailVerified: user.isEmailVerified || false,
      isPhoneVerified: user.isPhoneVerified || false,
      joinedDate: user.joinedDate || user.createdAt,
      lastActive: user.lastActive || user.updatedAt,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to fetch user');
  }
};

/**
 * Create a new user (Admin)
 */
export const createUser = async (req: Request, res: Response) => {
  try {
    const {
      username,
      email,
      password,
      fullName,
      phone,
      level,
      coins,
      beans,
      vipStatus,
      status,
      country,
      gender,
      dateOfBirth,
      avatar,
    } = req.body;

    if (!email || !password) {
      return responses.badRequest(res, 'Email and password are required');
    }

    const cleanEmail = email.toLowerCase().trim();

    // Auto-generate username if not provided
    let finalUsername = username ? username.trim() : '';
    if (!finalUsername) {
      const rawBase = (fullName || cleanEmail.split('@')[0] || 'user')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 18);
      const base = rawBase.length >= 3 ? rawBase : 'user';
      finalUsername = `${base}_${Math.floor(1000 + Math.random() * 9000)}`;
    }

    // Check existing
    const existing = await User.findOne({
      $or: [{ email: cleanEmail }, { username: finalUsername }],
    });

    if (existing) {
      return responses.badRequest(
        res,
        existing.email === cleanEmail
          ? 'A user with this email address already exists'
          : 'A user with this username already exists'
      );
    }

    // Calculate age from dateOfBirth if provided
    let parsedDob: Date | undefined;
    let calculatedAge: number | undefined;

    if (dateOfBirth) {
      parsedDob = new Date(dateOfBirth);
      if (!isNaN(parsedDob.getTime())) {
        const today = new Date();
        calculatedAge = today.getFullYear() - parsedDob.getFullYear();
        const monthDiff = today.getMonth() - parsedDob.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsedDob.getDate())) {
          calculatedAge--;
        }
      }
    }

    // Find highest numeric userId starting from 110000 (matching mobile app registration)
    const lastUser = await User.findOne({ userId: { $exists: true, $ne: null } })
      .sort({ userId: -1 })
      .select('userId');
    let nextUserId = 110000;
    if (lastUser && lastUser.userId && lastUser.userId >= 110000) {
      nextUserId = lastUser.userId + 1;
    }

    const newUser = new User({
      userId: nextUserId,
      username: finalUsername,
      email: cleanEmail,
      password,
      fullName: fullName || finalUsername,
      phone: phone || undefined,
      gender: gender || 'Male',
      country: country || 'Bangladesh',
      dateOfBirth: parsedDob || null,
      age: calculatedAge || null,
      avatar: avatar || null,
      level: Number(level) || 1,
      coins: Number(coins) || 0,
      beans: Number(beans) || 0,
      vipStatus: vipStatus || 'none',
      status: status || 'active',
      joinedDate: new Date(),
      lastActive: new Date(),
      isEmailVerified: true,
      isPhoneVerified: !!phone,
    });

    await newUser.save();

    return responses.created(res, 'User created successfully', {
      id: newUser._id.toString(),
      _id: newUser._id.toString(),
      userId: newUser.userId,
      username: newUser.username,
      fullName: newUser.fullName,
      email: newUser.email,
      phone: newUser.phone,
      gender: newUser.gender,
      country: newUser.country,
      dateOfBirth: newUser.dateOfBirth,
      age: newUser.age,
      level: newUser.level,
      coins: newUser.coins,
      beans: newUser.beans,
      vipStatus: newUser.vipStatus,
      status: newUser.status,
    });
  } catch (error: any) {
    console.error('Error creating user:', error);
    return responses.serverError(res, error.message || 'Failed to create user');
  }
};

/**
 * Update user details
 */
export const updateUser = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      username,
      fullName,
      email,
      phone,
      gender,
      country,
      dateOfBirth,
      level,
      coins,
      beans,
      vipStatus,
      status,
      password,
    } = req.body;

    const user = await User.findById(id);
    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    if (username) user.username = username.trim();
    if (fullName) user.fullName = fullName.trim();
    if (email) user.email = email.toLowerCase().trim();
    if (phone !== undefined) user.phone = phone;
    if (gender) user.gender = gender;
    if (country) user.country = country;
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
    }
    if (level !== undefined) user.level = Number(level);
    if (coins !== undefined) user.coins = Number(coins);
    if (beans !== undefined) user.beans = Number(beans);
    if (vipStatus) user.vipStatus = vipStatus;
    if (status) user.status = status;
    if (password) user.password = password;

    await user.save();

    return responses.ok(res, 'User updated successfully', {
      id: user._id.toString(),
      _id: user._id.toString(),
      userId: user.userId,
      username: user.username,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      gender: user.gender,
      country: user.country,
      dateOfBirth: user.dateOfBirth,
      age: user.age,
      level: user.level,
      coins: user.coins,
      beans: user.beans,
      vipStatus: user.vipStatus,
      status: user.status,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to update user');
  }
};

/**
 * Update user status (active, suspended, banned)
 */
export const updateUserStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status, suspendedUntil, suspensionReason } = req.body;

    if (!['active', 'inactive', 'suspended', 'banned'].includes(status)) {
      return responses.badRequest(res, 'Invalid status value');
    }

    const updateData: any = { status };
    if (status === 'suspended') {
      if (suspendedUntil) {
        const parsedDate = new Date(suspendedUntil);
        updateData.suspendedUntil = !isNaN(parsedDate.getTime()) ? parsedDate : null;
      } else {
        updateData.suspendedUntil = null;
      }
      updateData.suspensionReason = suspensionReason ? String(suspensionReason).trim() : null;
    } else {
      updateData.suspendedUntil = null;
      updateData.suspensionReason = null;
    }

    const user = await User.findByIdAndUpdate(
      id,
      updateData,
      { new: true }
    );

    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    return responses.ok(res, `User status changed to ${status}`, {
      id: user._id.toString(),
      status: user.status,
      suspendedUntil: user.suspendedUntil,
      suspensionReason: user.suspensionReason,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to update status');
  }
};

/**
 * Add / Deduct coins for user
 */
export const updateUserCoins = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { amount, action } = req.body; // action: 'add' | 'deduct'

    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return responses.badRequest(res, 'Amount must be a positive number');
    }

    const user = await User.findById(id);
    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    if (action === 'deduct') {
      user.coins = Math.max(0, (user.coins || 0) - numAmount);
    } else {
      user.coins = (user.coins || 0) + numAmount;
    }

    await user.save();

    return responses.ok(
      res,
      `Coins ${action === 'deduct' ? 'deducted' : 'added'} successfully`,
      {
        id: user._id.toString(),
        coins: user.coins,
      }
    );
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to adjust coins');
  }
};

/**
 * Delete user
 */
export const deleteUser = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = await User.findByIdAndDelete(id);

    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    return responses.ok(res, 'User deleted successfully');
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to delete user');
  }
};

/**
 * Get all hosts for Admin Dashboard (/users/hosts)
 */
export const getAdminHosts = async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit as string) || 10));
    const search = (req.query.search as string || '').trim();
    const status = req.query.status as string;
    const agencyFilter = (req.query.agency as string || '').trim();

    const filter: any = {};

    // Filter hosts
    const isExplicitAll = req.query.allUsers === 'true';
    if (!isExplicitAll) {
      filter.$or = [
        { isVerifiedHost: true },
        { hostApplicationStatus: 'approved' },
        { agencyJoinStatus: { $in: ['approved', 'pending'] } },
        { agencyCode: { $exists: true, $nin: [null, ''] } },
      ];
    }

    // Status filter
    if (status && status !== 'all') {
      filter.status = status;
    }

    // Agency filter
    if (agencyFilter && agencyFilter !== 'all') {
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { agencyCode: new RegExp(agencyFilter, 'i') },
          { agencyName: new RegExp(agencyFilter, 'i') },
        ],
      });
    }

    // Search query
    if (search) {
      const searchRegex = new RegExp(search, 'i');
      const isNumeric = !isNaN(Number(search));

      const searchConditions: any[] = [
        { username: searchRegex },
        { fullName: searchRegex },
        { email: searchRegex },
        { agencyName: searchRegex },
        { agencyCode: searchRegex },
      ];

      if (isNumeric) {
        searchConditions.push({ userId: Number(search) });
      }

      filter.$and = filter.$and || [];
      filter.$and.push({ $or: searchConditions });
    }

    const skip = (page - 1) * limit;

    let [hosts, total] = await Promise.all([
      User.find(filter)
        .sort({ updatedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    // Fallback: If no dedicated hosts exist yet, return active users so admin can manage them as hosts
    if (total === 0 && !search && (!status || status === 'all')) {
      const fallbackFilter: any = {};
      [hosts, total] = await Promise.all([
        User.find(fallbackFilter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        User.countDocuments(fallbackFilter),
      ]);
    }

    const totalPages = Math.ceil(total / limit) || 1;

    const mappedHosts = hosts.map((u: any) => {
      const hostName = u.fullName || u.username || 'WinLive Host';
      const partyRoomName = u.hostMetrics?.roomName || `${hostName}'s Party Room`;
      const agencyName = u.agencyName || (u.agencyCode ? `Agency ${u.agencyCode}` : 'Independent');

      return {
        id: u._id.toString(),
        _id: u._id.toString(),
        userId: u.userId || 10000,
        username: u.username,
        fullName: hostName,
        name: hostName,
        avatar: u.avatar || null,
        email: u.email,
        phone: u.phone || 'N/A',
        agencyName: agencyName,
        agencyCode: u.agencyCode || 'N/A',
        partyRoomName: partyRoomName,
        giftIncome: u.beans || u.hostMetrics?.giftIncome7Days || 0,
        totalEarnings: u.coins || u.beans || 0,
        status: u.status || 'active',
        agencyJoinStatus: u.agencyJoinStatus || 'none',
        isVerifiedHost: u.isVerifiedHost || false,
        country: u.country || 'Bangladesh',
        joinedDate: u.agencyJoinDate || u.joinedDate || u.createdAt,
        lastActive: u.lastActive || u.updatedAt,
      };
    });

    return responses.ok(res, 'Hosts retrieved successfully', {
      hosts: mappedHosts,
      pagination: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to fetch hosts');
  }
};

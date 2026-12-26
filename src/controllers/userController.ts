import mongoose from 'mongoose';
import { Request, Response } from 'express';
import { User } from '../models/User';
import { Room } from '../models/Room';
import { Report } from '../models/Report';
import { Agency } from '../models/Agency';
import { VipMember } from '../models/VipMember';
import { responses } from '../utils/response';
import { calculateLevelFromExp } from '../utils/levelHelper';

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

    // Search query (escaped against regex injection)
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(escapedSearch, 'i');
      const isNumeric = !isNaN(Number(search));

      if (isNumeric) {
        filter.$or = [
          { userId: Number(search) },
          { username: searchRegex },
          { fullName: searchRegex },
        ];
      } else {
        filter.$or = [
          { username: searchRegex },
          { fullName: searchRegex },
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

    const requesterRole = (req as any).user?.role;
    const isAdminRequester = requesterRole === 'admin' || requesterRole === 'superadmin';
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
          ...(isAdminRequester
            ? {
                email: u.email,
                phone: u.phone || 'N/A',
                dateOfBirth: u.dateOfBirth || null,
                coins: u.coins || 0,
                beans: u.beans || 0,
                suspendedUntil: u.suspendedUntil || null,
                suspensionReason: u.suspensionReason || null,
                isEmailVerified: u.isEmailVerified || false,
                isPhoneVerified: u.isPhoneVerified || false,
              }
            : {}),
          gender: u.gender || 'Not specified',
          country: u.country || 'Bangladesh',
          age: u.age || null,
          avatar: u.avatar || null,
          level: u.level || 1,
          followers: u.followers || 0,
          following: u.following || 0,
          vipStatus: u.vipStatus || 'none',
          status: u.status || 'active',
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
 * Get single user by ID / userId / username
 */
export const getUserById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    let user: any = null;

    if (mongoose.Types.ObjectId.isValid(id)) {
      user = await User.findById(id).lean();
    }
    if (!user && !isNaN(Number(id))) {
      user = await User.findOne({ userId: Number(id) }).lean();
    }
    if (!user) {
      user = await User.findOne({ username: id }).lean();
    }
    if (req.query.view === 'live-feed') {
      if (!user) return responses.notFound(res, 'User not found');
      const [wealth, vip] = await Promise.all([
        calculateLevelFromExp(user.wealthExp || 0, 'wealth'),
        VipMember.findOne({ userId: user._id, status: 'active', expiryDate: { $gte: new Date() } }).sort({ expiryDate: -1 }).select('packageName packageImage').lean(),
      ]);
      return responses.ok(res, 'Live feed profile', {
        avatar: user.avatar,
        gender: user.gender,
        country: user.country,
        equippedFrame: user.equippedFrame,
        richLevel: wealth.levelNumber,
        levelBadge: wealth.levelNumber > 0 ? wealth.currentLevel?.image || null : null,
        equippedSpecialBadge: user.equippedSpecialBadge || null,
        vipBadge: vip ? { name: vip.packageName, image: vip.packageImage || null } : null,
        isVerifiedHost: user.isVerifiedHost === true || user.verificationStatus === 'verified',
        isHost: user.isHost === true || user.hostApplicationStatus === 'approved' || user.agencyJoinStatus === 'approved',
        isAgencyOwner: user.isAgencyOwner === true,
        isCoinSeller: user.isCoinSeller === true || user.coinSellerStatus === 'approved',
        isBD: user.isBD === true || user.bdStatus === 'approved',
        isBDM: user.isBDM === true || user.bdmStatus === 'approved',
      });
    }
    if (!user && (id.startsWith('live_') || id.startsWith('room_'))) {
      try {
        const room = await Room.findOne({ roomId: id }).lean();
        if (room) {
          const hostId = room.host || room.owner;
          if (hostId) {
            user = await User.findById(hostId).lean();
          }
        }
      } catch (_) {}
    }
    if (!user) {
      try {
        const hostRoom = await Room.findOne({
          $or: [
            { host: id },
            { owner: id },
            { 'seats.userId': String(id) },
          ],
        }).lean();
        if (hostRoom && hostRoom.hostInfo) {
          const hInfo = hostRoom.hostInfo as any;
          user = {
            _id: id,
            userId: 110099,
            username: hInfo.username || hInfo.name || 'Host',
            fullName: hInfo.name || 'Host',
            avatar: hInfo.avatar || '',
            coverImage: '',
            bio: 'Live Streamer',
            followers: [],
            following: [],
            coins: 1000,
            diamonds: 0,
            level: hInfo.level || 1,
            isHost: true,
            isVerifiedHost: true,
            isVerified: true,
          };
        }
      } catch (_) {}
    }

    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    // Check if user has an active voice room
    let activeRoom: any = null;
    try {
      activeRoom = await Room.findOne({
        $or: [
          { host: user._id },
          { 'hostInfo.displayId': String(user.userId) },
          { roomId: `room_${user.userId}` },
        ],
        status: 'active',
      }).lean();
    } catch (err) {
      console.warn('Could not query active room:', err);
    }

    const rawUserId = user.userId || 5299148;
    const displayName = user.fullName || user.username || 'User';
    const avatarUrl = user.avatar || user.coverImage || '';
    const coverUrl = user.coverImage || user.avatar || '';

    // Query dynamic top 3 coin contributors from database
    let topContributors: any[] = [];
    try {
      const topUsers = await User.find({ _id: { $ne: user._id } })
        .sort({ coins: -1, level: -1 })
        .limit(3)
        .select('username fullName avatar coins userId')
        .lean();

      const crownIcons = ['👑', '🥈', '🥉'];
      const crownColors = ['#FFD700', '#C0C0C0', '#CD7F32'];

      if (topUsers && topUsers.length > 0) {
        topContributors = topUsers.map((u: any, idx: number) => {
          const coinVal = u.coins || 0;
          const formattedCoins = coinVal >= 1000
            ? `${(coinVal / 1000).toFixed(1)}K Coins`
            : `${coinVal} Coins`;
          return {
            rank: idx + 1,
            userId: String(u.userId || u._id),
            name: u.fullName || u.username || `User ${u.userId || idx + 1}`,
            avatar: u.avatar || '',
            amount: formattedCoins,
            crown: crownIcons[idx] || '👑',
            crownColor: crownColors[idx] || '#FFD700',
          };
        });
      }
    } catch (err) {
      console.warn('Error querying top contributors:', err);
    }

    const defaultMedals = [
      { id: '1m', name: '1 Million', label: '1M', color: '#FFD54F', subColor: '#FFA000' },
      { id: '50k', name: '50k Club', label: '50', subText: '50k', color: '#90CAF9', subColor: '#1976D2' },
      { id: '100twd', name: '100 TWD', label: '100', subText: '100 TWD', color: '#E040FB', subColor: '#7B1FA2' },
      { id: 'awaz', name: 'Awaz 1M', label: 'Awaz', subText: '1M', color: '#7C4DFF', subColor: '#311B92' },
      { id: '100k', name: '100k Club', label: '100', subText: '100k', color: '#64FFDA', subColor: '#00BFA5' },
    ];

    let richLv = user.richLevel ?? Math.floor((user.level || 1) / 2);
    let charmLv = user.charmLevel ?? (user.level || 1);
    let wealthProg = 0;
    let charmProg = 0;

    try {
      const wealthCalc = await calculateLevelFromExp(user.wealthExp || 0, 'wealth');
      const charmCalc = await calculateLevelFromExp(user.charmExp || 0, 'charm');
      richLv = wealthCalc.levelNumber;
      charmLv = charmCalc.levelNumber;
      wealthProg = wealthCalc.progress;
      charmProg = charmCalc.progress;

      if (user.richLevel !== richLv || user.charmLevel !== charmLv) {
        user.richLevel = richLv;
        user.charmLevel = charmLv;
        await user.save();
      }
    } catch (_) {}

    // Dynamic mutual friends count & unique follower/following count
    const uniqueFollowers = (user.followersList && Array.isArray(user.followersList))
      ? Array.from(new Set<string>(user.followersList.map(String)))
      : [];
    const uniqueFollowing = (user.followingList && Array.isArray(user.followingList))
      ? Array.from(new Set<string>(user.followingList.map(String)))
      : [];
    const followingSet = new Set(uniqueFollowing);
    const mutualFriendsCount = uniqueFollowers.filter((id: string) => followingSet.has(id)).length;

    // Track profile visitors if visitorId is provided and different from profile user
    const visitorId = (req.query.visitorId as string) || (req as any).user?.id || (req as any).user?._id;
    if (visitorId && user._id && visitorId.toString() !== user._id.toString() && visitorId.toString() !== String(user.userId)) {
      try {
        const vIdStr = visitorId.toString();
        await User.findByIdAndUpdate(user._id, {
          $inc: { visitors: 1 },
          $pull: { visitorsList: { userId: vIdStr } },
        });
        await User.findByIdAndUpdate(user._id, {
          $push: {
            visitorsList: {
              $each: [{ userId: vIdStr, visitedAt: new Date() }],
              $position: 0,
              $slice: 100,
            },
          },
        });
        user.visitors = (user.visitors || 0) + 1;
      } catch (_) {}
    }

    // Check if requester is following this user
    let isRequesterFollowing = false;
    const currentRequesterId = (req.query.currentUserId as string) || (req.query.visitorId as string) || (req as any).user?.id || (req as any).user?._id;
    if (currentRequesterId) {
      try {
        const requesterUser = await User.findOne({
          $or: [
            mongoose.Types.ObjectId.isValid(currentRequesterId) ? { _id: currentRequesterId } : null,
            { userId: !isNaN(Number(currentRequesterId)) ? Number(currentRequesterId) : -1 },
            { username: currentRequesterId },
          ].filter(Boolean) as any[],
        });
        if (requesterUser && requesterUser.followingList) {
          const targetId = user._id.toString();
          const targetUserIdStr = user.userId !== undefined ? user.userId.toString() : '';
          isRequesterFollowing = requesterUser.followingList.includes(targetId) ||
            (targetUserIdStr !== '' && requesterUser.followingList.includes(targetUserIdStr));
        }
      } catch (_) {}
    }

    return responses.ok(res, 'User details retrieved', {
      id: user._id.toString(),
      _id: user._id.toString(),
      userId: user.userId || rawUserId,
      username: user.username,
      fullName: displayName,
      email: user.email,
      phone: user.phone || 'N/A',
      gender: user.gender || 'Male',
      country: user.country || 'Bangladesh',
      dateOfBirth: user.dateOfBirth ? new Date(user.dateOfBirth).toISOString().split('T')[0] : null,
      age: user.age || null,
      bio: user.bio || '',
      avatar: avatarUrl,
      coverImage: coverUrl,
      level: user.level || 1,
      richLevel: richLv,
      charmLevel: charmLv,
      wealthLevel: richLv,
      wealthProgress: wealthProg,
      charmProgress: charmProg,
      wealthExp: user.wealthExp || 0,
      charmExp: user.charmExp || 0,
      monthlySend: user.monthlySend || (user.coins ? `${(user.coins / 1000).toFixed(0)}K` : '0'),
      monthlyReceived: user.monthlyReceived || (user.beans ? `${(user.beans / 1000).toFixed(1)}K` : '0'),
      coins: user.coins || 0,
      beans: user.beans || 0,
      followers: uniqueFollowers.length,
      following: uniqueFollowing.length,
      isFollowing: isRequesterFollowing,
      followingList: user.followingList || [],
      friends: mutualFriendsCount,
      visited: user.visited || 0,
      visitors: user.visitors || 0,
      vipStatus: user.vipStatus || 'none',
      isVerifiedHost: user.isVerifiedHost || user.verificationStatus === 'verified' || false,
      equippedFrame: user.equippedFrame || null,
      equippedSpecialBadge: user.equippedSpecialBadge || null,
      agencyName: user.agencyName || null,
      agencyCode: user.agencyCode || null,
      status: user.status || 'active',
      isEmailVerified: user.isEmailVerified || false,
      isPhoneVerified: user.isPhoneVerified || false,
      joinedDate: user.joinedDate || user.createdAt,
      lastActive: user.lastActive || user.updatedAt,
      topContributors: topContributors,
      medals: defaultMedals,
      roomInfo: activeRoom ? {
        roomId: activeRoom.roomId,
        title: activeRoom.title,
        category: activeRoom.category || 'PARTY',
        seats: `${activeRoom.seats?.filter((s: any) => !s.isEmpty)?.length || 8}/9`,
        listeners: activeRoom.listenersCount ? `${activeRoom.listenersCount}` : '1.4K',
      } : {
        roomId: `room_${rawUserId}`,
        title: `${displayName}'s Audio Party 🎙️✨`,
        category: 'PARTY',
        seats: '8/9',
        listeners: '1.4K',
      },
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
 * Remove / Delete Host status from user (Admin Host management)
 * Reverts host to normal user without deleting the user account
 */
export const deleteAdminHost = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(id) ? { _id: id } : null,
        { userId: !isNaN(Number(id)) ? Number(id) : -1 },
        { username: id },
      ].filter(Boolean) as any[],
    });

    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    const previousAgencyCode = user.agencyCode;
    const wasApproved = user.agencyJoinStatus === 'approved';

    // Revert host statuses back to normal user (leaves agency)
    user.isHost = false;
    user.hostApplicationStatus = 'none';
    user.hostStatus = undefined;
    user.isVerifiedHost = false;
    user.verificationStatus = 'unverified';
    user.verifiedDate = undefined;
    user.agencyJoinStatus = 'none';
    user.agencyCode = undefined;
    user.agencyName = undefined;
    user.agencyLogo = undefined;
    user.agencyJoinDate = undefined;
    user.hostApplicationData = undefined;

    await user.save();

    // If host was in an agency, update agency's host count
    if (wasApproved && previousAgencyCode) {
      try {
        const remainingHosts = await User.countDocuments({
          agencyCode: previousAgencyCode,
          agencyJoinStatus: 'approved',
          _id: { $ne: user._id },
        });
        await Agency.updateOne(
          { agencyCode: previousAgencyCode },
          { $set: { totalHosts: remainingHosts } }
        );
      } catch (err) {
        console.warn('Failed to update agency totalHosts:', err);
      }
    }

    return responses.ok(res, 'Host removed successfully. User reverted to normal user.', {
      user: {
        id: user._id.toString(),
        userId: user.userId,
        isVerifiedHost: user.isVerifiedHost,
        isHost: user.isHost,
        agencyJoinStatus: user.agencyJoinStatus,
      },
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to remove host');
  }
};

/** Search non-host users that can be assigned to the host program by an admin. */
export const getAdminHostCandidates = async (req: Request, res: Response) => {
  try {
    const search = String(req.query.search || '').trim();
    if (search.length < 2) {
      return responses.ok(res, 'Enter at least two characters to search users', { users: [] });
    }

    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchRegex = new RegExp(escapedSearch, 'i');
    const query: any = {
      $and: [
        { $nor: [{ isHost: true }, { hostApplicationStatus: 'approved' }, { agencyJoinStatus: 'approved' }] },
        {
          $or: [
            { username: searchRegex },
            { fullName: searchRegex },
            { email: searchRegex },
            { userDisplayId: searchRegex },
            ...(!Number.isNaN(Number(search)) ? [{ userId: Number(search) }] : []),
          ],
        },
      ],
    };
    const users = await User.find(query)
      .select('_id userId userDisplayId username fullName avatar email country status')
      .sort({ createdAt: -1 })
      .limit(12)
      .lean();

    return responses.ok(res, 'Host candidates retrieved', {
      users: users.map((user: any) => ({
        id: user._id.toString(),
        userId: user.userId,
        userDisplayId: user.userDisplayId,
        username: user.username,
        fullName: user.fullName || user.username,
        avatar: user.avatar || null,
        email: user.email || '',
        country: user.country || '',
        status: user.status || 'active',
      })),
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to search host candidates');
  }
};

/** Assign any existing user to the host program and enable the verified-host badge. */
export const assignAdminHost = async (req: Request, res: Response) => {
  try {
    const identifier = String(req.body?.userId || req.body?.id || '').trim();
    if (!identifier) return responses.badRequest(res, 'Select a user to assign as host.');

    let user: any = null;
    if (mongoose.Types.ObjectId.isValid(identifier)) user = await User.findById(identifier);
    if (!user && !Number.isNaN(Number(identifier))) user = await User.findOne({ userId: Number(identifier) });
    if (!user) user = await User.findOne({ username: identifier });
    if (!user) return responses.notFound(res, 'User not found');
    if (user.isHost || user.hostApplicationStatus === 'approved' || user.agencyJoinStatus === 'approved') {
      return responses.badRequest(res, 'This user is already assigned as a host.');
    }

    const agencyCode = typeof req.body?.agencyCode === 'string' ? req.body.agencyCode.trim().toUpperCase() : '';
    if (!agencyCode) return responses.badRequest(res, 'Select an approved agency for this host.');
    const agency = await Agency.findOne({ agencyCode, status: 'approved' });
    if (!agency) return responses.badRequest(res, 'The selected agency is not approved or no longer available.');

    const roomName = typeof req.body?.roomName === 'string' ? req.body.roomName.trim() : '';
    if (roomName.length > 80) return responses.badRequest(res, 'Party room name cannot exceed 80 characters.');
    user.isHost = true;
    user.hostStatus = 'active';
    user.hostApplicationStatus = 'approved';
    user.agencyCode = agency.agencyCode;
    user.agencyName = agency.agencyName;
    user.agencyLogo = agency.logo || undefined;
    user.agencyJoinStatus = 'approved';
    user.agencyJoinDate = new Date();
    user.isVerifiedHost = true;
    user.verificationStatus = 'verified';
    user.verifiedDate = user.verifiedDate || new Date();
    user.verifiedRealName = user.verifiedRealName || user.fullName || user.username;
    user.verificationRejectReason = undefined;
    if (roomName) user.hostMetrics = { ...(user.hostMetrics || {}), roomName };
    await user.save();

    const agencyHostCount = await User.countDocuments({ agencyCode: agency.agencyCode, agencyJoinStatus: 'approved' });
    await Agency.updateOne({ _id: agency._id }, { $set: { totalHosts: agencyHostCount } });

    return responses.ok(res, 'User assigned as host successfully', {
      id: user._id.toString(),
      userId: user.userId,
      isHost: user.isHost,
      hostStatus: user.hostStatus,
      hostApplicationStatus: user.hostApplicationStatus,
      agencyCode: user.agencyCode,
      agencyName: user.agencyName,
      agencyJoinStatus: user.agencyJoinStatus,
      isVerifiedHost: user.isVerifiedHost,
      verificationStatus: user.verificationStatus,
      verifiedDate: user.verifiedDate,
      partyRoomName: user.hostMetrics?.roomName || `${user.fullName || user.username}'s Party Room`,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to assign host');
  }
};

/** Update host access and optional party room name. */
export const updateAdminHost = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(id) ? { _id: id } : null,
        { userId: !Number.isNaN(Number(id)) ? Number(id) : -1 },
        { username: id },
      ].filter(Boolean) as any[],
    });
    if (!user) return responses.notFound(res, 'User not found');

    const hostStatus = req.body?.hostStatus;
    if (hostStatus !== undefined && !['active', 'inactive'].includes(hostStatus)) {
      return responses.badRequest(res, 'Host access must be active or inactive.');
    }
    if (typeof req.body?.roomName === 'string' && req.body.roomName.trim().length > 80) {
      return responses.badRequest(res, 'Party room name cannot exceed 80 characters.');
    }

    const previousAgencyCode = user.agencyCode;
    const wasApprovedInAgency = user.agencyJoinStatus === 'approved';
    let targetAgency: any = null;
    if (typeof req.body?.agencyCode === 'string' && req.body.agencyCode.trim()) {
      targetAgency = await Agency.findOne({ agencyCode: req.body.agencyCode.trim().toUpperCase(), status: 'approved' });
      if (!targetAgency) return responses.badRequest(res, 'The selected agency is not approved or no longer available.');
    }

    if (hostStatus === 'active' && !targetAgency) {
      if (!user.agencyCode) return responses.badRequest(res, 'Select an approved agency before activating this host.');
      targetAgency = await Agency.findOne({ agencyCode: user.agencyCode, status: 'approved' });
      if (!targetAgency) return responses.badRequest(res, 'Select an approved agency before activating this host.');
    }

    user.isHost = hostStatus ? hostStatus === 'active' : user.isHost === true;
    user.hostStatus = hostStatus || user.hostStatus || (user.isHost ? 'active' : 'inactive');
    user.hostApplicationStatus = 'approved';
    if (targetAgency) {
      user.agencyCode = targetAgency.agencyCode;
      user.agencyName = targetAgency.agencyName;
      user.agencyLogo = targetAgency.logo || undefined;
      user.agencyJoinStatus = user.isHost ? 'approved' : 'none';
      user.agencyJoinDate = user.agencyJoinDate || new Date();
    } else if (!user.isHost && user.agencyJoinStatus === 'approved') {
      user.agencyJoinStatus = 'none';
    }
    if (user.isHost) {
      user.isVerifiedHost = true;
      user.verificationStatus = 'verified';
      user.verifiedDate = user.verifiedDate || new Date();
      user.verifiedRealName = user.verifiedRealName || user.fullName || user.username;
      user.verificationRejectReason = undefined;
    } else {
      user.isVerifiedHost = false;
      user.verificationStatus = 'unverified';
      user.verifiedDate = undefined;
    }
    if (typeof req.body?.roomName === 'string') {
      user.hostMetrics = { ...(user.hostMetrics || {}), roomName: req.body.roomName.trim() };
    }
    await user.save();

    const agencyCodesToRefresh = new Set<string>();
    if (wasApprovedInAgency && previousAgencyCode) agencyCodesToRefresh.add(previousAgencyCode);
    if (user.agencyJoinStatus === 'approved' && user.agencyCode) agencyCodesToRefresh.add(user.agencyCode);
    await Promise.all([...agencyCodesToRefresh].map(async (agencyCode) => {
      const totalHosts = await User.countDocuments({ agencyCode, agencyJoinStatus: 'approved' });
      await Agency.updateOne({ agencyCode }, { $set: { totalHosts } });
    }));

    return responses.ok(res, 'Host details updated successfully', {
      id: user._id.toString(),
      userId: user.userId,
      isHost: user.isHost,
      hostStatus: user.hostStatus,
      isVerifiedHost: user.isVerifiedHost,
      verificationStatus: user.verificationStatus,
      agencyCode: user.agencyCode,
      agencyName: user.agencyName,
      agencyJoinStatus: user.agencyJoinStatus,
      partyRoomName: user.hostMetrics?.roomName || `${user.fullName || user.username}'s Party Room`,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to update host');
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
        isHost: u.isHost === true,
        hostStatus: u.hostStatus || (u.isHost ? 'active' : 'inactive'),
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

/**
 * Toggle follow user
 */
export const toggleFollowUser = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isFollowing, currentUserId } = req.body;
    const effectiveCurrentUserId = currentUserId || (req as any).user?.id || (req as any).user?._id;

    let targetUser: any = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      targetUser = await User.findById(id);
    }
    if (!targetUser && !isNaN(Number(id))) {
      targetUser = await User.findOne({ userId: Number(id) });
    }
    if (!targetUser) {
      targetUser = await User.findOne({ username: id });
    }

    if (!targetUser) {
      return responses.notFound(res, 'User not found');
    }

    const targetId = targetUser._id.toString();
    const targetUserIdStr = targetUser.userId !== undefined ? targetUser.userId.toString() : '';

    if (!targetUser.followersList) targetUser.followersList = [];
    if (!targetUser.followingList) targetUser.followingList = [];

    // Find the current follower user
    let followerUser: any = null;
    if (effectiveCurrentUserId) {
      followerUser = await User.findOne({
        $or: [
          mongoose.Types.ObjectId.isValid(effectiveCurrentUserId) ? { _id: effectiveCurrentUserId } : null,
          { userId: !isNaN(Number(effectiveCurrentUserId)) ? Number(effectiveCurrentUserId) : -1 },
          { username: effectiveCurrentUserId },
        ].filter(Boolean) as any[],
      });
    }

    const followerId = followerUser ? followerUser._id.toString() : (effectiveCurrentUserId ? effectiveCurrentUserId.toString() : null);
    const followerUserIdStr = followerUser && followerUser.userId !== undefined ? followerUser.userId.toString() : '';

    if (followerUser) {
      if (!followerUser.followersList) followerUser.followersList = [];
      if (!followerUser.followingList) followerUser.followingList = [];
    }

    // Determine if follower currently follows target
    const alreadyFollowing = typeof isFollowing === 'boolean'
      ? isFollowing
      : (followerUser
          ? (followerUser.followingList.includes(targetId) || (targetUserIdStr && followerUser.followingList.includes(targetUserIdStr)))
          : (followerId ? targetUser.followersList.includes(followerId) : false));

    const newFollowingState = !alreadyFollowing;

    if (newFollowingState) {
      // Follow action: add canonical targetId to follower's followingList
      if (followerUser) {
        if (!followerUser.followingList.includes(targetId)) {
          followerUser.followingList.push(targetId);
        }
      }
      // Add canonical followerId to target's followersList
      if (followerId && !targetUser.followersList.includes(followerId)) {
        targetUser.followersList.push(followerId);
      }
    } else {
      // Unfollow action: remove target from follower's followingList
      if (followerUser) {
        followerUser.followingList = followerUser.followingList.filter(
          (fid: string) => fid !== targetId && fid !== targetUserIdStr
        );
      }
      // Remove follower from target's followersList
      if (followerId) {
        targetUser.followersList = targetUser.followersList.filter(
          (fid: string) => fid !== followerId && fid !== followerUserIdStr && fid !== effectiveCurrentUserId?.toString()
        );
      }
    }

    // Deduplicate lists before saving counts
    targetUser.followersList = Array.from(new Set(targetUser.followersList));
    targetUser.followingList = Array.from(new Set(targetUser.followingList));
    targetUser.followers = targetUser.followersList.length;
    targetUser.following = targetUser.followingList.length;

    // Helper to calculate mutual friends: user A follows user B AND user B follows user A
    // Both user A and user B must be in each other's followingList / followersList
    const calcMutualFriends = (u: any) => {
      if (!u.followingList || !u.followersList) return 0;
      const followingSet = new Set(u.followingList);
      return u.followersList.filter((fid: string) => followingSet.has(fid)).length;
    };

    targetUser.friends = calcMutualFriends(targetUser);
    await targetUser.save();

    let myFriendsCount = 0;
    let myFollowingCount = 0;
    if (followerUser) {
      followerUser.followersList = Array.from(new Set(followerUser.followersList));
      followerUser.followingList = Array.from(new Set(followerUser.followingList));
      followerUser.followers = followerUser.followersList.length;
      followerUser.following = followerUser.followingList.length;
      followerUser.friends = calcMutualFriends(followerUser);
      await followerUser.save();
      myFriendsCount = followerUser.friends;
      myFollowingCount = followerUser.following;
    }

    return responses.ok(res, newFollowingState ? 'Followed successfully' : 'Unfollowed successfully', {
      isFollowing: newFollowingState,
      followersCount: targetUser.followers,
      followingCount: targetUser.following,
      friendsCount: targetUser.friends,
      myFriendsCount,
      myFollowingCount,
      userId: targetUser.userId,
      followingList: followerUser ? followerUser.followingList : [],
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to toggle follow status');
  }
};

/**
 * Get user social relations (followers, following, friends, visitors)
 */
export const getUserRelations = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const type = ((req.query.type as string) || 'followers').toLowerCase(); // 'followers' | 'following' | 'friends' | 'visitors'
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 30));
    const skip = (page - 1) * limit;

    // 1. Identify target profile user
    let targetUser: any = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      targetUser = await User.findById(id).lean();
    }
    if (!targetUser && !isNaN(Number(id))) {
      targetUser = await User.findOne({ userId: Number(id) }).lean();
    }
    if (!targetUser) {
      targetUser = await User.findOne({ username: id }).lean();
    }
    if (!targetUser) {
      return responses.notFound(res, 'Target user not found');
    }

    // 2. Identify requester user (to compute isFollowing / isFriend relative to viewer)
    const currentRequesterId = (req.query.currentUserId as string) || (req as any).user?.id || (req as any).user?._id;
    let requesterUser: any = null;
    if (currentRequesterId) {
      if (mongoose.Types.ObjectId.isValid(currentRequesterId)) {
        requesterUser = await User.findById(currentRequesterId).lean();
      }
      if (!requesterUser && !isNaN(Number(currentRequesterId))) {
        requesterUser = await User.findOne({ userId: Number(currentRequesterId) }).lean();
      }
      if (!requesterUser) {
        requesterUser = await User.findOne({ username: currentRequesterId }).lean();
      }
    }

    const requesterFollowingSet = new Set<string>(
      (requesterUser?.followingList || []).map((x: any) => x.toString())
    );
    const requesterIdStr = requesterUser ? requesterUser._id.toString() : '';
    const requesterUserIdNumStr = requesterUser && requesterUser.userId !== undefined ? requesterUser.userId.toString() : '';

    const targetFollowingList: string[] = (targetUser.followingList || []).map((x: any) => x.toString());
    const targetFollowersList: string[] = (targetUser.followersList || []).map((x: any) => x.toString());
    const targetVisitorsList: Array<{ userId: string; visitedAt: Date }> = targetUser.visitorsList || [];

    let targetIdsToFetch: string[] = [];
    const visitorTimestampMap: Record<string, Date> = {};

    if (type === 'following') {
      targetIdsToFetch = targetFollowingList;
    } else if (type === 'followers') {
      targetIdsToFetch = targetFollowersList;
    } else if (type === 'friends') {
      // Mutual follow: targetUser follows them AND they follow targetUser
      const followerSet = new Set(targetFollowersList);
      targetIdsToFetch = targetFollowingList.filter((fId) => followerSet.has(fId));
      if (targetIdsToFetch.length === 0 && targetFollowingList.length > 0) {
        // Fallback: check database directly for mutual follows
        const mutualUsers = await User.find({
          $or: [
            { _id: { $in: targetFollowingList.filter((fId: string) => mongoose.Types.ObjectId.isValid(fId)) } },
            { userId: { $in: targetFollowingList.map(Number).filter((n: number) => !isNaN(n)) } },
          ],
          followingList: { $in: [targetUser._id.toString(), String(targetUser.userId)] },
        }).select('_id').lean();
        targetIdsToFetch = mutualUsers.map((m: any) => m._id.toString());
      }
    } else if (type === 'visitors') {
      for (const item of targetVisitorsList) {
        if (item.userId) {
          const idStr = item.userId.toString();
          targetIdsToFetch.push(idStr);
          if (!visitorTimestampMap[idStr]) {
            visitorTimestampMap[idStr] = item.visitedAt || new Date();
          }
        }
      }
    }

    // Deduplicate IDs
    const uniqueIds = Array.from(new Set(targetIdsToFetch));

    if (uniqueIds.length === 0) {
      return responses.ok(res, 'Relations fetched successfully', {
        type,
        total: 0,
        page,
        limit,
        hasMore: false,
        users: [],
      });
    }

    // Query matched users from DB to verify existence and deduplicate by real _id
    const idQueries: any[] = [];
    for (const rawId of uniqueIds) {
      if (mongoose.Types.ObjectId.isValid(rawId)) {
        idQueries.push({ _id: rawId });
      }
      if (!isNaN(Number(rawId))) {
        idQueries.push({ userId: Number(rawId) });
      }
      idQueries.push({ username: rawId });
    }

    const fetchedUsers = await User.find({ $or: idQueries })
      .select('_id userId username fullName avatar bio gender age country richLevel charmLevel wealthExp charmExp equippedFrame followers following followingList')
      .lean();

    // Map fetched users by their identifier for fast lookup
    const userMap: Record<string, any> = {};
    for (const u of fetchedUsers) {
      userMap[u._id.toString()] = u;
      if (u.userId !== undefined) {
        userMap[u.userId.toString()] = u;
      }
      userMap[u.username] = u;
    }

    // Preserve the original ordering of uniqueIds and deduplicate by real user _id
    const allOrderedUsers: any[] = [];
    const addedDbIds = new Set<string>();

    for (const idStr of uniqueIds) {
      const u = userMap[idStr];
      if (u && !addedDbIds.has(u._id.toString())) {
        addedDbIds.add(u._id.toString());
        allOrderedUsers.push(u);
      }
    }

    const total = allOrderedUsers.length;
    const paginatedRawUsers = allOrderedUsers.slice(skip, skip + limit);

    const orderedUsers: any[] = [];
    for (const u of paginatedRawUsers) {
      const uIdStr = u._id.toString();
      const uUserIdStr = u.userId !== undefined ? u.userId.toString() : '';

      // Check relationship to requester
      const isFollowing = requesterFollowingSet.has(uIdStr) || (uUserIdStr !== '' && requesterFollowingSet.has(uUserIdStr));
      const isFollowedBy = (u.followingList || []).some((fid: string) => fid === requesterIdStr || (requesterUserIdNumStr !== '' && fid === requesterUserIdNumStr));
      const isFriend = isFollowing && isFollowedBy;

      // Frame URL normalization
      let frameUrl: string | null = null;
      if (u.equippedFrame) {
        if (typeof u.equippedFrame === 'string') {
          frameUrl = u.equippedFrame;
        } else if (typeof u.equippedFrame === 'object') {
          frameUrl = u.equippedFrame.image || u.equippedFrame.previewUrl || null;
        }
      }

      orderedUsers.push({
        id: u._id.toString(),
        _id: u._id.toString(),
        userId: u.userId,
        username: u.username,
        fullName: u.fullName || u.username,
        avatar: u.avatar || null,
        gender: u.gender || 'Male',
        age: u.age || 20,
        country: u.country || 'Bangladesh',
        bio: u.bio || '',
        richLevel: u.richLevel || 1,
        charmLevel: u.charmLevel || 1,
        wealthExp: u.wealthExp || 0,
        charmExp: u.charmExp || 0,
        equippedFrameUrl: frameUrl,
        followersCount: u.followers || 0,
        followingCount: u.following || 0,
        isFollowing,
        isFriend,
        visitedAt: visitorTimestampMap[uIdStr] || visitorTimestampMap[uUserIdStr] || null,
      });
    }

    return responses.ok(res, 'Relations fetched successfully', {
      type,
      total,
      page,
      limit,
      hasMore: skip + paginatedRawUsers.length < total,
      users: orderedUsers,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to fetch user relations');
  }
};

/**
 * Get user top contributors
 */
export const getUserContributors = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    let targetUser: any = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      targetUser = await User.findById(id).lean();
    }
    if (!targetUser && !isNaN(Number(id))) {
      targetUser = await User.findOne({ userId: Number(id) }).lean();
    }

    const excludeId = targetUser?._id;
    const topUsers = await User.find(excludeId ? { _id: { $ne: excludeId } } : {})
      .sort({ coins: -1, level: -1 })
      .limit(3)
      .select('username fullName avatar coins userId')
      .lean();

    const crownIcons = ['👑', '🥈', '🥉'];
    const crownColors = ['#FFD700', '#C0C0C0', '#CD7F32'];

    let contributors: any[] = [];
    if (topUsers && topUsers.length > 0) {
      contributors = topUsers.map((u: any, idx: number) => {
        const coinVal = u.coins || 0;
        const formattedCoins = coinVal >= 1000
          ? `${(coinVal / 1000).toFixed(1)}K Coins`
          : `${coinVal} Coins`;
        return {
          rank: idx + 1,
          userId: String(u.userId || u._id),
          name: u.fullName || u.username || `User ${u.userId || idx + 1}`,
          avatar: u.avatar || '',
          amount: formattedCoins,
          crown: crownIcons[idx] || '👑',
          crownColor: crownColors[idx] || '#FFD700',
        };
      });
    }

    return responses.ok(res, 'User contributors retrieved', {
      contributors,
      targetUserId: id,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to fetch contributors');
  }
};

/**
 * Toggle block/unblock status for a target user
 * POST /api/users/:id/block
 */
export const toggleBlockUser = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const authUser = (req as any).user;
    const effectiveCurrentUserId =
      authUser?.userId || authUser?.id || authUser?._id || req.body.currentUserId;
    const { currentlyBlocked } = req.body;

    const targetUserIdStr = id.toString();

    // Resolve target user if exists
    const targetUser = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(targetUserIdStr) ? { _id: targetUserIdStr } : null,
        { userId: !isNaN(Number(targetUserIdStr)) ? Number(targetUserIdStr) : -1 },
        { username: targetUserIdStr },
      ].filter(Boolean) as any[],
    });

    const targetIds = Array.from(
      new Set(
        [
          targetUserIdStr,
          targetUser?._id?.toString(),
          targetUser?.userId !== undefined ? targetUser.userId.toString() : null,
        ].filter(Boolean) as string[]
      )
    );

    let isBlocked = currentlyBlocked !== undefined ? !currentlyBlocked : true;
    let blockerUser: any = null;

    if (effectiveCurrentUserId) {
      blockerUser = await User.findOne({
        $or: [
          mongoose.Types.ObjectId.isValid(effectiveCurrentUserId) ? { _id: effectiveCurrentUserId } : null,
          { userId: !isNaN(Number(effectiveCurrentUserId)) ? Number(effectiveCurrentUserId) : -1 },
          { username: effectiveCurrentUserId },
        ].filter(Boolean) as any[],
      });

      if (blockerUser) {
        if (!blockerUser.blockedUsers) {
          blockerUser.blockedUsers = [];
        }

        const isCurrentlyBlocked = blockerUser.blockedUsers.some((blockedId: string) =>
          targetIds.includes(blockedId)
        );

        if (isCurrentlyBlocked) {
          // Unblock
          blockerUser.blockedUsers = blockerUser.blockedUsers.filter(
            (blockedId: string) => !targetIds.includes(blockedId)
          );
          isBlocked = false;
        } else {
          // Block - store primary identifier
          const canonicalId = targetUser?._id?.toString() || targetUserIdStr;
          blockerUser.blockedUsers.push(canonicalId);
          if (targetUser?.userId && !blockerUser.blockedUsers.includes(targetUser.userId.toString())) {
            blockerUser.blockedUsers.push(targetUser.userId.toString());
          }
          isBlocked = true;
        }

        await blockerUser.save();
      }
    }

    return responses.ok(
      res,
      isBlocked ? 'User blocked successfully' : 'User unblocked successfully',
      {
        isBlocked,
        targetUserId: targetUserIdStr,
        blockedUsers: blockerUser?.blockedUsers || [],
      }
    );
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to toggle block status');
  }
};

/**
 * Check if a target user is blocked
 * GET /api/users/:id/block-status
 */
export const checkBlockStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const effectiveCurrentUserId =
      (req.query.currentUserId as string) || (req as any).user?.id || (req as any).user?._id;

    const targetUserIdStr = id.toString();

    // Resolve target user if exists
    const targetUser = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(targetUserIdStr) ? { _id: targetUserIdStr } : null,
        { userId: !isNaN(Number(targetUserIdStr)) ? Number(targetUserIdStr) : -1 },
        { username: targetUserIdStr },
      ].filter(Boolean) as any[],
    });

    const targetIds = Array.from(
      new Set(
        [
          targetUserIdStr,
          targetUser?._id?.toString(),
          targetUser?.userId !== undefined ? targetUser.userId.toString() : null,
        ].filter(Boolean) as string[]
      )
    );

    let isBlocked = false;
    if (effectiveCurrentUserId) {
      const blockerUser = await User.findOne({
        $or: [
          mongoose.Types.ObjectId.isValid(effectiveCurrentUserId) ? { _id: effectiveCurrentUserId } : null,
          { userId: !isNaN(Number(effectiveCurrentUserId)) ? Number(effectiveCurrentUserId) : -1 },
          { username: effectiveCurrentUserId },
        ].filter(Boolean) as any[],
      });

      if (blockerUser && blockerUser.blockedUsers) {
        isBlocked = blockerUser.blockedUsers.some((blockedId: string) =>
          targetIds.includes(blockedId)
        );
      }
    }

    return responses.ok(res, 'Block status retrieved', {
      isBlocked,
      targetUserId: targetUserIdStr,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to check block status');
  }
};

/**
 * Get authenticated user's full blocked users (blacklist) with profile info
 * GET /api/users/me/blocked
 */
export const getMyBlockedUsers = async (req: Request, res: Response) => {
  try {
    const authUser = (req as any).user;
    const currentUserId = authUser?.userId || authUser?.id || authUser?._id;
    if (!currentUserId) {
      return responses.unauthorized(res, 'Authentication required');
    }

    const me = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(currentUserId) ? { _id: currentUserId } : null,
        { userId: !isNaN(Number(currentUserId)) ? Number(currentUserId) : -1 },
      ].filter(Boolean) as any[],
    }).select('blockedUsers');

    const rawBlockedIds = Array.isArray(me?.blockedUsers)
      ? me!.blockedUsers.map((x: any) => x?.toString().trim()).filter(Boolean)
      : [];

    if (rawBlockedIds.length === 0) {
      return responses.ok(res, 'Blocked users retrieved', { users: [], total: 0 });
    }

    const objectIds = rawBlockedIds.filter((v: string) => mongoose.Types.ObjectId.isValid(v));
    const numericIds = rawBlockedIds
      .map((v: string) => Number(v))
      .filter((n: number) => !Number.isNaN(n) && n >= 0);

    const matchedUsers = await User.find({
      $or: [
        objectIds.length > 0 ? { _id: { $in: objectIds } } : null,
        numericIds.length > 0 ? { userId: { $in: numericIds } } : null,
        { username: { $in: rawBlockedIds } },
      ].filter(Boolean) as any[],
    })
      .select('_id userId username fullName avatar gender country vipStatus wealthLevel charmLevel equippedFrame')
      .lean();

    const uniqueById = new Map<string, any>();
    for (const u of matchedUsers) {
      const uid = u._id.toString();
      if (!uniqueById.has(uid)) {
        uniqueById.set(uid, {
          ...u,
          id: uid,
        });
      }
    }

    const users = Array.from(uniqueById.values());
    return responses.ok(res, 'Blocked users retrieved', {
      users,
      total: users.length,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to fetch blocked users');
  }
};

/**
 * Submit user report
 * POST /api/users/:id/report
 */
export const submitUserReport = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { reason, description, reporterId, reporterName } = req.body;
    const effectiveReporterId = reporterId || (req as any).user?.id || (req as any).user?._id;

    if (!reason) {
      return responses.badRequest(res, 'Report reason is required');
    }

    const targetUserIdStr = id.toString();
    const targetUser = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(targetUserIdStr) ? { _id: targetUserIdStr } : null,
        { userId: !isNaN(Number(targetUserIdStr)) ? Number(targetUserIdStr) : -1 },
        { username: targetUserIdStr },
      ].filter(Boolean) as any[],
    });

    const report = new Report({
      reporterId: effectiveReporterId || null,
      reporterName: reporterName || (req as any).user?.name || (req as any).user?.username || 'Anonymous User',
      reportedUserId: targetUser?._id?.toString() || targetUserIdStr,
      targetUserId: targetUser?.userId ? targetUser.userId.toString() : targetUserIdStr,
      targetUserName: targetUser?.fullName || targetUser?.username || 'User',
      reason: reason.trim(),
      description: description ? description.trim() : '',
      status: 'pending',
    });

    await report.save();

    return responses.created(res, 'Report submitted successfully. Our moderation team will review it.', {
      id: report._id.toString(),
      reportId: report._id.toString(),
      reason: report.reason,
      status: report.status,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to submit report');
  }
};

/**
 * Get User Room & App Preferences
 */
export const getUserPreferences = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(id) ? { _id: id } : null,
        { userId: !isNaN(Number(id)) ? Number(id) : -1 },
        { username: id },
      ].filter(Boolean) as any[],
    }).select('preferences');
    if (!user) return responses.notFound(res, 'User not found');
    if (String(user._id) !== String((req as any).user?.id)) return responses.forbidden(res, 'Access denied');

    const defaultPrefs = {
      voiceOn: true,
      gameEntry: true,
      entryEffect: true,
      entryEffectSound: true,
      giftEffects: true,
      luckyGiftSound: true,
      notificationSound: true,
      language: 'English',
    };

    return responses.ok(res, 'User preferences retrieved', {
      preferences: { ...defaultPrefs, ...user.toObject().preferences },
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to fetch preferences');
  }
};

/**
 * Update User Room & App Preferences
 */
export const updateUserPreferences = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(id) ? { _id: id } : null,
        { userId: !isNaN(Number(id)) ? Number(id) : -1 },
        { username: id },
      ].filter(Boolean) as any[],
    });

    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    if (String(user._id) !== String((req as any).user?.id)) return responses.forbidden(res, 'Access denied');

    const changes: Record<string, boolean | string> = {};
    if (typeof req.body.entryEffect === 'boolean' &&
        typeof req.body.showOwnEntryEffect !== 'boolean' &&
        user.preferences?.showOwnEntryEffect == null) {
      await User.updateOne(
        { _id: user._id, 'preferences.showOwnEntryEffect': null },
        { $set: { 'preferences.showOwnEntryEffect': user.preferences?.entryEffect ?? true } },
      );
    }
    for (const key of ['voiceOn', 'gameEntry', 'entryEffect', 'showOwnEntryEffect', 'entryEffectSound',
      'giftEffects', 'luckyGiftSound', 'notificationSound']) {
      if (typeof req.body[key] === 'boolean') changes['preferences.' + key] = req.body[key];
    }
    if (typeof req.body.language === 'string' && req.body.language.trim()) {
      changes['preferences.language'] = req.body.language.trim();
    }
    const updated = Object.keys(changes).length
      ? await User.findByIdAndUpdate(user._id, { $set: changes }, { new: true }).select('preferences')
      : user;
    if (!updated) return responses.notFound(res, 'User not found');

    return responses.ok(res, 'Preferences updated successfully', {
      preferences: updated.preferences,
    });
  } catch (error: any) {
    return responses.serverError(res, error.message || 'Failed to update preferences');
  }
};

/**
 * Change user password (Admin endpoint)
 * POST /api/users/:id/change-password
 */
export const changeUserPassword = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { newPassword, confirmPassword } = req.body;

    // Validation
    if (!newPassword || !confirmPassword) {
      return responses.badRequest(res, 'New password and confirmation are required');
    }

    if (newPassword.length < 6) {
      return responses.badRequest(res, 'Password must be at least 6 characters long');
    }

    if (newPassword !== confirmPassword) {
      return responses.badRequest(res, 'Passwords do not match');
    }

    // Find user
    const user = await User.findOne({
      $or: [
        mongoose.Types.ObjectId.isValid(id) ? { _id: id } : null,
        { userId: !isNaN(Number(id)) ? Number(id) : -1 },
        { username: id },
      ].filter(Boolean) as any[],
    });

    if (!user) {
      return responses.notFound(res, 'User not found');
    }

    // Update password
    user.password = newPassword;
    await user.save();

    return responses.ok(res, 'Password changed successfully', {
      id: user._id.toString(),
      userId: user.userId,
      username: user.username,
      email: user.email,
      message: `Password for ${user.username} has been updated`,
    });
  } catch (error: any) {
    console.error('Error changing user password:', error);
    return responses.serverError(res, error.message || 'Failed to change password');
  }
};


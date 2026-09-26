import { Request, Response } from 'express';
import { BDM } from '../models/BDM';
import BD from '../models/BD';
import { User } from '../models/User';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';

// Helper to generate unique 6-digit numeric BDM ID (e.g. 604921)
const generate6DigitBDMId = async (): Promise<string> => {
  for (let i = 0; i < 20; i++) {
    const candidate = Math.floor(100000 + Math.random() * 900000).toString();
    const exists = await BDM.findOne({ $or: [{ bdmId: candidate }, { code: candidate }] });
    if (!exists) return candidate;
  }
  return (Date.now() % 900000 + 100000).toString();
};

/**
 * ADMIN: Get eligible Users for BDM assignment
 * GET /api/bdm/eligible-users
 */
export const getEligibleBDMUsers = asyncHandler(async (_req: Request, res: Response) => {
  const existingBDMs = await BDM.find().select('userId');
  const existingUserIds = existingBDMs.map((b) => b.userId?.toString()).filter(Boolean);

  const users = await User.find({
    status: { $ne: 'banned' },
  })
    .select('_id userId username fullName email phone country isPhoneVerified isEmailVerified verificationStatus')
    .sort({ createdAt: -1 })
    .limit(100);

  const filteredUsers = users.filter((u: any) => !existingUserIds.includes(u._id.toString()));

  const list = filteredUsers.map((u: any) => ({
    userId: u._id.toString(),
    userNumericId: u.userId ? String(u.userId) : '',
    name: u.fullName || u.username || 'User',
    username: u.username,
    email: u.email || '',
    phone: u.phone || '',
    whatsapp: u.phone || '',
    country: u.country || 'Bangladesh',
    isVerified: u.verificationStatus === 'verified' || u.isPhoneVerified || u.isEmailVerified,
  }));

  return responses.ok(res, 'Eligible users for BDM retrieved successfully', list);
});

/**
 * ADMIN: Get all BDMs with search, filter, pagination, and stats
 * GET /api/bdm or GET /api/bdm/list
 */
export const getBDMs = asyncHandler(async (req: Request, res: Response) => {
  const { search, status, region, country, page = '1', limit = '50' } = req.query;

  const query: Record<string, any> = {};

  if (status && status !== 'all') {
    query.status = status;
  }
  if (region && region !== 'all') {
    query.region = region;
  }
  if (country && country !== 'all') {
    query.country = country;
  }
  if (search) {
    const searchRegex = new RegExp(String(search).trim(), 'i');
    query.$or = [
      { name: searchRegex },
      { bdmId: searchRegex },
      { code: searchRegex },
      { email: searchRegex },
      { phone: searchRegex },
      { region: searchRegex },
      { country: searchRegex },
      { userNumericId: searchRegex },
    ];
  }

  const pageNum = parseInt(page as string, 10) || 1;
  const limitNum = parseInt(limit as string, 10) || 50;
  const skip = (pageNum - 1) * limitNum;

  const [bdms, total, totalAll, activeCount, pendingCount, suspendedCount] = await Promise.all([
    BDM.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
    BDM.countDocuments(query),
    BDM.countDocuments(),
    BDM.countDocuments({ status: 'active' }),
    BDM.countDocuments({ status: 'pending' }),
    BDM.countDocuments({ status: 'suspended' }),
  ]);

  // Aggregate total BDs, Agencies, and Revenue
  const allBDMs = await BDM.find();
  const totalBDsCount = allBDMs.reduce((sum, b) => sum + (b.totalBDs || 0), 0);
  const totalAgenciesCount = allBDMs.reduce((sum, b) => sum + (b.totalAgencies || 0), 0);
  const totalRevenueSum = allBDMs.reduce((sum, b) => sum + (b.totalRevenue || 0), 0);

  return responses.ok(res, 'BDMs retrieved successfully', {
    bdms,
    stats: {
      total: totalAll,
      active: activeCount,
      pending: pendingCount,
      suspended: suspendedCount,
      totalBDs: totalBDsCount,
      totalAgencies: totalAgenciesCount,
      totalRevenue: totalRevenueSum,
    },
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  });
});

/**
 * ADMIN: Get single BDM by ID
 */
export const getBDMById = asyncHandler(async (req: Request, res: Response) => {
  const bdm = await BDM.findById(req.params.id);
  if (!bdm) {
    return responses.notFound(res, 'BDM not found');
  }
  return responses.ok(res, 'BDM retrieved successfully', bdm);
});

/**
 * ADMIN: Create new BDM
 */
export const createBDM = asyncHandler(async (req: Request, res: Response) => {
  const {
    bdmId,
    code,
    userId,
    userNumericId,
    name,
    email,
    phone,
    whatsapp,
    region,
    country,
    commissionRate,
    targetAchievement,
    totalBDs,
    totalAgencies,
    totalRevenue,
    status,
  } = req.body;

  if (!name || !email || !phone) {
    return responses.badRequest(res, 'Name, email, and phone are required');
  }

  const generatedBDMId = bdmId && bdmId.trim().length === 6 ? bdmId.trim() : await generate6DigitBDMId();

  // Check uniqueness
  const existing = await BDM.findOne({
    $or: [{ bdmId: generatedBDMId }, { code: generatedBDMId }],
  });
  if (existing) {
    return responses.badRequest(res, 'A BDM with this ID already exists');
  }

  const bdm = new BDM({
    bdmId: generatedBDMId,
    code: code || generatedBDMId,
    userId: userId || undefined,
    userNumericId: userNumericId ? String(userNumericId) : undefined,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone.trim(),
    whatsapp: whatsapp ? whatsapp.trim() : phone.trim(),
    region: (region || 'South Asia').trim(),
    country: (country || 'Bangladesh').trim(),
    commissionRate: Number(commissionRate) || 5.0,
    targetAchievement: Number(targetAchievement) || 100,
    totalBDs: Number(totalBDs) || 0,
    totalAgencies: Number(totalAgencies) || 0,
    totalRevenue: Number(totalRevenue) || 0,
    status: status || 'active',
  });

  await bdm.save();
  return responses.created(res, 'BDM created successfully', bdm);
});

/**
 * ADMIN: Update BDM
 */
export const updateBDM = asyncHandler(async (req: Request, res: Response) => {
  const { bdmId } = req.body;

  if (bdmId) {
    const existing = await BDM.findOne({
      _id: { $ne: req.params.id },
      $or: [{ bdmId }, { code: bdmId }],
    });
    if (existing) {
      return responses.badRequest(res, 'Another BDM already has this ID');
    }
  }

  const bdm = await BDM.findByIdAndUpdate(req.params.id, req.body, { new: true });
  if (!bdm) {
    return responses.notFound(res, 'BDM not found');
  }
  return responses.ok(res, 'BDM updated successfully', bdm);
});

/**
 * ADMIN: Update BDM Status
 */
export const updateBDMStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body;
  if (!['active', 'pending', 'suspended'].includes(status)) {
    return responses.badRequest(res, 'Invalid status value');
  }

  const bdm = await BDM.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!bdm) {
    return responses.notFound(res, 'BDM not found');
  }
  return responses.ok(res, `BDM status updated to ${status}`, bdm);
});

/**
 * ADMIN: Delete BDM
 */
export const deleteBDM = asyncHandler(async (req: Request, res: Response) => {
  const bdm = await BDM.findByIdAndDelete(req.params.id);
  if (!bdm) {
    return responses.notFound(res, 'BDM not found');
  }
  return responses.ok(res, 'BDM deleted successfully');
});

/**
 * USER: Submit BDM Application (BD members only)
 * POST /api/bdm/apply
 */
export const submitBDMApplication = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // Check if already applied or approved
  const existingBDM = await BDM.findOne({
    $or: [{ userId: user._id }, { email: user.email }],
  });

  if (existingBDM) {
    if (existingBDM.status === 'active') {
      return responses.badRequest(res, 'You are already an active BDM');
    }
    return responses.ok(res, 'BDM application already submitted', existingBDM);
  }

  const {
    name,
    email,
    phone,
    whatsapp,
    region,
    country,
  } = req.body;

  const generatedBDMId = await generate6DigitBDMId();

  const newBDM = new BDM({
    bdmId: generatedBDMId,
    code: generatedBDMId,
    userId: user._id,
    userNumericId: user.userId ? String(user.userId) : '',
    name: name || user.fullName || user.username || 'BDM Candidate',
    email: email || user.email,
    phone: phone || user.phone || '',
    whatsapp: whatsapp || phone || user.phone || '',
    region: region || 'South Asia',
    country: country || user.country || 'Bangladesh',
    status: 'pending',
    commissionRate: 5.0,
    targetAchievement: 100,
  });

  await newBDM.save();

  user.bdmStatus = 'pending';
  await user.save();

  return responses.created(res, 'BDM application submitted successfully', newBDM);
});

/**
 * USER: Get my BDM Application Status
 * GET /api/bdm/my-application
 */
export const getMyBDMApplication = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const bdm = await BDM.findOne({
    $or: [{ userId: user._id }, { email: user.email }],
  });

  if (!bdm) {
    return responses.ok(res, 'No BDM application found', {
      status: user.bdmStatus || 'none',
      isBDM: user.isBDM || false,
    });
  }

  // Sync if status is active
  if (bdm.status === 'active' && !user.isBDM) {
    user.isBDM = true;
    user.bdmStatus = 'approved';
    await user.save();
  }

  return responses.ok(res, 'BDM application status retrieved', {
    status: bdm.status === 'active' ? 'approved' : bdm.status,
    isBDM: bdm.status === 'active',
    application: bdm,
  });
});

/**
 * USER: Get BDM Dashboard (With BDs under this BDM)
 * GET /api/bdm/dashboard
 */
export const getBDMDashboard = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const bdm = await BDM.findOne({
    $or: [
      { userId: user._id },
      ...(user.userId ? [{ userNumericId: String(user.userId) }, { bdmId: String(user.userId) }, { code: String(user.userId) }] : []),
      ...(user.email ? [{ email: user.email }] : []),
    ],
  });

  if (!bdm || bdm.status !== 'active') {
    return responses.forbidden(res, 'You are not an approved BDM');
  }

  // Find joined BDs under this BDM
  const joinedBDs = await BD.find({
    $or: [{ bdmId: bdm._id }, { bdmCode: bdm.bdmId }, ...(bdm.code ? [{ bdmCode: bdm.code }] : [])],
    bdmJoinStatus: 'approved',
  }).select('bdId name email phone country agenciesCount hostsCount status createdAt');

  return responses.ok(res, 'BDM Dashboard loaded successfully', {
    bdm: {
      bdmId: bdm.bdmId || bdm.code,
      code: bdm.code || bdm.bdmId,
      name: bdm.name || user.fullName || user.username || 'BDM Director',
      email: bdm.email,
      phone: bdm.phone,
      country: bdm.country,
      region: bdm.region,
      status: bdm.status,
      commissionRate: bdm.commissionRate || 20,
    },
    joinedBDs,
    stats: {
      totalBDs: joinedBDs.length || bdm.totalBDs || 0,
      activeBDs: joinedBDs.length || bdm.totalBDs || 0,
      totalAgencies: bdm.totalAgencies || 0,
      totalRevenue: bdm.totalRevenue || 0,
      targetAchievement: bdm.targetAchievement || 100,
      commissionRate: bdm.commissionRate || 20.0,
      bdmId: bdm.bdmId || bdm.code,
    },
  });
});

/**
 * BDM: Get Pending BD Join Requests
 * GET /api/bdm/pending-bds
 */
export const getPendingBDs = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?.id || (req as any).user?._id;

  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId);

  const bdm = await BDM.findOne({
    $or: [
      { userId },
      ...(user?.userId ? [{ userNumericId: String(user.userId) }, { bdmId: String(user.userId) }, { code: String(user.userId) }] : []),
      ...(user?.email ? [{ email: user.email }] : []),
    ],
  });

  if (!bdm) {
    return responses.ok(res, 'No BDM record found', []);
  }

  const pendingBDs = await BD.find({
    $or: [
      { bdmId: bdm._id },
      { bdmCode: bdm.bdmId },
      ...(bdm.code ? [{ bdmCode: bdm.code }] : []),
      ...(bdm.userNumericId ? [{ bdmCode: bdm.userNumericId }] : []),
      ...(bdm.bdmId ? [{ bdmCode: new RegExp(`^${bdm.bdmId}$`, 'i') }] : []),
    ],
    bdmJoinStatus: 'pending',
  }).select('bdId name email phone country agenciesCount hostsCount bdmJoinStatus createdAt');

  return responses.ok(res, 'Pending BDs retrieved successfully', pendingBDs);
});

/**
 * BDM: Approve BD Join Request
 * POST /api/bdm/bds/:bdId/approve
 */
export const approveBDJoinRequest = asyncHandler(async (req: Request, res: Response) => {
  const { bdId } = req.params;
  const userId = (req as any).user?.id || (req as any).user?._id;

  const bd = await BD.findById(bdId);
  if (!bd) {
    return responses.notFound(res, 'BD leader not found');
  }

  bd.bdmJoinStatus = 'approved';
  await bd.save();

  // Increment total BDs count for BDM
  const bdm = await BDM.findOne({ userId });
  if (bdm) {
    const liveBDsCount = await BD.countDocuments({
      $or: [{ bdmId: bdm._id }, { bdmCode: bdm.bdmId }],
      bdmJoinStatus: 'approved',
    });
    bdm.totalBDs = liveBDsCount;
    await bdm.save();
  }

  return responses.ok(res, `BD leader "${bd.name}" approved under BDM successfully! 🎉`, { bd });
});

/**
 * BDM: Reject BD Join Request
 * POST /api/bdm/bds/:bdId/reject
 */
export const rejectBDJoinRequest = asyncHandler(async (req: Request, res: Response) => {
  const { bdId } = req.params;

  const bd = await BD.findById(bdId);
  if (!bd) {
    return responses.notFound(res, 'BD leader not found');
  }

  bd.bdmJoinStatus = 'rejected';
  await bd.save();

  return responses.ok(res, `BD request for "${bd.name}" rejected.`, { bd });
});


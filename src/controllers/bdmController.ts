import { Request, Response } from 'express';
import { BDM } from '../models/BDM';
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

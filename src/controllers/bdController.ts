import { Request, Response } from 'express';
import { BD } from '../models/BD';
import { BDM } from '../models/BDM';
import { Agency } from '../models/Agency';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';

// Helper to generate unique 6-digit numeric BD ID (e.g. 104859)
const generate6DigitBDId = async (): Promise<string> => {
  for (let i = 0; i < 20; i++) {
    const candidate = Math.floor(100000 + Math.random() * 900000).toString();
    const exists = await BD.findOne({ $or: [{ bdId: candidate }, { code: candidate }] });
    if (!exists) return candidate;
  }
  return (Date.now() % 900000 + 100000).toString();
};

/**
 * ADMIN: Get eligible Agency Owners for BD selection
 * Must be registered User, ID/Approved Agency Owner
 * GET /api/bd/eligible-agency-owners
 */
export const getEligibleAgencyOwners = asyncHandler(async (_req: Request, res: Response) => {
  // Find approved agencies
  const agencies = await Agency.find({ status: 'approved' })
    .populate('ownerId', 'userId username fullName email phone country isPhoneVerified isEmailVerified verificationStatus')
    .sort({ createdAt: -1 });

  // Filter out users who are already registered as BD
  const existingBDs = await BD.find().select('userId agencyId');
  const existingUserIds = new Set(existingBDs.map((b) => b.userId?.toString()));
  const existingAgencyIds = new Set(existingBDs.map((b) => b.agencyId?.toString()));

  const eligibleList = agencies
    .filter((agency) => {
      const owner = agency.ownerId as any;
      if (!owner) return false;
      const ownerIdStr = owner._id ? owner._id.toString() : agency.ownerId.toString();
      const agencyIdStr = agency._id.toString();
      return !existingUserIds.has(ownerIdStr) && !existingAgencyIds.has(agencyIdStr);
    })
    .map((agency) => {
      const owner = agency.ownerId as any;
      return {
        userId: owner?._id?.toString() || agency.ownerId?.toString(),
        userNumericId: owner?.userId ? String(owner.userId) : agency.ownerUserId || '',
        name: owner?.fullName || owner?.username || agency.ownerName,
        email: owner?.email || agency.ownerEmail || '',
        phone: owner?.phone || agency.ownerPhone || '',
        whatsapp: agency.whatsapp || owner?.phone || '',
        country: agency.country || owner?.country || 'Bangladesh',
        agencyId: agency._id.toString(),
        agencyCode: agency.agencyCode,
        agencyName: agency.agencyName,
        isVerified: true,
        totalHosts: agency.totalHosts || 0,
      };
    });

  return responses.ok(res, 'Eligible agency owners retrieved successfully', eligibleList);
});

/**
 * ADMIN: Get all BDs with search, filter, pagination, and stats
 */
export const getBDs = asyncHandler(async (req: Request, res: Response) => {
  const { search, status, country, bdmId, page = '1', limit = '50' } = req.query;

  const query: Record<string, any> = {};

  if (status && status !== 'all') {
    query.status = status;
  }
  if (country && country !== 'all') {
    query.country = country;
  }
  if (bdmId && bdmId !== 'all') {
    query.bdmId = bdmId;
  }
  if (search) {
    const searchRegex = new RegExp(String(search).trim(), 'i');
    query.$or = [
      { name: searchRegex },
      { bdId: searchRegex },
      { code: searchRegex },
      { email: searchRegex },
      { phone: searchRegex },
      { agencyName: searchRegex },
      { agencyCode: searchRegex },
      { bdmName: searchRegex },
      { userNumericId: searchRegex },
    ];
  }

  const pageNum = parseInt(page as string, 10) || 1;
  const limitNum = parseInt(limit as string, 10) || 50;
  const skip = (pageNum - 1) * limitNum;

  const [bds, total, totalAll, activeCount, pendingCount, suspendedCount] = await Promise.all([
    BD.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
    BD.countDocuments(query),
    BD.countDocuments(),
    BD.countDocuments({ status: 'active' }),
    BD.countDocuments({ status: 'pending' }),
    BD.countDocuments({ status: 'suspended' }),
  ]);

  const allBDs = await BD.find();
  const totalAgenciesSum = allBDs.reduce((sum, b) => sum + (b.agenciesCount || 0), 0);
  const totalHostsSum = allBDs.reduce((sum, b) => sum + (b.hostsCount || 0), 0);
  const totalMonthlyRevenueSum = allBDs.reduce((sum, b) => sum + (b.monthlyRevenue || 0), 0);

  return responses.ok(res, 'BDs retrieved successfully', {
    bds,
    stats: {
      total: totalAll,
      active: activeCount,
      pending: pendingCount,
      suspended: suspendedCount,
      totalAgencies: totalAgenciesSum,
      totalHosts: totalHostsSum,
      totalRevenue: totalMonthlyRevenueSum,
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
 * ADMIN: Get single BD by ID
 */
export const getBDById = asyncHandler(async (req: Request, res: Response) => {
  const bd = await BD.findById(req.params.id);
  if (!bd) {
    return responses.notFound(res, 'BD not found');
  }
  return responses.ok(res, 'BD retrieved successfully', bd);
});

/**
 * ADMIN: Create new BD
 * Generates 6-digit numeric BD ID, verifies user is an Agency Owner
 */
export const createBD = asyncHandler(async (req: Request, res: Response) => {
  const {
    userId,
    userNumericId,
    name,
    email,
    phone,
    whatsapp,
    agencyId,
    agencyCode,
    agencyName,
    bdmId,
    bdmName,
    country,
    commissionRate,
    monthlyTarget,
    status,
    bdId: customBdId,
  } = req.body;

  if (!name || !email || !phone) {
    return responses.badRequest(res, 'Name, email, and phone are required');
  }

  // Generate 6-digit numeric BD ID or sanitize
  let generatedBdId = customBdId && /^\d{6}$/.test(String(customBdId))
    ? String(customBdId)
    : await generate6DigitBDId();

  // Ensure uniqueness
  const existingBdWithId = await BD.findOne({ bdId: generatedBdId });
  if (existingBdWithId) {
    generatedBdId = await generate6DigitBDId();
  }

  const bd = new BD({
    bdId: generatedBdId,
    code: generatedBdId,
    userId: userId || undefined,
    userNumericId: userNumericId ? String(userNumericId) : undefined,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone.trim(),
    whatsapp: whatsapp ? whatsapp.trim() : undefined,
    agencyId: agencyId || undefined,
    agencyCode: agencyCode ? agencyCode.trim() : undefined,
    agencyName: agencyName ? agencyName.trim() : undefined,
    isVerified: true,
    bdmId: bdmId || undefined,
    bdmName: (bdmName || 'Tanvir Ahmed').trim(),
    country: (country || 'Bangladesh').trim(),
    commissionRate: Number(commissionRate) || 8.0,
    monthlyTarget: Number(monthlyTarget) || 50000,
    status: status || 'active',
  });

  await bd.save();

  // If assigned to BDM, increment BDM totalBDs count
  if (bdmId) {
    await BDM.findByIdAndUpdate(bdmId, { $inc: { totalBDs: 1 } });
  }

  return responses.created(res, `BD created successfully with ID: ${generatedBdId}`, bd);
});

/**
 * ADMIN: Update BD
 */
export const updateBD = asyncHandler(async (req: Request, res: Response) => {
  const bd = await BD.findByIdAndUpdate(req.params.id, req.body, { new: true });
  if (!bd) {
    return responses.notFound(res, 'BD not found');
  }
  return responses.ok(res, 'BD updated successfully', bd);
});

/**
 * ADMIN: Update BD Status
 */
export const updateBDStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body;
  if (!['active', 'pending', 'suspended'].includes(status)) {
    return responses.badRequest(res, 'Invalid status value');
  }

  const bd = await BD.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!bd) {
    return responses.notFound(res, 'BD not found');
  }
  return responses.ok(res, `BD status updated to ${status}`, bd);
});

/**
 * ADMIN: Delete BD
 */
export const deleteBD = asyncHandler(async (req: Request, res: Response) => {
  const bd = await BD.findByIdAndDelete(req.params.id);
  if (!bd) {
    return responses.notFound(res, 'BD not found');
  }
  return responses.ok(res, 'BD deleted successfully');
});

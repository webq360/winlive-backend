import { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../types';
import { BDM } from '../models/BDM';
import BD from '../models/BD';
import { User } from '../models/User';
import { Agency } from '../models/Agency';
import { SalaryTier, ISalaryTier } from '../models/SalaryTier';
import { WalletTransaction } from '../models/WalletTransaction';
import { Setting } from '../models/Setting';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';
import { getRequestBaseUrl, isStorageConfigured, uploadToStorage } from '../config/storage';

const DEFAULT_BDM_TARGET_REGIONS = [
  'South Asia',
  'Southeast Asia',
  'Middle East',
  'Europe',
  'North America',
  'Global',
];

/**
 * PUBLIC / ADMIN: Get configured BDM Target Regions
 * GET /api/bdm/target-regions
 */
export const getBDMTargetRegions = asyncHandler(async (_req: Request, res: Response) => {
  const setting = await Setting.findOne().lean();
  const raw = Array.isArray(setting?.bdmTargetRegions)
    ? setting.bdmTargetRegions
    : DEFAULT_BDM_TARGET_REGIONS;
  const regions = raw.map((r: any) => String(r).trim()).filter(Boolean);
  return responses.ok(res, 'BDM target regions retrieved successfully', {
    regions: regions.length > 0 ? regions : DEFAULT_BDM_TARGET_REGIONS,
  });
});

/**
 * ADMIN: Update BDM Target Regions
 * PUT /api/bdm/target-regions
 */
export const updateBDMTargetRegions = asyncHandler(async (req: Request, res: Response) => {
  const rawInput = req.body?.regions;
  let list: string[] = [];
  if (Array.isArray(rawInput)) {
    list = rawInput.map((r: any) => String(r).trim()).filter(Boolean);
  } else if (typeof rawInput === 'string') {
    list = rawInput
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
  }

  const uniqueRegions = Array.from(new Set(list));
  if (uniqueRegions.length === 0) {
    return responses.badRequest(res, 'At least one target region is required');
  }

  await Setting.findOneAndUpdate(
    {},
    { $set: { bdmTargetRegions: uniqueRegions } },
    { upsert: true, new: true }
  );

  return responses.ok(res, 'BDM target regions updated successfully', {
    regions: uniqueRegions,
  });
});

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
  const agencies = await Agency.find({ status: 'approved' })
    .populate('ownerId', 'userId username fullName email phone country status isPhoneVerified isEmailVerified verificationStatus')
    .sort({ createdAt: -1 });

  const existingBDMs = await BDM.find().select('userId');
  const existingUserIds = new Set(existingBDMs.map((b) => b.userId?.toString()).filter(Boolean));
  const seenOwnerIds = new Set<string>();

  const list = agencies
    .filter((agency) => {
      const owner = agency.ownerId as any;
      if (!owner || owner.status === 'banned') return false;
      const ownerIdStr = owner._id ? owner._id.toString() : agency.ownerId.toString();
      if (existingUserIds.has(ownerIdStr) || seenOwnerIds.has(ownerIdStr)) return false;
      seenOwnerIds.add(ownerIdStr);
      return true;
    })
    .map((agency) => {
      const u = agency.ownerId as any;
      return {
        userId: u._id ? u._id.toString() : agency.ownerId.toString(),
        userNumericId: u.userId ? String(u.userId) : '',
        name: u.fullName || u.username || 'Agency Owner',
        username: u.username,
        email: u.email || '',
        phone: u.phone || '',
        whatsapp: u.phone || '',
        country: u.country || 'Bangladesh',
        isVerified: u.verificationStatus === 'verified' || u.isPhoneVerified || u.isEmailVerified,
      };
    });

  return responses.ok(res, 'Eligible agency owners for BDM retrieved successfully', list);
});

/**
 * ADMIN: Get all BDMs with search, filter, pagination, and stats
 * GET /api/bdm or GET /api/bdm/list
 */
export const getBDMs = asyncHandler(async (req: Request, res: Response) => {
  const { search, status, region, country, page = '1', limit = '50' } = req.query;

  const query: Record<string, any> = {};

  if (typeof status === 'string' && status !== 'all') {
    query.status = status;
  }
  if (typeof region === 'string' && region !== 'all') {
    query.region = region;
  }
  if (typeof country === 'string' && country !== 'all') {
    query.country = country;
  }
  if (typeof search === 'string' && search.trim()) {
    const searchText = search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchRegex = new RegExp(searchText, 'i');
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

  const pageNum = Math.max(1, parseInt(page as string, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit as string, 10) || 50));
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

  // Enforce approved Agency Owner assignment when linked to a user
  if (userId) {
    const approvedAgency = await Agency.findOne({ ownerId: userId, status: 'approved' });
    if (!approvedAgency) {
      return responses.badRequest(res, 'Only approved Agency Owners can be assigned as BDM');
    }
  }

  const targetStatus = status || 'active';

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
    status: targetStatus,
  });

  await bdm.save();

  if (userId) {
    const isActive = targetStatus === 'active';
    await User.findByIdAndUpdate(userId, {
      isBDM: isActive,
      bdmStatus: isActive ? 'approved' : targetStatus === 'suspended' ? 'rejected' : 'pending',
    });
    req.app?.get?.('socketService')?.emitUserStatusUpdated?.(String(userId), { isBDM: isActive });
  }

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

  const isEmployee = (req as AuthenticatedRequest).user?.type === 'employee';
  const editableFields = [
    'bdmId', 'code', 'userId', 'userNumericId', 'name', 'email', 'phone', 'whatsapp',
    'region', 'country', 'commissionRate', 'targetAchievement', 'totalBDs', 'totalAgencies',
    'totalRevenue', 'status',
  ];
  const update = isEmployee
    ? { $set: Object.fromEntries(Object.entries(req.body).filter(([field]) => editableFields.includes(field))) }
    : req.body;
  const bdm = await BDM.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: isEmployee });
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
  if (bdm.userId) {
    const isActive = status === 'active';
    await User.findByIdAndUpdate(bdm.userId, {
      isBDM: isActive,
      bdmStatus: isActive ? 'approved' : status === 'suspended' ? 'rejected' : 'pending',
    });
    req.app?.get?.('socketService')?.emitUserStatusUpdated?.(String(bdm.userId), { isBDM: isActive });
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
  if (bdm.userId) {
    await User.findByIdAndUpdate(bdm.userId, {
      isBDM: false,
      bdmStatus: 'none',
    });
    req.app?.get?.('socketService')?.emitUserStatusUpdated?.(String(bdm.userId), { isBDM: false });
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

  const bdmCode = bdm.bdmId || bdm.code || (user.userId ? String(user.userId) : '');

  // Find joined BDs under this BDM
  const joinedBDs = await BD.find({
    $or: [
      { bdmId: bdm._id },
      { bdmCode: bdm.bdmId },
      ...(bdm.code ? [{ bdmCode: bdm.code }] : []),
      ...(bdm.userNumericId ? [{ bdmCode: bdm.userNumericId }] : []),
      ...(bdmCode ? [{ bdmCode: bdmCode }] : []),
    ],
    bdmJoinStatus: 'approved',
  })
    .populate('userId', 'avatar fullName username userId phone country')
    .sort({ createdAt: -1 });

  // Gather BD ids and codes
  const bdObjectIds = joinedBDs.map((b) => b._id);
  const bdNumericIds = joinedBDs.map((b) => b.bdId).filter(Boolean);

  // Find all agencies under these BDs
  const agencies = await Agency.find({
    $or: [
      { bdId: { $in: bdObjectIds } },
      { bdCode: { $in: bdNumericIds } },
    ],
  }).lean();

  // Aggregate live metrics
  const totalAgencies = agencies.length;
  const totalHosts = agencies.reduce((sum, a) => sum + (a.totalHosts || 0), 0);
  const totalPlatformBeans = agencies.reduce((sum, a) => sum + (a.monthlyBeans || a.totalBeans || 0), 0);
  const activeBDs = joinedBDs.length;

  // Format joined BDs with live performance metrics
  const formattedJoinedBDs = joinedBDs.map((b: any) => {
    const bdAgencies = agencies.filter(
      (a: any) =>
        (a.bdId && a.bdId.toString() === b._id.toString()) ||
        (a.bdCode && a.bdCode === b.bdId)
    );
    const bdMonthlyBeans = bdAgencies.reduce(
      (sum: number, a: any) => sum + (a.monthlyBeans || a.totalBeans || 0),
      0
    );
    const bdHosts = bdAgencies.reduce(
      (sum: number, a: any) => sum + (a.totalHosts || 0),
      0
    );
    const u = b.userId;
    return {
      _id: b._id,
      bdId: b.bdId || b.code,
      code: b.code || b.bdId,
      name: b.name || u?.fullName || u?.username || 'BD Leader',
      email: b.email,
      phone: b.phone,
      whatsapp: b.whatsapp || b.phone,
      country: b.country || u?.country || 'Bangladesh',
      agenciesCount: bdAgencies.length || b.agenciesCount || 0,
      hostsCount: bdHosts || b.hostsCount || 0,
      monthlyBeans: bdMonthlyBeans || 0,
      status: b.status,
      avatar: u?.avatar || null,
      ownerUserId: u?.userId ? String(u.userId) : b.userNumericId || '',
      createdAt: b.createdAt,
    };
  });

  // Fetch active BDM Salary Tiers from Admin
  let bdmTiers: ISalaryTier[] = await SalaryTier.find({
    targetType: 'bdm',
    isActive: true,
  }).sort({ order: 1 });

  if (!bdmTiers || bdmTiers.length === 0) {
    bdmTiers = [
      {
        targetType: 'bdm',
        name: 'National BDM Director',
        code: 'BDM_NAT',
        color: '#8B5CF6',
        badgeIcon: '🏆',
        description: 'Oversees country-level agency expansion and BD network',
        minLiveHours: 0,
        minBeansReceived: 50000000,
        minActiveDays: 0,
        giftCommissionPercent: 2.5,
        hourlySalaryBeans: 0,
        targetBonusBeans: 0,
        dailyRewardBeans: 0,
        minBDCount: 8,
        monthlyBaseSalaryUsd: 1200,
        order: 1,
        isActive: true,
      } as any,
      {
        targetType: 'bdm',
        name: 'Regional BDM',
        code: 'BDM_REG',
        color: '#EC4899',
        badgeIcon: '🎖️',
        description: 'Supervises regional BD leads and agency onboarding',
        minLiveHours: 0,
        minBeansReceived: 20000000,
        minActiveDays: 0,
        giftCommissionPercent: 2.0,
        hourlySalaryBeans: 0,
        targetBonusBeans: 0,
        dailyRewardBeans: 0,
        minBDCount: 4,
        monthlyBaseSalaryUsd: 700,
        order: 2,
        isActive: true,
      } as any,
      {
        targetType: 'bdm',
        name: 'Area BDM',
        code: 'BDM_AREA',
        color: '#06B6D4',
        badgeIcon: '🎗️',
        description: 'Area operations and BD team lead',
        minLiveHours: 0,
        minBeansReceived: 8000000,
        minActiveDays: 0,
        giftCommissionPercent: 1.5,
        hourlySalaryBeans: 0,
        targetBonusBeans: 0,
        dailyRewardBeans: 0,
        minBDCount: 2,
        monthlyBaseSalaryUsd: 400,
        order: 3,
        isActive: true,
      } as any,
    ];
  }

  // Match BDM tier by minBDCount and totalPlatformBeans
  const sortedDesc = [...bdmTiers].sort((a, b) => (b.minBeansReceived || 0) - (a.minBeansReceived || 0));
  let matchedTier = sortedDesc.find(
    (t) => activeBDs >= (t.minBDCount || 0) || totalPlatformBeans >= (t.minBeansReceived || 0)
  ) || bdmTiers[bdmTiers.length - 1];

  // Find next tier higher than matchedTier
  const sortedAsc = [...bdmTiers].sort((a, b) => (a.minBeansReceived || 0) - (b.minBeansReceived || 0));
  const currentAscIdx = sortedAsc.findIndex((t) => t.code === matchedTier.code);
  let nextTier = (currentAscIdx !== -1 && currentAscIdx + 1 < sortedAsc.length) ? sortedAsc[currentAscIdx + 1] : null;

  const targetBeans = nextTier ? (nextTier.minBeansReceived || 20000000) : (matchedTier.minBeansReceived || 8000000);
  const neededBeans = Math.max(0, targetBeans - totalPlatformBeans);
  const targetBDs = nextTier ? (nextTier.minBDCount || 4) : (matchedTier.minBDCount || 2);
  const neededBDs = Math.max(0, targetBDs - activeBDs);

  const commissionRate = matchedTier.giftCommissionPercent || bdm.commissionRate || 2.5;
  const baseSalaryUsd = matchedTier.monthlyBaseSalaryUsd || 400;
  const estimatedCommissionBeans = Math.round((totalPlatformBeans * commissionRate) / 100);

  // Calculate monthly cycle days remaining
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const cycleDaysLeft = Math.max(1, daysInMonth - now.getDate());

  // Recent Commission Statements & Daily Breakdown (MM-DD-YYYY)
  let statements: any[] = [];
  let dailyBreakdown: any[] = [];
  let earnedCommissionBeans = 0;
  try {
    const rawTxs = await WalletTransaction.find({
      userId: user?._id,
      transactionType: { $in: ['earning', 'bonus', 'commission'] },
      $or: [
        { 'metadata.role': 'bdm' },
        { title: { $regex: /^BDM Commission/i } },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    statements = rawTxs.slice(0, 20).map((tx) => ({
      id: tx._id,
      title: tx.title,
      amount: tx.amount,
      date: tx.createdAt ? new Date(tx.createdAt).toISOString().split('T')[0] : 'Today',
      status: tx.status || 'completed',
      metadata: tx.metadata || {},
    }));

    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const dayMap = new Map<string, { date: string; commissionBeans: number; txCount: number }>();
    for (let i = 0; i < 14; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const yyyy = d.getFullYear();
      const key = `${dd}-${mm}-${yyyy}`;
      dayMap.set(key, { date: key, commissionBeans: 0, txCount: 0 });
    }

    for (const tx of rawTxs) {
      const dt = tx.createdAt ? new Date(tx.createdAt) : null;
      if (!dt) continue;
      if (dt >= monthStart) {
        earnedCommissionBeans += Number(tx.amount || 0);
      }
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const dd = String(dt.getDate()).padStart(2, '0');
      const yyyy = dt.getFullYear();
      const key = `${dd}-${mm}-${yyyy}`;
      const row = dayMap.get(key);
      if (row) {
        row.commissionBeans += Number(tx.amount || 0);
        row.txCount += 1;
      }
    }
    dailyBreakdown = Array.from(dayMap.values());
  } catch (txErr) {
    console.error('Error fetching BDM statements:', txErr);
  }

  const daysWithUs = bdm.createdAt
    ? Math.max(1, Math.floor((Date.now() - new Date(bdm.createdAt).getTime()) / (1000 * 60 * 60 * 24)) + 1)
    : 1;

  return responses.ok(res, 'BDM Dashboard loaded successfully', {
    bdm: {
      bdmId: bdmCode,
      code: bdmCode,
      name: bdm.name || user.fullName || user.username || 'BDM Director',
      email: bdm.email,
      phone: bdm.phone,
      whatsapp: bdm.whatsapp || bdm.phone || '',
      logo: bdm.logo || null,
      userAvatar: user.avatar || null,
      equippedFrame: (user as any).equippedFrame || null,
      invitedByName: 'Official WinLive',
      daysWithUs,
      createdAt: bdm.createdAt,
      country: bdm.country || user.country || 'Bangladesh',
      region: bdm.region || 'South Asia',
      status: bdm.status,
      commissionRate,
      baseSalaryUsd,
      avatar: user.avatar || bdm.logo || null,
      beans: user.beans || 0,
      coins: user.coins || 0,
    },
    currentTier: {
      name: matchedTier.name,
      code: matchedTier.code,
      color: matchedTier.color || '#8B5CF6',
      badgeIcon: matchedTier.badgeIcon || '🏆',
      commissionRate,
      monthlyBaseSalaryUsd: baseSalaryUsd,
      minBDCount: matchedTier.minBDCount || 2,
      minBeansReceived: matchedTier.minBeansReceived || 0,
      targetBonusBeans: matchedTier.targetBonusBeans || 0,
    },
    nextTier: nextTier
      ? {
          name: nextTier.name,
          code: nextTier.code,
          color: nextTier.color || '#EC4899',
          badgeIcon: nextTier.badgeIcon || '🎖️',
          commissionRate: nextTier.giftCommissionPercent || 2.0,
          monthlyBaseSalaryUsd: nextTier.monthlyBaseSalaryUsd || 700,
          minBDCount: nextTier.minBDCount || 4,
          minBeansReceived: nextTier.minBeansReceived || 20000000,
          targetBonusBeans: nextTier.targetBonusBeans || 0,
        }
      : null,
    bdmTiers,
    joinedBDs: formattedJoinedBDs,
    statements,
    dailyBreakdown,
    cycleDaysLeft,
    stats: {
      totalBDs: activeBDs,
      activeBDs,
      totalAgencies,
      totalHosts,
      totalPlatformBeans,
      totalRevenue: totalPlatformBeans,
      targetAchievement: bdm.targetAchievement || 100,
      commissionRate,
      baseSalaryUsd,
      monthlyEarnings: earnedCommissionBeans > 0 ? earnedCommissionBeans : estimatedCommissionBeans,
      earnedCommissionBeans,
      bdmId: bdmCode,
      neededBeans,
      neededBDs,
      targetBeans,
      targetBDs,
      cycleDaysLeft,
    },
  });
});

/**
 * USER: Update my BDM Settings (name, logo, avatar, phone, whatsapp)
 * PUT /api/bdm/my-settings
 */
export const updateMyBDMSettings = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const bdm = await BDM.findOne({ userId, status: 'active' });
  if (!bdm) {
    return responses.notFound(res, 'Active BDM account not found');
  }

  const { name, phone, whatsapp, logo } = req.body;
  if (name !== undefined && String(name).trim().length >= 2) {
    bdm.name = String(name).trim();
  }
  if (phone !== undefined) {
    bdm.phone = String(phone).trim();
  }
  if (whatsapp !== undefined) {
    bdm.whatsapp = String(whatsapp).trim();
  }

  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const logoFile = files?.logo?.[0] || req.file;
  const avatarFile = files?.avatar?.[0];

  if (logoFile) {
    if (!isStorageConfigured()) {
      return responses.serverError(res, 'Media storage is not configured on server for BDM logo upload');
    }
    const uploaded = await uploadToStorage(logoFile, 'bdm_logos', [], getRequestBaseUrl(req));
    bdm.logo = uploaded.optimizedUrl || uploaded.secureUrl || uploaded.url;
  } else if (typeof logo === 'string' && logo.trim().length > 0) {
    bdm.logo = logo.trim();
  }

  let updatedAvatar: string | undefined;
  if (avatarFile) {
    if (!isStorageConfigured()) {
      return responses.serverError(res, 'Media storage is not configured on server for BDM profile photo upload');
    }
    const uploadedAvatar = await uploadToStorage(avatarFile, 'avatars', [], getRequestBaseUrl(req));
    updatedAvatar = uploadedAvatar.optimizedUrl || uploadedAvatar.secureUrl || uploadedAvatar.url;
    await User.findByIdAndUpdate(userId, { avatar: updatedAvatar });
  }

  await bdm.save();

  return responses.ok(res, 'BDM settings updated successfully', {
    bdm: {
      bdmId: bdm.bdmId || bdm.code,
      name: bdm.name,
      phone: bdm.phone,
      whatsapp: bdm.whatsapp,
      logo: bdm.logo,
      avatar: updatedAvatar,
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
  })
    .populate('userId', 'avatar fullName username userId phone country')
    .sort({ createdAt: -1 });

  const formatted = pendingBDs.map((b: any) => {
    const u = b.userId;
    return {
      _id: b._id,
      bdId: b.bdId || b.code,
      name: b.name || u?.fullName || u?.username || 'BD Leader',
      email: b.email,
      phone: b.phone,
      country: b.country || u?.country || 'Bangladesh',
      agenciesCount: b.agenciesCount || 0,
      hostsCount: b.hostsCount || 0,
      bdmJoinStatus: b.bdmJoinStatus,
      avatar: u?.avatar || null,
      createdAt: b.createdAt,
    };
  });

  return responses.ok(res, 'Pending BDs retrieved successfully', formatted);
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


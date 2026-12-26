import { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../types';
import mongoose from 'mongoose';
import BDApplication from '../models/BDApplication';
import BD from '../models/BD';
import { BDM } from '../models/BDM';
import { User } from '../models/User';
import { Agency } from '../models/Agency';
import { SalaryTier } from '../models/SalaryTier';
import { WalletTransaction } from '../models/WalletTransaction';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';
import { getRequestBaseUrl, isStorageConfigured, uploadToStorage } from '../config/storage';

/**
 * USER: Submit BD Application
 * POST /api/bd/apply
 */
export const submitBDApplication = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?.id || (req as any).user?._id;

  if (!userId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  // Check if user is Agency Owner (has approved agency)
  const agency = await Agency.findOne({
    $or: [{ ownerId: userId }, { ownerUserId: String(userId) }],
    status: 'approved',
  });
  
  if (!agency) {
    return responses.badRequest(res, 'Only approved Agency Owners can apply to become BDs');
  }

  // Check if application already exists
  const existingApplication = await BDApplication.findOne({ userId });
  if (existingApplication) {
    if (existingApplication.status === 'pending' || existingApplication.status === 'under_review') {
      return responses.badRequest(res, 'You already have a pending application');
    }
    if (existingApplication.status === 'approved') {
      return responses.badRequest(res, 'You are already an approved BD');
    }
    // Allow reapplication if rejected
    if (existingApplication.status === 'rejected') {
      await BDApplication.deleteMany({ userId, status: 'rejected' });
    }
  }

  const {
    fullName,
    phone,
    email,
    experience,
    referralPlan,
    targetMarket,
    whyJoin,
  } = req.body;

  // Validation
  if (!fullName || !phone || !email || !experience || !targetMarket) {
    return responses.badRequest(res, 'All required fields must be filled');
  }

  // Create new application
  const application = new BDApplication({
    userId,
    fullName,
    phone,
    email,
    experience,
    referralPlan: (referralPlan && String(referralPlan).trim()) || 'Agency & Host Expansion',
    targetMarket,
    whyJoin: (whyJoin && String(whyJoin).trim()) || 'Business Development Partner',
    status: 'pending',
    submittedAt: new Date(),
  });

  await application.save();

  // Sync user status
  await User.findByIdAndUpdate(userId, {
    bdStatus: 'pending',
  });

  return responses.created(res, 'BD application submitted successfully', { application });
});

/**
 * USER: Get My BD Application
 * GET /api/bd/my-application
 */
export const getMyBDApplication = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?.id || (req as any).user?._id;

  if (!userId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  const user = await User.findById(userId);
  const application = await BDApplication.findOne({ userId }).sort({ submittedAt: -1 });

  // Direct BD record created from Admin portal (even without a BDApplication)
  const directBD = await BD.findOne({ userId }).sort({ createdAt: -1 });

  if (directBD) {
    if (directBD.status === 'active') {
      if (!user || !user.isBD || user.bdStatus !== 'approved') {
        await User.findByIdAndUpdate(userId, { isBD: true, bdStatus: 'approved' });
      }
      return responses.ok(res, 'BD application retrieved successfully', {
        application: {
          ...directBD.toObject(),
          status: 'approved',
        },
      });
    }
    return responses.ok(res, 'BD application retrieved successfully', {
      application: {
        ...directBD.toObject(),
        status: directBD.status === 'suspended' ? 'rejected' : 'pending',
      },
    });
  }

  // If application was approved, but BD member was deleted
  if (application && application.status === 'approved') {
    await BDApplication.deleteMany({ userId });
    if (user && (user.isBD || user.bdStatus !== 'none')) {
      await User.findByIdAndUpdate(userId, { isBD: false, bdStatus: 'none' });
    }
    return responses.ok(res, 'No application found', { application: null });
  }

  if (!application) {
    return responses.ok(res, 'No application found', { application: null });
  }

  return responses.ok(res, 'BD application retrieved successfully', { application });
});

/**
 * USER: Get BD Dashboard (100% Real Dynamic Metrics linked to Admin BD Salary Tiers)
 * GET /api/bd/dashboard
 */
export const getBDDashboard = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?.id || (req as any).user?._id;

  if (!userId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  // Check if user is approved BD
  const application = await BDApplication.findOne({ userId, status: 'approved' });
  const user = await User.findById(userId);
  if (!application && !user?.isBD) {
    return responses.forbidden(res, 'You are not an approved BD');
  }

  const bd = await BD.findOne({ userId });

  if (!bd || bd.status !== 'active') {
    if (user?.isBD) {
      await User.findByIdAndUpdate(userId, { isBD: false, bdStatus: 'none' });
    }
    return responses.forbidden(res, 'You are not an approved BD');
  }

  const bdCode = bd.bdId || bd.code || String(user?.userId || '');

  // Fetch all approved agencies under this BD
  const joinedAgencies = await Agency.find({
    $or: [
      { bdId: bd._id },
      { bdCode: bd.bdId },
      ...(bd.code ? [{ bdCode: bd.code }] : []),
      ...(user?.userId ? [{ bdCode: String(user.userId) }] : []),
    ],
    status: 'approved',
    bdJoinStatus: 'approved',
  })
    .select('agencyCode agencyName logo ownerName ownerUserId ownerId totalHosts totalBeans monthlyBeans status country createdAt')
    .sort({ monthlyBeans: -1, totalBeans: -1 })
    .lean();

  const totalAgencies = joinedAgencies.length;
  const activeAgencies = joinedAgencies.filter((a) => (a.totalHosts || 0) > 0 || (a.monthlyBeans || 0) > 0).length || totalAgencies;
  const totalPlatformBeans = joinedAgencies.reduce((sum, a) => sum + (a.monthlyBeans || a.totalBeans || 0), 0);

  // Fetch BD Salary Tiers from Admin Configuration
  let bdTiers = await SalaryTier.find({ targetType: 'bd', isActive: true })
    .sort({ order: 1, minBeansReceived: 1 })
    .lean();

  if (!bdTiers || bdTiers.length === 0) {
    bdTiers = [
      {
        targetType: 'bd' as any,
        name: 'Senior BD Partner',
        code: 'BD_SR',
        color: '#F59E0B',
        badgeIcon: '💼',
        description: 'Elite business developers managing 10+ active agencies',
        minLiveHours: 0,
        minBeansReceived: 20000000,
        minActiveDays: 0,
        giftCommissionPercent: 25,
        hourlySalaryBeans: 0,
        targetBonusBeans: 50000,
        dailyRewardBeans: 0,
        minActiveAgencies: 10,
        monthlyBaseSalaryUsd: 500,
        order: 1,
        isActive: true,
      } as any,
      {
        targetType: 'bd' as any,
        name: 'Executive BD',
        code: 'BD_EXEC',
        color: '#3B82F6',
        badgeIcon: '💼',
        description: 'Active BD managers managing 5+ agencies',
        minLiveHours: 0,
        minBeansReceived: 8000000,
        minActiveDays: 0,
        giftCommissionPercent: 20,
        hourlySalaryBeans: 0,
        targetBonusBeans: 25000,
        dailyRewardBeans: 0,
        minActiveAgencies: 5,
        monthlyBaseSalaryUsd: 300,
        order: 2,
        isActive: true,
      } as any,
      {
        targetType: 'bd' as any,
        name: 'Junior BD',
        code: 'BD_JR',
        color: '#10B981',
        badgeIcon: '💼',
        description: 'Starter business developers',
        minLiveHours: 0,
        minBeansReceived: 2000000,
        minActiveDays: 0,
        giftCommissionPercent: 15,
        hourlySalaryBeans: 0,
        targetBonusBeans: 10000,
        dailyRewardBeans: 0,
        minActiveAgencies: 2,
        monthlyBaseSalaryUsd: 150,
        order: 3,
        isActive: true,
      } as any,
    ];
  }

  // Match BD's tier by activeAgencies & platformBeans
  const sortedDesc = [...bdTiers].sort((a, b) => (b.minBeansReceived || 0) - (a.minBeansReceived || 0));
  let matchedTier = sortedDesc.find(
    (t) => activeAgencies >= (t.minActiveAgencies || 0) || totalPlatformBeans >= (t.minBeansReceived || 0)
  ) || bdTiers[bdTiers.length - 1];

  // Find next tier higher than matchedTier
  const sortedAsc = [...bdTiers].sort((a, b) => (a.minBeansReceived || 0) - (b.minBeansReceived || 0));
  const currentAscIdx = sortedAsc.findIndex((t) => t.code === matchedTier.code);
  let nextTier = (currentAscIdx !== -1 && currentAscIdx + 1 < sortedAsc.length) ? sortedAsc[currentAscIdx + 1] : null;

  const targetBeans = nextTier ? (nextTier.minBeansReceived || 8000000) : (matchedTier.minBeansReceived || 2000000);
  const neededBeans = Math.max(0, targetBeans - totalPlatformBeans);
  const targetAgencies = nextTier ? (nextTier.minActiveAgencies || 5) : (matchedTier.minActiveAgencies || 2);
  const neededAgencies = Math.max(0, targetAgencies - activeAgencies);

  const commissionRate = matchedTier.giftCommissionPercent || bd.commissionRate || 20;
  const baseSalaryUsd = matchedTier.monthlyBaseSalaryUsd || 150;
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
    const fourteenDaysAgo = new Date();
    fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 13);
    fourteenDaysAgo.setHours(0, 0, 0, 0);

    const rawTxs = await WalletTransaction.find({
      userId: user?._id,
      transactionType: { $in: ['earning', 'bonus'] },
      $or: [
        { 'metadata.role': 'bd' },
        { title: { $regex: /^BD Commission/i } },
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
    console.error('Error fetching BD statements:', txErr);
  }

  const totalHosts = joinedAgencies.reduce((sum, a) => sum + (a.totalHosts || 0), 0);

  const daysWithUs = bd.createdAt
    ? Math.max(1, Math.floor((Date.now() - new Date(bd.createdAt).getTime()) / (1000 * 60 * 60 * 24)) + 1)
    : 1;
  const invitedByName =
    (bd as any).bdmJoinStatus === 'approved' && (bd as any).joinedBDMName
      ? (bd as any).joinedBDMName
      : 'Official WinLive';

  const dashboardData = {
    bd: {
      bdId: bdCode,
      code: bdCode,
      name: bd.name || user?.fullName || user?.username || 'BD Leader',
      email: bd.email,
      phone: bd.phone,
      whatsapp: bd.whatsapp || bd.phone || '',
      logo: bd.logo || null,
      userAvatar: user?.avatar || null,
      equippedFrame: user?.equippedFrame || null,
      country: bd.country || user?.country || 'Bangladesh',
      status: bd.status,
      commissionRate,
      baseSalaryUsd,
      bdmCode: (bd as any).bdmCode || (user as any).bdmCode || null,
      joinedBDMName: (bd as any).joinedBDMName || (user as any).joinedBDMName || 'WinLive BDM Director',
      bdmJoinStatus: (bd as any).bdmJoinStatus || (user as any).bdmJoinStatus || 'none',
      invitedByName,
      daysWithUs,
      createdAt: bd.createdAt,
      avatar: user?.avatar || bd.logo || null,
      beans: user?.beans || 0,
      coins: user?.coins || 0,
    },
    currentTier: {
      name: matchedTier.name,
      code: matchedTier.code,
      color: matchedTier.color || '#F59E0B',
      badgeIcon: matchedTier.badgeIcon || '💼',
      commissionRate,
      monthlyBaseSalaryUsd: baseSalaryUsd,
      minActiveAgencies: matchedTier.minActiveAgencies || 2,
      minBeansReceived: matchedTier.minBeansReceived || 0,
      targetBonusBeans: matchedTier.targetBonusBeans || 0,
    },
    nextTier: nextTier
      ? {
          name: nextTier.name,
          code: nextTier.code,
          color: nextTier.color || '#3B82F6',
          badgeIcon: nextTier.badgeIcon || '💼',
          commissionRate: nextTier.giftCommissionPercent || 25,
          monthlyBaseSalaryUsd: nextTier.monthlyBaseSalaryUsd || 300,
          minActiveAgencies: nextTier.minActiveAgencies || 5,
          minBeansReceived: nextTier.minBeansReceived || 8000000,
          targetBonusBeans: nextTier.targetBonusBeans || 25000,
        }
      : null,
    bdTiers,
    stats: {
      totalAgencies,
      activeAgencies,
      totalHosts,
      totalRevenue: totalPlatformBeans,
      totalPlatformBeans,
      monthlyEarnings: earnedCommissionBeans > 0 ? earnedCommissionBeans : estimatedCommissionBeans,
      earnedCommissionBeans,
      commissionRate,
      monthlyBaseSalaryUsd: baseSalaryUsd,
      bdId: bdCode,
      neededBeans,
      neededAgencies,
      targetBeans,
      targetAgencies,
      cycleDaysLeft,
      neededTierText: nextTier
        ? `Need ${neededAgencies} more active agencies & ${neededBeans.toLocaleString()} Beans to unlock ${nextTier.name} ($${nextTier.monthlyBaseSalaryUsd}/mo + ${nextTier.giftCommissionPercent}% comm)`
        : 'Top Senior BD Tier achieved! Highest base salary ($500/mo) and top commission unlocked!',
    },
    joinedAgencies,
    statements,
    dailyBreakdown,
    recentReferrals: [],
  };

  return responses.ok(res, 'BD dashboard data retrieved successfully', dashboardData);
});

/**
 * USER: Update my BD Settings (logo, phone, whatsapp)
 * PUT /api/bd/my-settings
 */
export const updateMyBDSettings = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const bd = await BD.findOne({ userId, status: 'active' });
  if (!bd) {
    return responses.notFound(res, 'Active BD account not found');
  }

  const { name, phone, whatsapp, logo } = req.body;
  if (name !== undefined && String(name).trim().length >= 2) {
    bd.name = String(name).trim();
  }
  if (phone !== undefined) {
    bd.phone = String(phone).trim();
  }
  if (whatsapp !== undefined) {
    bd.whatsapp = String(whatsapp).trim();
  }

  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const logoFile = files?.logo?.[0] || req.file;
  const avatarFile = files?.avatar?.[0];

  if (logoFile) {
    if (!isStorageConfigured()) {
      return responses.serverError(res, 'Media storage is not configured on server for BD logo upload');
    }
    const uploaded = await uploadToStorage(logoFile, 'bd_logos', [], getRequestBaseUrl(req));
    bd.logo = uploaded.optimizedUrl || uploaded.secureUrl || uploaded.url;
  } else if (typeof logo === 'string' && logo.trim().length > 0) {
    bd.logo = logo.trim();
  }

  let updatedAvatar: string | undefined;
  if (avatarFile) {
    if (!isStorageConfigured()) {
      return responses.serverError(res, 'Media storage is not configured on server for BD profile photo upload');
    }
    const uploadedAvatar = await uploadToStorage(avatarFile, 'avatars', [], getRequestBaseUrl(req));
    updatedAvatar = uploadedAvatar.optimizedUrl || uploadedAvatar.secureUrl || uploadedAvatar.url;
    await User.findByIdAndUpdate(userId, { avatar: updatedAvatar });
  }

  await bd.save();

  return responses.ok(res, 'BD settings updated successfully', {
    bd: {
      bdId: bd.bdId || bd.code,
      name: bd.name,
      phone: bd.phone,
      whatsapp: bd.whatsapp,
      logo: bd.logo,
      avatar: updatedAvatar,
    },
  });
});

/**
 * ADMIN: Get All BD Applications
 * GET /api/bd/applications/list
 */
export const getBDApplications = asyncHandler(async (req: Request, res: Response) => {
  const { search, status, page = '1', limit = '50' } = req.query;

  const query: Record<string, any> = {};

  if (status && status !== 'all') {
    query.status = status;
  }

  if (search) {
    const searchRegex = new RegExp(String(search).trim(), 'i');
    query.$or = [
      { fullName: searchRegex },
      { email: searchRegex },
      { phone: searchRegex },
    ];
  }

  const pageNum = parseInt(page as string, 10) || 1;
  const limitNum = parseInt(limit as string, 10) || 50;
  const skip = (pageNum - 1) * limitNum;

  const [applications, total, todayCount, pendingCount, approvedCount, rejectedCount] = await Promise.all([
    BDApplication.find(query)
      .populate('userId', 'userId username fullName email phone avatar')
      .sort({ submittedAt: -1 })
      .skip(skip)
      .limit(limitNum),
    BDApplication.countDocuments(query),
    BDApplication.countDocuments({
      submittedAt: {
        $gte: new Date(new Date().setHours(0, 0, 0, 0)),
      },
    }),
    BDApplication.countDocuments({ status: { $in: ['pending', 'under_review'] } }),
    BDApplication.countDocuments({ status: 'approved' }),
    BDApplication.countDocuments({ status: 'rejected' }),
  ]);

  const stats = {
    total: await BDApplication.countDocuments(),
    today: todayCount,
    underReview: pendingCount,
    pending: pendingCount,
    approved: approvedCount,
    rejected: rejectedCount,
  };

  return responses.ok(res, 'BD applications retrieved successfully', {
    applications,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(total / limitNum),
    },
    stats,
  });
});

/**
 * ADMIN: Get BD Application by ID
 * GET /api/bd/applications/:id
 */
export const getBDApplicationById = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const application = await BDApplication.findById(id)
    .populate('userId', 'userId username fullName email phone avatar country')
    .populate('reviewedBy', 'username fullName');

  if (!application) {
    return responses.notFound(res, 'BD application not found');
  }

  return responses.ok(res, 'BD application retrieved successfully', { application });
});

/**
 * ADMIN: Approve BD Application
 * POST /api/bd/applications/:id/approve
 */
export const approveBDApplication = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const adminId = (req as any).admin?.id || (req as any).user?.id;

  const application = await BDApplication.findById(id);

  if (!application) {
    return responses.notFound(res, 'BD application not found');
  }

  if (application.status === 'approved') {
    return responses.badRequest(res, 'Application is already approved');
  }

  // Update application status
  application.status = 'approved';
  application.reviewedAt = new Date();
  application.reviewedBy = adminId;
  await application.save();

  // Update user's isBD and bdStatus
  await User.findByIdAndUpdate(application.userId, {
    isBD: true,
    bdStatus: 'approved',
  });
  req.app?.get?.('socketService')?.emitUserStatusUpdated?.(String(application.userId), { isBD: true });

  // Ensure record in BD collection
  let bd = await BD.findOne({ userId: application.userId });
  if (!bd) {
    let bdId = Math.floor(100000 + Math.random() * 900000).toString();
    while (await BD.findOne({ bdId })) {
      bdId = Math.floor(100000 + Math.random() * 900000).toString();
    }
    const agency = await Agency.findOne({ ownerId: application.userId });
    const user = await User.findById(application.userId);
    bd = new BD({
      bdId,
      code: bdId,
      userId: application.userId,
      userNumericId: user?.userId ? String(user.userId) : '',
      name: application.fullName,
      email: application.email,
      phone: application.phone,
      agencyId: agency?._id,
      agencyCode: agency?.agencyCode,
      agencyName: agency?.agencyName,
      country: user?.country || 'Bangladesh',
      commissionRate: 8.0,
      monthlyTarget: 50000,
      status: 'active',
      isVerified: true,
    });
    await bd.save();
  } else {
    bd.status = 'active';
    await bd.save();
  }

  return responses.ok(res, 'BD application approved successfully', { application });
});

/**
 * ADMIN: Reject BD Application
 * POST /api/bd/applications/:id/reject
 */
export const rejectBDApplication = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { reason } = req.body;
  const adminId = (req as any).admin?.id || (req as any).user?.id;

  if (!reason) {
    return responses.badRequest(res, 'Rejection reason is required');
  }

  const application = await BDApplication.findById(id);

  if (!application) {
    return responses.notFound(res, 'BD application not found');
  }

  if (application.status === 'rejected') {
    return responses.badRequest(res, 'Application is already rejected');
  }

  // Update application status
  application.status = 'rejected';
  application.rejectionReason = reason;
  application.reviewedAt = new Date();
  application.reviewedBy = adminId;
  await application.save();

  // Update user's isBD status
  await User.findByIdAndUpdate(application.userId, {
    isBD: false,
    bdStatus: 'rejected',
  });

  // If BD member existed, mark suspended/inactive
  await BD.findOneAndUpdate({ userId: application.userId }, { status: 'suspended' });

  return responses.ok(res, 'BD application rejected successfully', { application });
});

/**
 * ADMIN: Delete BD Application
 * DELETE /api/bd/applications/:id
 */
export const deleteBDApplication = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const application = await BDApplication.findById(id);

  if (!application) {
    return responses.notFound(res, 'BD application not found');
  }

  // Reset user's BD status and remove BD member if existed
  await User.findByIdAndUpdate(application.userId, {
    isBD: false,
    bdStatus: 'none',
  });
  await BD.findOneAndDelete({ userId: application.userId });

  await BDApplication.findByIdAndDelete(id);

  return responses.ok(res, 'BD application deleted successfully');
});

/**
 * ADMIN: Get Active BD Members List
 * GET /api/bd/list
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
    const s = new RegExp(String(search).trim(), 'i');
    query.$or = [
      { name: s },
      { email: s },
      { phone: s },
      { bdId: s },
      { agencyName: s },
    ];
  }

  const pageNum = parseInt(page as string, 10) || 1;
  const limitNum = parseInt(limit as string, 10) || 50;
  const skip = (pageNum - 1) * limitNum;

  const [bds, total, activeCount, pendingCount, suspendedCount] = await Promise.all([
    BD.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
    BD.countDocuments(query),
    BD.countDocuments({ status: 'active' }),
    BD.countDocuments({ status: 'pending' }),
    BD.countDocuments({ status: 'suspended' }),
  ]);

  const stats = {
    total: await BD.countDocuments(),
    active: activeCount,
    pending: pendingCount,
    suspended: suspendedCount,
    totalAgencies: bds.reduce((acc, curr) => acc + (curr.agenciesCount || 0), 0),
    totalHosts: bds.reduce((acc, curr) => acc + (curr.hostsCount || 0), 0),
    totalRevenue: bds.reduce((acc, curr) => acc + (curr.monthlyRevenue || 0), 0),
  };

  return responses.ok(res, 'BD list retrieved successfully', {
    bds,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(total / limitNum),
    },
    stats,
  });
});

/**
 * ADMIN: Create Active BD Member Manually
 * POST /api/bd/create
 */
const BD_FORM_FIELDS = [
  'bdId', 'userId', 'userNumericId', 'name', 'email', 'phone', 'whatsapp',
  'agencyId', 'agencyCode', 'agencyName', 'bdmId', 'bdmName', 'country',
  'commissionRate', 'monthlyTarget', 'status',
];

export const createBD = asyncHandler(async (req: Request, res: Response) => {
  const data = (req as AuthenticatedRequest).user?.type === 'employee'
    ? Object.fromEntries(Object.entries(req.body).filter(([field]) => BD_FORM_FIELDS.includes(field)))
    : req.body;

  if (!data.bdId) {
    let bdId = Math.floor(100000 + Math.random() * 900000).toString();
    while (await BD.findOne({ bdId })) {
      bdId = Math.floor(100000 + Math.random() * 900000).toString();
    }
    data.bdId = bdId;
  }
  data.code = data.bdId;

  // Enforce approved Agency Owner assignment when linked to a user
  if (data.userId) {
    const approvedAgency = await Agency.findOne({ ownerId: data.userId, status: 'approved' });
    if (!approvedAgency) {
      return responses.badRequest(res, 'Only approved Agency Owners can be assigned as BD');
    }
    if (!data.agencyId) data.agencyId = approvedAgency._id;
    if (!data.agencyCode) data.agencyCode = approvedAgency.agencyCode;
    if (!data.agencyName) data.agencyName = approvedAgency.agencyName;
  }

  const targetStatus = data.status || 'active';
  data.status = targetStatus;

  const newBD = new BD(data);
  await newBD.save();

  if (data.userId) {
    const isActive = targetStatus === 'active';
    await User.findByIdAndUpdate(data.userId, {
      isBD: isActive,
      bdStatus: isActive ? 'approved' : targetStatus === 'suspended' ? 'rejected' : 'pending',
    });
    req.app?.get?.('socketService')?.emitUserStatusUpdated?.(String(data.userId), { isBD: isActive });
  }

  return responses.created(res, 'BD created successfully', { bd: newBD });
});

/**
 * ADMIN: Update BD Member
 * PUT /api/bd/:id
 */
export const updateBD = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const isEmployee = (req as AuthenticatedRequest).user?.type === 'employee';
  const update = isEmployee
    ? { $set: Object.fromEntries(Object.entries(req.body).filter(([field]) => BD_FORM_FIELDS.includes(field) && field !== 'userId' && field !== 'userNumericId')) }
    : req.body;
  const updated = await BD.findByIdAndUpdate(id, update, { new: true, runValidators: isEmployee });

  if (!updated) {
    return responses.notFound(res, 'BD not found');
  }

  return responses.ok(res, 'BD updated successfully', { bd: updated });
});

/**
 * ADMIN: Update BD Member Status
 * PATCH /api/bd/:id/status
 */
export const updateBDStatus = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status } = req.body;

  const updated = await BD.findByIdAndUpdate(id, { status }, { new: true });

  if (!updated) {
    return responses.notFound(res, 'BD not found');
  }

  if (updated.userId) {
    const isActive = status === 'active';
    await User.findByIdAndUpdate(updated.userId, {
      isBD: isActive,
      bdStatus: isActive ? 'approved' : status === 'suspended' ? 'rejected' : 'pending',
    });
    req.app?.get?.('socketService')?.emitUserStatusUpdated?.(String(updated.userId), { isBD: isActive });
  }

  return responses.ok(res, 'BD status updated successfully', { bd: updated });
});

/**
 * ADMIN: Delete BD Member
 * DELETE /api/bd/member/:id
 */
export const deleteBD = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const bd = await BD.findById(id);

  if (bd && bd.userId) {
    await User.findByIdAndUpdate(bd.userId, {
      isBD: false,
      bdStatus: 'none',
    });
    // Clean up any BD applications for this user so they can apply afresh
    await BDApplication.deleteMany({ userId: bd.userId });
    req.app?.get?.('socketService')?.emitUserStatusUpdated?.(String(bd.userId), { isBD: false });
  }

  await BD.findByIdAndDelete(id);

  return responses.ok(res, 'BD deleted successfully');
});

/**
 * ADMIN: Get Eligible Agency Owners for BD
 * GET /api/bd/eligible-agency-owners
 */
export const getEligibleAgencyOwnersForBD = asyncHandler(async (_req: Request, res: Response) => {
  const agencies = await Agency.find({ status: 'approved' }).populate(
    'ownerId',
    'userId username fullName email phone country'
  );

  const existingBDs = await BD.find().select('userId');
  const existingUserIds = new Set(existingBDs.map((b) => (b.userId ? String(b.userId) : '')));

  const eligible = agencies
    .filter((a) => a.ownerId && !existingUserIds.has(String((a.ownerId as any)._id)))
    .map((a) => {
      const u = a.ownerId as any;
      return {
        userId: String(u._id),
        userNumericId: u.userId ? String(u.userId) : '',
        name: u.fullName || u.username || 'Agency Owner',
        email: u.email || '',
        phone: u.phone || '',
        whatsapp: u.phone || '',
        country: u.country || 'Bangladesh',
        agencyId: String(a._id),
        agencyCode: a.agencyCode || '',
        agencyName: a.agencyName || '',
        isVerified: true,
        totalHosts: 0,
      };
    });

  return responses.ok(res, 'Eligible agency owners retrieved', eligible);
});

/**
 * BD: Get Pending Agency Join Requests
 * GET /api/bd/pending-agencies
 */
export const getPendingAgencies = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?.id || (req as any).user?._id;

  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId);

  const bd = await BD.findOne({
    $or: [
      { userId },
      ...(user?.userId ? [{ userNumericId: String(user.userId) }, { bdId: String(user.userId) }, { code: String(user.userId) }] : []),
      ...(user?.email ? [{ email: user.email }] : []),
      ...(user?.phone ? [{ phone: user.phone }] : []),
    ],
  });

  if (!bd) {
    return responses.ok(res, 'No BD record found', []);
  }

  const pendingAgencies = await Agency.find({
    $or: [
      { bdId: bd._id },
      { bdCode: bd.bdId },
      ...(bd.code ? [{ bdCode: bd.code }] : []),
      ...(bd.userNumericId ? [{ bdCode: bd.userNumericId }] : []),
      ...(bd.agencyCode ? [{ bdCode: bd.agencyCode }] : []),
      ...(bd.bdId ? [{ bdCode: new RegExp(`^${bd.bdId}$`, 'i') }] : []),
    ],
    bdJoinStatus: 'pending',
  }).select('agencyCode agencyName ownerName ownerPhone ownerEmail expectedHosts bdJoinStatus createdAt');

  return responses.ok(res, 'Pending agencies retrieved successfully', pendingAgencies);
});

/**
 * BD: Approve Agency Join Request
 * POST /api/bd/agencies/:agencyId/approve
 */
export const approveAgencyJoinRequest = asyncHandler(async (req: Request, res: Response) => {
  const { agencyId } = req.params;
  const userId = (req as any).user?.id || (req as any).user?._id;
  const isAdmin = (req as any).user?.role === 'admin' || (req as any).user?.role === 'superadmin';

  const agency = await Agency.findById(agencyId);
  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  const bd = await BD.findOne({ userId });
  const ownsAgency =
    bd &&
    ((agency.bdId && agency.bdId.toString() === bd._id.toString()) ||
      (agency.bdCode && (agency.bdCode === bd.bdId || agency.bdCode === bd.code)));
  if (!isAdmin && !ownsAgency) {
    return responses.forbidden(res, 'You are not authorized to approve this agency request');
  }

  agency.bdJoinStatus = 'approved';
  await agency.save();

  // Increment total agencies count for BD
  if (bd) {
    const liveAgenciesCount = await Agency.countDocuments({
      $or: [{ bdId: bd._id }, { bdCode: bd.bdId }],
      bdJoinStatus: 'approved',
    });
    bd.agenciesCount = liveAgenciesCount;
    await bd.save();
  }

  return responses.ok(res, `Agency "${agency.agencyName}" approved under BD successfully! 🎉`, { agency });
});

/**
 * BD: Reject Agency Join Request
 * POST /api/bd/agencies/:agencyId/reject
 */
export const rejectAgencyJoinRequest = asyncHandler(async (req: Request, res: Response) => {
  const { agencyId } = req.params;
  const userId = (req as any).user?.id || (req as any).user?._id;
  const isAdmin = (req as any).user?.role === 'admin' || (req as any).user?.role === 'superadmin';

  const agency = await Agency.findById(agencyId);
  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  const bd = await BD.findOne({ userId });
  const ownsAgency =
    bd &&
    ((agency.bdId && agency.bdId.toString() === bd._id.toString()) ||
      (agency.bdCode && (agency.bdCode === bd.bdId || agency.bdCode === bd.code)));
  if (!isAdmin && !ownsAgency) {
    return responses.forbidden(res, 'You are not authorized to reject this agency request');
  }

  agency.bdJoinStatus = 'rejected';
  await agency.save();

  return responses.ok(res, `Agency request for "${agency.agencyName}" rejected.`, { agency });
});

/**
 * BD: Send Join Request to BDM
 * POST /api/bd/join-bdm
 */
export const requestJoinBDM = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  const { bdmCode } = req.body;

  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  if (!bdmCode || typeof bdmCode !== 'string' || bdmCode.trim().length === 0) {
    return responses.badRequest(res, 'Please provide a valid BDM Code');
  }

  const cleanBdmCode = bdmCode.trim();
  const codeRegex = new RegExp(`^${cleanBdmCode.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}$`, 'i');

  const user = await User.findById(userId);

  const bd = await BD.findOne({
    $or: [
      { userId },
      ...(user?.userId ? [{ userNumericId: String(user.userId) }, { bdId: String(user.userId) }, { code: String(user.userId) }] : []),
      ...(user?.email ? [{ email: user.email }] : []),
    ],
  });

  if (!bd) {
    return responses.badRequest(res, 'You do not have an approved BD leader account');
  }

  // Find target BDM Director by bdmId or code or userNumericId or _id or associated User
  let bdm = null;
  if (mongoose.Types.ObjectId.isValid(cleanBdmCode)) {
    bdm = await BDM.findById(cleanBdmCode);
  }

  if (!bdm) {
    bdm = await BDM.findOne({
      $or: [
        { bdmId: codeRegex },
        { code: codeRegex },
        { userNumericId: cleanBdmCode },
      ],
    });
  }

  // Also check by searching User by numeric userId or username
  if (!bdm) {
    const targetUser = await User.findOne({
      $or: [
        ...(isNaN(Number(cleanBdmCode)) ? [] : [{ userId: Number(cleanBdmCode) }]),
        { username: codeRegex },
      ],
    });
    if (targetUser) {
      bdm = await BDM.findOne({
        $or: [
          { userId: targetUser._id },
          { email: targetUser.email },
          ...(targetUser.userId ? [{ userNumericId: String(targetUser.userId) }] : []),
        ],
      });
    }
  }

  if (!bdm) {
    return responses.notFound(res, `BDM Director with code "${cleanBdmCode}" not found`);
  }

  bd.bdmCode = bdm.bdmId || bdm.code;
  bd.bdmId = bdm._id as any;
  bd.joinedBDMName = bdm.name;
  bd.bdmJoinStatus = 'pending';
  await bd.save();

  return responses.ok(res, `BDM join request sent to Director ${bdm.name} (${bdm.bdmId}) successfully! ⏳`, {
    bd,
    bdm,
  });
});

/**
 * BD: Cancel BDM Join Request
 * POST /api/bd/cancel-bdm-join
 */
export const cancelBDMJoinRequest = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId);

  const bd = await BD.findOne({
    $or: [
      { userId },
      ...(user?.userId ? [{ userNumericId: String(user.userId) }] : []),
    ],
  });

  if (!bd) {
    return responses.badRequest(res, 'You do not have an approved BD leader account');
  }

  bd.bdmJoinStatus = 'none';
  bd.bdmCode = undefined;
  bd.bdmId = undefined;
  bd.joinedBDMName = undefined;
  await bd.save();

  return responses.ok(res, 'BDM join request cancelled successfully.', { bd });
});



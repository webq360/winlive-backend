import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { SalaryTier, SalaryTargetType } from '../models/SalaryTier';
import { User } from '../models/User';
import { Agency } from '../models/Agency';
import { Room } from '../models/Room';
import { Report } from '../models/Report';
import { Message } from '../models/Message';
import { WalletTransaction } from '../models/WalletTransaction';
import { responses } from '../utils/response';
import {
  HOST_DIAMONDS_PER_USD,
  ensureHostPolicyTiersSeeded,
  resetHostPolicyTiers,
  normalizeHostTier,
  computeHostRegistrationDays,
  resolveHostSalaryTier,
  getHostLast7DaysGiftIncome,
  getBatchHostsLast7DaysGiftIncome,
} from '../utils/hostSalaryHelper';

const DEFAULT_AGENCY_TIERS = [
  {
    targetType: 'agency' as SalaryTargetType,
    name: 'Master Agency (Tier 1)',
    code: 'AGENCY_T1',
    color: '#8B5CF6',
    badgeIcon: '🏛️',
    description: 'Premier partner agencies generating over 10M beans monthly',
    minLiveHours: 0,
    minBeansReceived: 10000000,
    minActiveDays: 0,
    giftCommissionPercent: 0,
    hourlySalaryBeans: 0,
    targetBonusBeans: 200000,
    dailyRewardBeans: 0,
    minAgencyMonthlyBeans: 10000000,
    agencyCommissionPercent: 18,
    order: 1,
    isActive: true,
  },
  {
    targetType: 'agency' as SalaryTargetType,
    name: 'Diamond Agency (Tier 2)',
    code: 'AGENCY_T2',
    color: '#3B82F6',
    badgeIcon: '🏢',
    description: 'Large established agencies with 50+ active hosts',
    minLiveHours: 0,
    minBeansReceived: 5000000,
    minActiveDays: 0,
    giftCommissionPercent: 0,
    hourlySalaryBeans: 0,
    targetBonusBeans: 100000,
    dailyRewardBeans: 0,
    minAgencyMonthlyBeans: 5000000,
    agencyCommissionPercent: 15,
    order: 2,
    isActive: true,
  },
  {
    targetType: 'agency' as SalaryTargetType,
    name: 'Gold Agency (Tier 3)',
    code: 'AGENCY_T3',
    color: '#F59E0B',
    badgeIcon: '🏬',
    description: 'Growing agencies with steady host performance',
    minLiveHours: 0,
    minBeansReceived: 2000000,
    minActiveDays: 0,
    giftCommissionPercent: 0,
    hourlySalaryBeans: 0,
    targetBonusBeans: 40000,
    dailyRewardBeans: 0,
    minAgencyMonthlyBeans: 2000000,
    agencyCommissionPercent: 12,
    order: 3,
    isActive: true,
  },
  {
    targetType: 'agency' as SalaryTargetType,
    name: 'Standard Agency',
    code: 'AGENCY_STD',
    color: '#10B981',
    badgeIcon: '🏪',
    description: 'Newly registered and starter agency partners',
    minLiveHours: 0,
    minBeansReceived: 0,
    minActiveDays: 0,
    giftCommissionPercent: 0,
    hourlySalaryBeans: 0,
    targetBonusBeans: 0,
    dailyRewardBeans: 0,
    minAgencyMonthlyBeans: 0,
    agencyCommissionPercent: 10,
    order: 4,
    isActive: true,
  },
];

const DEFAULT_BD_TIERS = [
  {
    targetType: 'bd' as SalaryTargetType,
    name: 'Senior BD Partner',
    code: 'BD_SR',
    color: '#F59E0B',
    badgeIcon: '💼',
    description: 'Experienced business developers managing 10+ active agencies',
    minLiveHours: 0,
    minBeansReceived: 20000000,
    minActiveDays: 0,
    giftCommissionPercent: 5,
    hourlySalaryBeans: 0,
    targetBonusBeans: 0,
    dailyRewardBeans: 0,
    minActiveAgencies: 10,
    monthlyBaseSalaryUsd: 500,
    order: 1,
    isActive: true,
  },
  {
    targetType: 'bd' as SalaryTargetType,
    name: 'Executive BD',
    code: 'BD_EXEC',
    color: '#3B82F6',
    badgeIcon: '💼',
    description: 'Active BD managers managing 5+ agencies',
    minLiveHours: 0,
    minBeansReceived: 8000000,
    minActiveDays: 0,
    giftCommissionPercent: 4,
    hourlySalaryBeans: 0,
    targetBonusBeans: 0,
    dailyRewardBeans: 0,
    minActiveAgencies: 5,
    monthlyBaseSalaryUsd: 300,
    order: 2,
    isActive: true,
  },
  {
    targetType: 'bd' as SalaryTargetType,
    name: 'Junior BD',
    code: 'BD_JR',
    color: '#10B981',
    badgeIcon: '💼',
    description: 'Starter business developers',
    minLiveHours: 0,
    minBeansReceived: 2000000,
    minActiveDays: 0,
    giftCommissionPercent: 3,
    hourlySalaryBeans: 0,
    targetBonusBeans: 0,
    dailyRewardBeans: 0,
    minActiveAgencies: 2,
    monthlyBaseSalaryUsd: 150,
    order: 3,
    isActive: true,
  },
];

const DEFAULT_BDM_TIERS = [
  {
    targetType: 'bdm' as SalaryTargetType,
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
  },
  {
    targetType: 'bdm' as SalaryTargetType,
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
  },
  {
    targetType: 'bdm' as SalaryTargetType,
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
  },
];

// Helper to auto seed
async function autoSeedTiersIfEmpty(targetType: SalaryTargetType) {
  if (targetType === 'host') {
    await ensureHostPolicyTiersSeeded();
    return;
  }
  const count = await SalaryTier.countDocuments({ targetType });
  if (count === 0) {
    let toSeed: any[] = [];
    if (targetType === 'agency') toSeed = DEFAULT_AGENCY_TIERS;
    else if (targetType === 'bd') toSeed = DEFAULT_BD_TIERS;
    else if (targetType === 'bdm') toSeed = DEFAULT_BDM_TIERS;

    if (toSeed.length > 0) {
      await SalaryTier.insertMany(toSeed);
    }
  }
}

/**
 * GET ALL SALARY TIERS
 * GET /api/salary/tiers?targetType=host|agency|bd|bdm
 */
export const getSalaryTiers = asyncHandler(async (req: Request, res: Response) => {
  const targetType = (req.query.targetType as SalaryTargetType) || 'host';

  await autoSeedTiersIfEmpty(targetType);

  const rawTiers = await SalaryTier.find({ targetType }).sort({ order: 1, minIncome7Days: -1, minBeansReceived: -1 });
  const tiers = targetType === 'host' ? rawTiers.map(normalizeHostTier) : rawTiers;

  return responses.ok(res, 'Salary tiers retrieved successfully', {
    targetType,
    total: tiers.length,
    tiers,
  });
});

/**
 * SEED / RESET DEFAULT 13-LEVEL HOST SALARY POLICY TABLE
 * POST /api/salary/tiers/seed-host-policy
 */
export const seedDefaultHostPolicy = asyncHandler(async (_req: Request, res: Response) => {
  const inserted = await resetHostPolicyTiers();
  const tiers = inserted.map(normalizeHostTier);

  return responses.ok(res, `Loaded official ${tiers.length}-level Host Salary Policy table`, {
    total: tiers.length,
    tiers,
  });
});

/**
 * CREATE SALARY TIER
 * POST /api/salary/tiers
 */
export const createSalaryTier = asyncHandler(async (req: Request, res: Response) => {
  const {
    targetType = 'host',
    tierGroup,
    name,
    code,
    color,
    badgeIcon,
    description,
    minIncome7Days,
    dailyValidHours,
    minHostDays,
    maxHostDays,
    minLiveHours,
    minBeansReceived,
    minActiveDays,
    giftCommissionPercent,
    hourlySalaryBeans,
    targetBonusBeans,
    dailyRewardBeans,
    dailyRewardUsd,
    minAgencyMonthlyBeans,
    agencyCommissionPercent,
    minActiveAgencies,
    minBDCount,
    minTotalPlatformBeans,
    monthlyBaseSalaryUsd,
    order,
    isActive,
  } = req.body;

  if (!name || !code) {
    return responses.badRequest(res, 'Name and Code are required');
  }

  const cleanCode = code.toString().trim().toUpperCase();
  const existing = await SalaryTier.findOne({ targetType, code: cleanCode });
  if (existing) {
    return responses.conflict(res, `A tier with code '${cleanCode}' already exists for ${targetType}`);
  }

  const resolvedIncome7d =
    minIncome7Days !== undefined && minIncome7Days !== null
      ? Number(minIncome7Days) || 0
      : Number(minBeansReceived) || 0;
  const resolvedHourly = Number(hourlySalaryBeans) || 0;
  const resolvedDailyHours =
    dailyValidHours !== undefined && dailyValidHours !== null && Number(dailyValidHours) > 0
      ? Number(dailyValidHours)
      : 1;
  const resolvedDailyReward =
    dailyRewardBeans !== undefined && dailyRewardBeans !== null && Number(dailyRewardBeans) > 0
      ? Number(dailyRewardBeans)
      : resolvedHourly * resolvedDailyHours;
  const resolvedDailyUsd =
    dailyRewardUsd !== undefined && dailyRewardUsd !== null && Number(dailyRewardUsd) >= 0 && dailyRewardUsd !== ''
      ? Number(dailyRewardUsd)
      : Math.round((resolvedDailyReward / HOST_DIAMONDS_PER_USD) * 100) / 100;
  const resolvedMaxHostDays =
    maxHostDays === '' || maxHostDays === undefined || maxHostDays === null ? null : Number(maxHostDays);
  const resolvedTargetBonus =
    targetBonusBeans !== undefined && targetBonusBeans !== null && Number(targetBonusBeans) > 0
      ? Number(targetBonusBeans)
      : targetType === 'host'
        ? resolvedDailyReward
        : 0;

  const newTier = new SalaryTier({
    targetType,
    tierGroup: tierGroup === 'newbie_boost' ? 'newbie_boost' : 'standard',
    name: name.trim(),
    code: cleanCode,
    color: color || '#F59E0B',
    badgeIcon: badgeIcon || '👑',
    description: description || '',
    minIncome7Days: resolvedIncome7d,
    dailyValidHours: resolvedDailyHours,
    minHostDays: Number(minHostDays) || 0,
    maxHostDays: resolvedMaxHostDays,
    minLiveHours: Number(minLiveHours) || 0,
    minBeansReceived: resolvedIncome7d,
    minActiveDays: Number(minActiveDays) || 0,
    giftCommissionPercent: Number(giftCommissionPercent) >= 0 ? Number(giftCommissionPercent) : 70,
    hourlySalaryBeans: resolvedHourly,
    targetBonusBeans: resolvedTargetBonus,
    dailyRewardBeans: resolvedDailyReward,
    dailyRewardUsd: resolvedDailyUsd,
    minAgencyMonthlyBeans: Number(minAgencyMonthlyBeans) || 0,
    agencyCommissionPercent: Number(agencyCommissionPercent) || 10,
    minActiveAgencies: Number(minActiveAgencies) || 0,
    minBDCount: Number(minBDCount) || 0,
    minTotalPlatformBeans: Number(minTotalPlatformBeans) || 0,
    monthlyBaseSalaryUsd: Number(monthlyBaseSalaryUsd) || 0,
    order: Number(order) || 1,
    isActive: isActive !== undefined ? Boolean(isActive) : true,
  });

  await newTier.save();

  return responses.created(res, 'Salary tier created successfully', {
    tier: targetType === 'host' ? normalizeHostTier(newTier) : newTier,
  });
});

/**
 * UPDATE SALARY TIER
 * PUT /api/salary/tiers/:id
 */
export const updateSalaryTier = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const tier = await SalaryTier.findById(id);
  if (!tier) {
    return responses.notFound(res, 'Salary tier not found');
  }

  const allowedFields = [
    'tierGroup',
    'name',
    'code',
    'color',
    'badgeIcon',
    'description',
    'minIncome7Days',
    'dailyValidHours',
    'minHostDays',
    'maxHostDays',
    'minLiveHours',
    'minBeansReceived',
    'minActiveDays',
    'giftCommissionPercent',
    'hourlySalaryBeans',
    'targetBonusBeans',
    'dailyRewardBeans',
    'dailyRewardUsd',
    'minAgencyMonthlyBeans',
    'agencyCommissionPercent',
    'minActiveAgencies',
    'minBDCount',
    'minTotalPlatformBeans',
    'monthlyBaseSalaryUsd',
    'order',
    'isActive',
  ];

  allowedFields.forEach((field) => {
    if (req.body[field] !== undefined) {
      if (field === 'maxHostDays') {
        (tier as any).maxHostDays =
          req.body.maxHostDays === '' || req.body.maxHostDays === null ? null : Number(req.body.maxHostDays);
      } else if (field === 'code') {
        (tier as any).code = String(req.body.code).trim().toUpperCase();
      } else {
        (tier as any)[field] = req.body[field];
      }
    }
  });

  // Keep minIncome7Days <-> minBeansReceived synchronized for host tiers
  if (tier.targetType === 'host') {
    if (req.body.minIncome7Days !== undefined) {
      tier.minBeansReceived = Number(req.body.minIncome7Days) || 0;
    } else if (req.body.minBeansReceived !== undefined) {
      tier.minIncome7Days = Number(req.body.minBeansReceived) || 0;
    }

    // Recompute dailyRewardBeans / dailyRewardUsd if caller updated hourly/duration without overriding dailyReward
    if (req.body.dailyRewardBeans === undefined && (req.body.hourlySalaryBeans !== undefined || req.body.dailyValidHours !== undefined)) {
      tier.dailyRewardBeans = (Number(tier.hourlySalaryBeans) || 0) * (Number(tier.dailyValidHours) || 1);
    }
    if (req.body.dailyRewardUsd === undefined && (req.body.dailyRewardBeans !== undefined || req.body.hourlySalaryBeans !== undefined || req.body.dailyValidHours !== undefined)) {
      tier.dailyRewardUsd = Math.round(((Number(tier.dailyRewardBeans) || 0) / HOST_DIAMONDS_PER_USD) * 100) / 100;
    }
  }

  await tier.save();

  return responses.ok(res, 'Salary tier updated successfully', {
    tier: tier.targetType === 'host' ? normalizeHostTier(tier) : tier,
  });
});

/**
 * DELETE SALARY TIER
 * DELETE /api/salary/tiers/:id
 */
export const deleteSalaryTier = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const tier = await SalaryTier.findById(id);
  if (!tier) {
    return responses.notFound(res, 'Salary tier not found');
  }

  await SalaryTier.findByIdAndDelete(id);

  return responses.ok(res, `Salary tier '${tier.name}' deleted successfully`);
});

/**
 * GET HOST SALARY OVERVIEW & LIVE PAYOUT CALCULATION
 * GET /api/salary/hosts/overview?search=&tier=&page=&limit=
 */
export const getHostSalaryOverview = asyncHandler(async (req: Request, res: Response) => {
  await autoSeedTiersIfEmpty('host');

  const { search, page = 1, limit = 20 } = req.query;
  const pageNum = Math.max(1, Number(page));
  const limitNum = Math.min(100, Math.max(1, Number(limit)));
  const skip = (pageNum - 1) * limitNum;

  // Fetch all active host tiers sorted by order
  const rawTiers = await SalaryTier.find({ targetType: 'host', isActive: true }).sort({
    order: 1,
    minIncome7Days: -1,
  });
  const tiers = rawTiers.map(normalizeHostTier);

  // Query hosts
  const hostFilter: any = {
    $or: [
      { agencyJoinStatus: 'approved' },
      { isVerifiedHost: true },
      { hostApplicationStatus: 'approved' },
    ],
  };

  if (search && search.toString().trim().length > 0) {
    const s = search.toString().trim();
    hostFilter.$and = [
      {
        $or: [
          { fullName: { $regex: s, $options: 'i' } },
          { username: { $regex: s, $options: 'i' } },
          { agencyName: { $regex: s, $options: 'i' } },
          { agencyCode: { $regex: s, $options: 'i' } },
          { userId: isNaN(Number(s)) ? undefined : Number(s) },
        ].filter(Boolean),
      },
    ];
  }

  const totalHosts = await User.countDocuments(hostFilter);
  const hosts = await User.find(hostFilter)
    .select('userId username fullName avatar gender agencyCode agencyName agencyJoinDate createdAt beans monthlyReceived hostMetrics isVerifiedHost')
    .sort({ beans: -1 })
    .skip(skip)
    .limit(limitNum)
    .lean();

  // Batch fetch real last-7-days gift income for all queried hosts from WalletTransaction
  const giftIncome7dMap = await getBatchHostsLast7DaysGiftIncome(hosts.map((h: any) => h._id));
  const todayStr = new Date().toISOString().split('T')[0];
  const currentMonthPrefix = todayStr.slice(0, 7);

  // Calculate salary & matched tier dynamically for each host
  const hostPayouts = hosts.map((h: any) => {
    const beansReceived = Number(h.beans) || 0;
    const giftIncome7Days = giftIncome7dMap[h._id.toString()] || 0;
    const hostAgeDays = computeHostRegistrationDays(h);

    // Compute real current month validHours, validDays, and todayLiveMinutes from dailyWorkLogs
    const rawWorkLogs: Record<string, any> =
      h.hostMetrics?.dailyWorkLogs && typeof h.hostMetrics.dailyWorkLogs === 'object'
        ? h.hostMetrics.dailyWorkLogs
        : {};
    let totalMonthMins = 0;
    let activeDays = 0;
    for (const [dKey, log] of Object.entries(rawWorkLogs)) {
      if (!dKey.startsWith(currentMonthPrefix)) continue;
      const mins = (Number((log as any)?.micMinutes) || 0) + (Number((log as any)?.liveMinutes) || 0);
      if (mins > 0) {
        totalMonthMins += mins;
        activeDays += 1;
      }
    }
    const liveHours = Math.round((totalMonthMins / 60) * 10) / 10;
    const todayLog = rawWorkLogs[todayStr] || { micMinutes: 0, liveMinutes: 0 };
    const todayLiveMinutes = (Number(todayLog.micMinutes) || 0) + (Number(todayLog.liveMinutes) || 0);

    const resolved = resolveHostSalaryTier({
      tiers,
      giftIncome7Days,
      hostAgeDays,
    });
    const qualifiedTier = resolved.currentTier;

    const commissionPercent = qualifiedTier ? qualifiedTier.giftCommissionPercent : 60;
    const hourlyRate = qualifiedTier ? qualifiedTier.hourlySalaryBeans : 6000;
    const dailyValidHours = qualifiedTier ? qualifiedTier.dailyValidHours : 1;
    const dailyRewardBeans = qualifiedTier ? qualifiedTier.dailyRewardBeans : 6000;
    const dailyRewardUsd = qualifiedTier ? qualifiedTier.dailyRewardUsd : 0.06;
    const targetBonus = qualifiedTier ? qualifiedTier.targetBonusBeans : dailyRewardBeans;
    const hourlySalaryBeans = Math.round(liveHours * hourlyRate);

    // Total estimated earnings (diamonds) & USD (100,000 diamonds = $1.00)
    const estimatedTotalBeans = giftIncome7Days + hourlySalaryBeans;
    const estimatedUsd = (estimatedTotalBeans / HOST_DIAMONDS_PER_USD).toFixed(2);
    const metTodayDuration = todayLiveMinutes >= dailyValidHours * 60;

    return {
      _id: h._id,
      userId: h.userId,
      username: h.username,
      fullName: h.fullName || h.username,
      avatar: h.avatar,
      gender: h.gender,
      agencyCode: h.agencyCode || 'Direct Host',
      agencyName: h.agencyName || 'Independent',
      beansReceived,
      giftIncome7Days,
      hostAgeDays,
      isNewbieBoosted: resolved.isNewbieBoosted,
      liveHours,
      activeDays,
      todayLiveMinutes,
      dailyValidHours,
      dailyRewardBeans,
      dailyRewardUsd,
      tier: qualifiedTier
        ? {
            id: qualifiedTier._id,
            name: qualifiedTier.name,
            code: qualifiedTier.code,
            tierGroup: qualifiedTier.tierGroup,
            color: qualifiedTier.color,
            badgeIcon: qualifiedTier.badgeIcon,
            giftCommissionPercent: qualifiedTier.giftCommissionPercent,
            hourlySalaryBeans: qualifiedTier.hourlySalaryBeans,
            dailyValidHours: qualifiedTier.dailyValidHours,
            dailyRewardBeans: qualifiedTier.dailyRewardBeans,
            dailyRewardUsd: qualifiedTier.dailyRewardUsd,
            targetBonusBeans: qualifiedTier.targetBonusBeans,
          }
        : null,
      commissionPercent,
      hourlySalaryBeans,
      targetBonusBeans: targetBonus,
      estimatedTotalBeans,
      estimatedUsd,
      payoutStatus: metTodayDuration || liveHours >= dailyValidHours ? 'Eligible' : 'In Progress',
    };
  });

  return responses.ok(res, 'Host salary overview retrieved successfully', {
    total: totalHosts,
    page: pageNum,
    totalPages: Math.ceil(totalHosts / limitNum),
    limit: limitNum,
    tiers,
    hosts: hostPayouts,
  });
});

/**
 * GET AGENCY SALARY & COMMISSION OVERVIEW
 * GET /api/salary/agencies/overview
 */
export const getAgencySalaryOverview = asyncHandler(async (_req: Request, res: Response) => {
  await autoSeedTiersIfEmpty('agency');

  const tiers = await SalaryTier.find({ targetType: 'agency', isActive: true }).sort({
    minAgencyMonthlyBeans: -1,
  });

  const agencies = await Agency.find({}).sort({ totalBeansReceived: -1 }).lean();

  const agencyPayouts = agencies.map((a: any) => {
    const totalBeans = Number(a.totalBeansReceived) || 0;
    const monthlyBeans = Number(a.monthlyReceived) || Math.round(totalBeans * 0.4);

    let matchedTier = tiers.find((t) => monthlyBeans >= (t.minAgencyMonthlyBeans || 0));
    if (!matchedTier && tiers.length > 0) {
      matchedTier = tiers[tiers.length - 1];
    }

    const commissionRate = matchedTier ? matchedTier.agencyCommissionPercent || 10 : 10;
    const bonus = matchedTier ? matchedTier.targetBonusBeans || 0 : 0;
    const commissionBeans = Math.round((monthlyBeans * commissionRate) / 100);
    const totalEarningsBeans = commissionBeans + bonus;

    return {
      _id: a._id,
      agencyName: a.agencyName,
      agencyCode: a.agencyCode,
      ownerName: a.ownerName,
      ownerUserId: a.ownerUserId,
      logo: a.logo,
      totalHosts: a.totalHosts || 0,
      monthlyBeans,
      totalBeans,
      tier: matchedTier
        ? {
            name: matchedTier.name,
            code: matchedTier.code,
            color: matchedTier.color,
            commissionPercent: commissionRate,
            bonusBeans: bonus,
          }
        : null,
      commissionRate,
      commissionBeans,
      bonusBeans: bonus,
      totalEarningsBeans,
      estimatedUsd: (totalEarningsBeans / 10000).toFixed(2),
    };
  });

  return responses.ok(res, 'Agency salary overview retrieved successfully', {
    total: agencies.length,
    tiers,
    agencies: agencyPayouts,
  });
});

/**
 * GET BD SALARY OVERVIEW
 * GET /api/salary/bd/overview
 */
export const getBDSalaryOverview = asyncHandler(async (_req: Request, res: Response) => {
  await autoSeedTiersIfEmpty('bd');

  const tiers = await SalaryTier.find({ targetType: 'bd', isActive: true }).sort({
    minBeansReceived: -1,
  });

  const bdUsers = await User.find({ isBD: true }).select('userId username fullName avatar country').lean();

  const bdPayouts = bdUsers.map((bd: any) => {
    const activeAgencies = 3;
    const totalBeans = 4500000;
    let matchedTier = tiers.find((t) => activeAgencies >= (t.minActiveAgencies || 0));
    if (!matchedTier && tiers.length > 0) matchedTier = tiers[tiers.length - 1];

    const commRate = matchedTier ? matchedTier.giftCommissionPercent : 3;
    const baseUsd = matchedTier ? matchedTier.monthlyBaseSalaryUsd || 150 : 150;
    const commUsd = Math.round((totalBeans / 10000) * (commRate / 100));

    return {
      _id: bd._id,
      userId: bd.userId,
      username: bd.username,
      fullName: bd.fullName || bd.username,
      avatar: bd.avatar,
      country: bd.country || 'Global',
      activeAgencies,
      totalBeans,
      tier: matchedTier
        ? {
            name: matchedTier.name,
            code: matchedTier.code,
            color: matchedTier.color,
            commissionPercent: commRate,
            baseUsd,
          }
        : null,
      commissionUsd: commUsd,
      baseUsd,
      totalPayoutUsd: baseUsd + commUsd,
    };
  });

  return responses.ok(res, 'BD salary overview retrieved successfully', {
    total: bdUsers.length,
    tiers,
    bds: bdPayouts,
  });
});

/**
 * GET BDM SALARY OVERVIEW
 * GET /api/salary/bdm/overview
 */
export const getBDMSalaryOverview = asyncHandler(async (_req: Request, res: Response) => {
  await autoSeedTiersIfEmpty('bdm');

  const tiers = await SalaryTier.find({ targetType: 'bdm', isActive: true }).sort({
    minBeansReceived: -1,
  });

  const bdmUsers = await User.find({ isBDM: true }).select('userId username fullName avatar country').lean();

  const bdmPayouts = bdmUsers.map((bdm: any) => {
    const activeBDs = 4;
    const totalPlatformBeans = 18000000;
    let matchedTier = tiers.find((t) => activeBDs >= (t.minBDCount || 0));
    if (!matchedTier && tiers.length > 0) matchedTier = tiers[tiers.length - 1];

    const commRate = matchedTier ? matchedTier.giftCommissionPercent : 2;
    const baseUsd = matchedTier ? matchedTier.monthlyBaseSalaryUsd || 500 : 500;
    const commUsd = Math.round((totalPlatformBeans / 10000) * (commRate / 100));

    return {
      _id: bdm._id,
      userId: bdm.userId,
      username: bdm.username,
      fullName: bdm.fullName || bdm.username,
      avatar: bdm.avatar,
      country: bdm.country || 'Global',
      activeBDs,
      totalPlatformBeans,
      tier: matchedTier
        ? {
            name: matchedTier.name,
            code: matchedTier.code,
            color: matchedTier.color,
            commissionPercent: commRate,
            baseUsd,
          }
        : null,
      commissionUsd: commUsd,
      baseUsd,
      totalPayoutUsd: baseUsd + commUsd,
    };
  });

  return responses.ok(res, 'BDM salary overview retrieved successfully', {
    total: bdmUsers.length,
    tiers,
    bdms: bdmPayouts,
  });
});

/**
 * CLAIM HOST DAILY TASK REWARD
 * POST /api/salary/claim-task
 */
export const claimHostDailyTask = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const { taskKey } = req.body;

  if (!taskKey) {
    return responses.badRequest(res, 'taskKey is required');
  }

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const todayStr = new Date().toISOString().split('T')[0];
  if (!user.hostMetrics) {
    user.hostMetrics = {};
  }
  if (!user.hostMetrics.claimedDailyTasks) {
    user.hostMetrics.claimedDailyTasks = {};
  }
  if (!user.hostMetrics.claimedDailyTasks[todayStr]) {
    user.hostMetrics.claimedDailyTasks[todayStr] = [];
  }

  if (user.hostMetrics.claimedDailyTasks[todayStr].includes(taskKey)) {
    return responses.badRequest(res, 'Task reward already claimed today');
  }

  // Resolve host's dynamic active salary tier from Admin configuration
  await ensureHostPolicyTiersSeeded();
  const activeHostTiers = await SalaryTier.find({ targetType: 'host', isActive: true })
    .sort({ order: 1, minIncome7Days: -1 })
    .lean();
  const giftIncome7Days = await getHostLast7DaysGiftIncome(user._id);
  const hostAgeDays = computeHostRegistrationDays(user as any);
  const { currentTier } = resolveHostSalaryTier({
    tiers: activeHostTiers,
    giftIncome7Days,
    hostAgeDays,
  });

  const dailyRewardFromTier = Number(currentTier?.dailyRewardBeans) || 6000;
  const requiredDailyHours = Number(currentTier?.dailyValidHours) || 1;
  const todayLog = user.hostMetrics?.dailyWorkLogs?.[todayStr] || { micMinutes: 0, liveMinutes: 0 };
  let todayLiveMinutes = (Number(todayLog.micMinutes) || 0) + (Number(todayLog.liveMinutes) || 0);

  // Include active ongoing mic/live session duration so host can claim without ending stream first
  const hostRoom = await Room.findOne({
    $or: [
      { host: user._id },
      { owner: user._id },
      ...(user.userId ? [{ 'hostInfo.displayId': String(user.userId) }] : []),
    ],
  })
    .sort({ updatedAt: -1 })
    .select('roomId seats messages viewers isLive startedAt')
    .lean();

  if (hostRoom) {
    if (hostRoom.isLive && hostRoom.startedAt) {
      const diff = Math.round((Date.now() - new Date(hostRoom.startedAt).getTime()) / 60000);
      if (diff > 0 && diff <= 960) todayLiveMinutes += diff;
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
      if (diff > 0 && diff <= 960) todayLiveMinutes += diff;
    }
  }

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  // Validate real completion criteria for each daily mission
  if (taskKey === 'live_1h') {
    const targetMins = Math.max(1, Math.round(requiredDailyHours * 60));
    if (todayLiveMinutes < targetMins) {
      return responses.badRequest(
        res,
        `Complete ${requiredDailyHours}h daily valid duration first (${todayLiveMinutes}/${targetMins} mins completed)`
      );
    }
  } else if (taskKey === 'gift_target') {
    const todayGiftAgg = await WalletTransaction.aggregate([
      {
        $match: {
          userId: user._id,
          transactionType: 'gift_receive',
          createdAt: { $gte: startOfToday },
        },
      },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    const todayGiftIncome = Number(todayGiftAgg[0]?.total) || 0;
    if (todayGiftIncome < 5000) {
      return responses.badRequest(
        res,
        `Receive 5,000 Diamonds from gifts today first (${todayGiftIncome.toLocaleString()}/5,000)`
      );
    }
  } else if (taskKey === 'chat_interact') {
    const selfIds = new Set<string>([user._id.toString(), ...(user.userId ? [String(user.userId)] : [])]);
    const interacted = new Set<string>();
    if (hostRoom) {
      for (const msg of (hostRoom.messages || [])) {
        const msgTime = msg.createdAt ? new Date(msg.createdAt) : null;
        const uid = msg.userId ? String(msg.userId) : '';
        if (uid && !selfIds.has(uid) && (!msgTime || msgTime >= startOfToday)) interacted.add(uid);
      }
      for (const seat of (hostRoom.seats || [])) {
        const uid = !seat.isEmpty && seat.userId ? String(seat.userId) : '';
        if (uid && !selfIds.has(uid)) interacted.add(uid);
      }
      for (const v of (hostRoom.viewers || [])) {
        const uid = v ? String(v) : '';
        if (uid && !selfIds.has(uid)) interacted.add(uid);
      }
    }
    const dmRecipients = await Message.distinct('recipientId', {
      senderId: { $in: Array.from(selfIds) },
      createdAt: { $gte: startOfToday },
    }).catch(() => []);
    for (const rid of dmRecipients) {
      if (rid && !selfIds.has(String(rid))) interacted.add(String(rid));
    }
    if (interacted.size < 5) {
      return responses.badRequest(
        res,
        `Interact with 5 unique viewers today first (${interacted.size}/5 completed)`
      );
    }
  } else if (taskKey === 'stream_quality') {
    const targetIds: string[] = [user._id.toString()];
    if (user.userId) targetIds.push(String(user.userId));
    if (hostRoom?.roomId) targetIds.push(String(hostRoom.roomId));
    const todayViolations = await Report.countDocuments({
      reportedId: { $in: targetIds },
      status: { $ne: 'dismissed' },
      createdAt: { $gte: startOfToday },
    }).catch(() => 0);

    if (todayViolations > 0) {
      return responses.badRequest(res, 'Cannot claim quality reward while a violation is reported today');
    }
    if (todayLiveMinutes < 15) {
      return responses.badRequest(
        res,
        `Stream at least 15 clean minutes today first (${todayLiveMinutes}/15 mins completed)`
      );
    }
  }

  // Reward points definition (live_1h uses Admin-configured tier dailyRewardBeans!)
  const rewardMap: Record<string, number> = {
    live_1h: dailyRewardFromTier,
    gift_target: Math.max(1500, Math.round(dailyRewardFromTier * 0.25)),
    chat_interact: 500,
    stream_quality: 500,
  };

  const rewardBeans = rewardMap[taskKey] || 500;
  const beansBefore = user.beans || 0;
  user.beans = beansBefore + rewardBeans;

  // Mark task claimed
  user.hostMetrics.claimedDailyTasks[todayStr].push(taskKey);
  user.markModified('hostMetrics');
  await user.save();

  // Log Wallet Transaction
  await WalletTransaction.create({
    userId: user._id,
    userName: user.username,
    userNumericId: String(user.userId || ''),
    walletType: 'bean',
    transactionType: 'bonus',
    title: `Claimed Daily Host Mission Reward: ${taskKey} (+${rewardBeans} Beans)`,
    amount: rewardBeans,
    isPositive: true,
    balanceBefore: beansBefore,
    balanceAfter: user.beans,
    status: 'completed',
    referenceId: `DAILY_TASK_${todayStr}_${taskKey}`,
    metadata: {
      taskKey,
      rewardBeans,
      date: todayStr,
    },
  }).catch((err) => console.error('Error logging daily task wallet tx:', err));

  return responses.ok(res, `Successfully claimed ${rewardBeans} Beans!`, {
    beans: user.beans,
    claimedTask: taskKey,
    rewardBeans,
  });
});

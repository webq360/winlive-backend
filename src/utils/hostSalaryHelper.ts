import mongoose from 'mongoose';
import { SalaryTier, SalaryTargetType, HostTierGroup } from '../models/SalaryTier';
import { WalletTransaction } from '../models/WalletTransaction';

// Official Diamond -> USD conversion rate matching Host Salary Policy table (100,000 Diamonds = $1.00)
export const HOST_DIAMONDS_PER_USD = 100000;

export interface HostPolicyTierSeed {
  targetType: SalaryTargetType;
  tierGroup: HostTierGroup;
  name: string;
  code: string;
  color: string;
  badgeIcon: string;
  description: string;
  minIncome7Days: number;
  minBeansReceived: number;
  dailyValidHours: number;
  minHostDays: number;
  maxHostDays: number | null;
  minLiveHours: number;
  minActiveDays: number;
  giftCommissionPercent: number;
  hourlySalaryBeans: number;
  targetBonusBeans: number;
  dailyRewardBeans: number;
  dailyRewardUsd: number;
  order: number;
  isActive: boolean;
}

/**
 * Official 13-level Host Salary Policy Table:
 * - Section 1 (newbie_boost): Registration-day base & 1-7 Days boosted diamond rewards
 * - Section 2 (standard): 7-day gift income host levels (SS down to B)
 */
export const DEFAULT_HOST_POLICY_TIERS: HostPolicyTierSeed[] = [
  // ── Base / New Streamer Boost Table ────────────────────────────────────────
  {
    targetType: 'host',
    tierGroup: 'newbie_boost',
    name: 'After 7 Days (forever)',
    code: 'AFTER_7_DAYS',
    color: '#64748B',
    badgeIcon: '🌱',
    description: 'Standard base rate after the first 7 days of registration',
    minIncome7Days: 0,
    minBeansReceived: 0,
    dailyValidHours: 1,
    minHostDays: 8,
    maxHostDays: null,
    minLiveHours: 1,
    minActiveDays: 1,
    giftCommissionPercent: 60,
    hourlySalaryBeans: 6000,
    targetBonusBeans: 6000,
    dailyRewardBeans: 6000,
    dailyRewardUsd: 0.06,
    order: 1,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'newbie_boost',
    name: '1-7Days',
    code: 'DAYS_1_7',
    color: '#10B981',
    badgeIcon: '🚀',
    description: 'Boosted diamond rewards for new streamers during their first 7 days',
    minIncome7Days: 0,
    minBeansReceived: 0,
    dailyValidHours: 2,
    minHostDays: 1,
    maxHostDays: 7,
    minLiveHours: 14,
    minActiveDays: 7,
    giftCommissionPercent: 65,
    hourlySalaryBeans: 40000,
    targetBonusBeans: 80000,
    dailyRewardBeans: 80000,
    dailyRewardUsd: 0.80,
    order: 2,
    isActive: true,
  },

  // ── Performance Host Levels (Last 7 Days Income) ───────────────────────────
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'SS',
    code: 'SS',
    color: '#F43F5E',
    badgeIcon: '👑',
    description: 'Top SS Level — 500M+ 7-day gift income',
    minIncome7Days: 500000000,
    minBeansReceived: 500000000,
    dailyValidHours: 4,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 88,
    minActiveDays: 22,
    giftCommissionPercent: 80,
    hourlySalaryBeans: 1000000,
    targetBonusBeans: 4000000,
    dailyRewardBeans: 4000000,
    dailyRewardUsd: 40.00,
    order: 3,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'S',
    code: 'S',
    color: '#EC4899',
    badgeIcon: '💎',
    description: 'Elite S Level — 250M+ 7-day gift income',
    minIncome7Days: 250000000,
    minBeansReceived: 250000000,
    dailyValidHours: 3,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 60,
    minActiveDays: 20,
    giftCommissionPercent: 78,
    hourlySalaryBeans: 800000,
    targetBonusBeans: 2400000,
    dailyRewardBeans: 2400000,
    dailyRewardUsd: 24.00,
    order: 4,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'J',
    code: 'J',
    color: '#A855F7',
    badgeIcon: '🌟',
    description: 'Level J — 110M+ 7-day gift income',
    minIncome7Days: 110000000,
    minBeansReceived: 110000000,
    dailyValidHours: 3,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 54,
    minActiveDays: 18,
    giftCommissionPercent: 76,
    hourlySalaryBeans: 500000,
    targetBonusBeans: 1500000,
    dailyRewardBeans: 1500000,
    dailyRewardUsd: 15.00,
    order: 5,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'I',
    code: 'I',
    color: '#8B5CF6',
    badgeIcon: '🔥',
    description: 'Level I — 80M+ 7-day gift income',
    minIncome7Days: 80000000,
    minBeansReceived: 80000000,
    dailyValidHours: 3,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 54,
    minActiveDays: 18,
    giftCommissionPercent: 75,
    hourlySalaryBeans: 400000,
    targetBonusBeans: 1200000,
    dailyRewardBeans: 1200000,
    dailyRewardUsd: 12.00,
    order: 6,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'H',
    code: 'H',
    color: '#6366F1',
    badgeIcon: '⚡',
    description: 'Level H — 55M+ 7-day gift income',
    minIncome7Days: 55000000,
    minBeansReceived: 55000000,
    dailyValidHours: 3,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 48,
    minActiveDays: 16,
    giftCommissionPercent: 74,
    hourlySalaryBeans: 300000,
    targetBonusBeans: 900000,
    dailyRewardBeans: 900000,
    dailyRewardUsd: 9.00,
    order: 7,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'G',
    code: 'G',
    color: '#3B82F6',
    badgeIcon: '💠',
    description: 'Level G — 35M+ 7-day gift income',
    minIncome7Days: 35000000,
    minBeansReceived: 35000000,
    dailyValidHours: 3,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 45,
    minActiveDays: 15,
    giftCommissionPercent: 73,
    hourlySalaryBeans: 200000,
    targetBonusBeans: 600000,
    dailyRewardBeans: 600000,
    dailyRewardUsd: 6.00,
    order: 8,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'F',
    code: 'F',
    color: '#0EA5E9',
    badgeIcon: '✨',
    description: 'Level F — 15M+ 7-day gift income',
    minIncome7Days: 15000000,
    minBeansReceived: 15000000,
    dailyValidHours: 2,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 28,
    minActiveDays: 14,
    giftCommissionPercent: 72,
    hourlySalaryBeans: 120000,
    targetBonusBeans: 240000,
    dailyRewardBeans: 240000,
    dailyRewardUsd: 2.40,
    order: 9,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'E',
    code: 'E',
    color: '#14B8A6',
    badgeIcon: '🏆',
    description: 'Level E — 10M+ 7-day gift income',
    minIncome7Days: 10000000,
    minBeansReceived: 10000000,
    dailyValidHours: 2,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 24,
    minActiveDays: 12,
    giftCommissionPercent: 70,
    hourlySalaryBeans: 90000,
    targetBonusBeans: 180000,
    dailyRewardBeans: 180000,
    dailyRewardUsd: 1.80,
    order: 10,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'D',
    code: 'D',
    color: '#F59E0B',
    badgeIcon: '🎖️',
    description: 'Level D — 3.50M+ 7-day gift income',
    minIncome7Days: 3500000,
    minBeansReceived: 3500000,
    dailyValidHours: 3,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 30,
    minActiveDays: 10,
    giftCommissionPercent: 68,
    hourlySalaryBeans: 30000,
    targetBonusBeans: 90000,
    dailyRewardBeans: 90000,
    dailyRewardUsd: 0.90,
    order: 11,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'C',
    code: 'C',
    color: '#FB923C',
    badgeIcon: '⭐',
    description: 'Level C — 1.50M+ 7-day gift income',
    minIncome7Days: 1500000,
    minBeansReceived: 1500000,
    dailyValidHours: 3,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 24,
    minActiveDays: 8,
    giftCommissionPercent: 66,
    hourlySalaryBeans: 15000,
    targetBonusBeans: 45000,
    dailyRewardBeans: 45000,
    dailyRewardUsd: 0.45,
    order: 12,
    isActive: true,
  },
  {
    targetType: 'host',
    tierGroup: 'standard',
    name: 'B',
    code: 'B',
    color: '#EAB308',
    badgeIcon: '🏅',
    description: 'Level B — 500K+ 7-day gift income',
    minIncome7Days: 500000,
    minBeansReceived: 500000,
    dailyValidHours: 3,
    minHostDays: 0,
    maxHostDays: null,
    minLiveHours: 18,
    minActiveDays: 6,
    giftCommissionPercent: 64,
    hourlySalaryBeans: 8000,
    targetBonusBeans: 24000,
    dailyRewardBeans: 24000,
    dailyRewardUsd: 0.24,
    order: 13,
    isActive: true,
  },
];

const LEGACY_SEED_CODES = new Set(['TIER_S', 'TIER_A', 'TIER_B', 'TIER_C', 'ROOKIE']);

/**
 * Ensures host policy tiers exist in MongoDB.
 * - If empty, seeds the official 13-level policy table.
 * - If strictly old untouched 5-tier legacy defaults (missing dailyValidHours/tierGroup),
 *   upgrades seamlessly to the new 13-level policy table once.
 */
export async function ensureHostPolicyTiersSeeded(): Promise<void> {
  const existing = await SalaryTier.find({ targetType: 'host' })
    .select('code tierGroup dailyValidHours minIncome7Days')
    .lean();

  if (existing.length === 0) {
    await SalaryTier.insertMany(DEFAULT_HOST_POLICY_TIERS);
    return;
  }

  // Upgrade strictly un-migrated legacy seed set once (never touches custom Admin configs)
  const isUnmigratedLegacy =
    existing.length <= 5 &&
    existing.every(
      (t: any) =>
        LEGACY_SEED_CODES.has(String(t.code || '').toUpperCase()) &&
        t.dailyValidHours === undefined &&
        t.minIncome7Days === undefined
    );

  if (isUnmigratedLegacy) {
    await SalaryTier.deleteMany({ targetType: 'host' });
    await SalaryTier.insertMany(DEFAULT_HOST_POLICY_TIERS);
  }
}

/**
 * Replaces all host tiers with the official 13-level table (Admin 1-click reset/load).
 */
export async function resetHostPolicyTiers(): Promise<any[]> {
  await SalaryTier.deleteMany({ targetType: 'host' });
  const inserted = await SalaryTier.insertMany(DEFAULT_HOST_POLICY_TIERS);
  return inserted;
}

/**
 * Inclusive host registration age in days (Day 1 = day of joining/registration).
 */
export function computeHostRegistrationDays(user: {
  agencyJoinDate?: Date | string | null;
  createdAt?: Date | string | null;
}): number {
  const refRaw = user.agencyJoinDate || user.createdAt;
  if (!refRaw) return 1;
  const refDate = new Date(refRaw);
  if (isNaN(refDate.getTime())) return 1;
  const diffMs = Date.now() - refDate.getTime();
  if (diffMs < 0) return 1;
  return Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;
}

/**
 * Get threshold income for a host tier (prefers minIncome7Days, falls back to minBeansReceived).
 */
export function getTierMinIncome7Days(tier: any): number {
  if (tier?.minIncome7Days !== undefined && tier?.minIncome7Days !== null) {
    return Number(tier.minIncome7Days) || 0;
  }
  return Number(tier?.minBeansReceived) || 0;
}

/**
 * Normalize tier object for consistent API responses across Admin & Flutter apps.
 */
export function normalizeHostTier(tier: any) {
  if (!tier) return null;
  const plain = typeof tier.toObject === 'function' ? tier.toObject() : { ...tier };
  const minIncome7Days = getTierMinIncome7Days(plain);
  const hourlySalaryBeans = Number(plain.hourlySalaryBeans) || 0;
  const dailyValidHours = Number(plain.dailyValidHours) || 1;
  const dailyRewardBeans =
    plain.dailyRewardBeans !== undefined && plain.dailyRewardBeans !== null && Number(plain.dailyRewardBeans) > 0
      ? Number(plain.dailyRewardBeans)
      : hourlySalaryBeans * dailyValidHours;
  const dailyRewardUsd =
    plain.dailyRewardUsd !== undefined && plain.dailyRewardUsd !== null && Number(plain.dailyRewardUsd) > 0
      ? Number(plain.dailyRewardUsd)
      : Math.round((dailyRewardBeans / HOST_DIAMONDS_PER_USD) * 100) / 100;

  return {
    ...plain,
    tierGroup: plain.tierGroup || (minIncome7Days === 0 ? 'newbie_boost' : 'standard'),
    minIncome7Days,
    minBeansReceived: minIncome7Days,
    dailyValidHours,
    hourlySalaryBeans,
    dailyRewardBeans,
    dailyRewardUsd,
    targetBonusBeans:
      plain.targetBonusBeans !== undefined && plain.targetBonusBeans !== null && Number(plain.targetBonusBeans) > 0
        ? Number(plain.targetBonusBeans)
        : dailyRewardBeans,
  };
}

export interface ResolvedHostSalary {
  currentTier: any;
  nextTier: any | null;
  baseTier: any | null;
  isNewbieBoosted: boolean;
  targetIncome7Days: number;
  neededIncome7Days: number;
}

/**
 * Resolves a host's active tier, newbie 1-7 day boost eligibility, and next target level
 * purely from the Admin-configured host tiers in MongoDB.
 */
export function resolveHostSalaryTier(params: {
  tiers: any[];
  giftIncome7Days: number;
  hostAgeDays: number;
}): ResolvedHostSalary {
  const { giftIncome7Days, hostAgeDays } = params;
  const normalized = (params.tiers || []).map(normalizeHostTier).filter(Boolean);

  if (normalized.length === 0) {
    const fallback = normalizeHostTier(
      hostAgeDays <= 7 ? DEFAULT_HOST_POLICY_TIERS[1] : DEFAULT_HOST_POLICY_TIERS[0]
    );
    return {
      currentTier: fallback,
      nextTier: normalizeHostTier(DEFAULT_HOST_POLICY_TIERS[DEFAULT_HOST_POLICY_TIERS.length - 1]),
      baseTier: fallback,
      isNewbieBoosted: hostAgeDays <= 7,
      targetIncome7Days: 500000,
      neededIncome7Days: Math.max(0, 500000 - giftIncome7Days),
    };
  }

  const boostTiers = normalized.filter((t) => t.tierGroup === 'newbie_boost');
  const standardTiers = normalized.filter((t) => t.tierGroup !== 'newbie_boost');

  // 1. Match applicable registration-age base/boost tier (e.g. 1-7Days vs After 7 Days)
  let baseTier =
    boostTiers.find((t) => {
      const minD = Number(t.minHostDays) || 0;
      const maxD = t.maxHostDays !== undefined && t.maxHostDays !== null ? Number(t.maxHostDays) : null;
      return hostAgeDays >= minD && (maxD === null || hostAgeDays <= maxD);
    }) ||
    boostTiers.find((t) => t.maxHostDays === null || t.maxHostDays === undefined) ||
    boostTiers[0] ||
    null;

  // 2. Match highest qualified standard performance tier by last 7 days gift income
  const standardDesc = [...standardTiers].sort((a, b) => b.minIncome7Days - a.minIncome7Days);
  const standardAsc = [...standardTiers].sort((a, b) => a.minIncome7Days - b.minIncome7Days);
  const matchedStandard = standardDesc.find((t) => giftIncome7Days >= t.minIncome7Days) || null;

  const isInNewbieWindow = Boolean(
    baseTier &&
      baseTier.maxHostDays !== null &&
      baseTier.maxHostDays !== undefined &&
      hostAgeDays >= (Number(baseTier.minHostDays) || 1) &&
      hostAgeDays <= Number(baseTier.maxHostDays)
  );

  // 3. Decide effective active tier:
  //    - If host is within 1-7Days boost window and boost daily reward exceeds matched standard tier, keep boost!
  //    - Otherwise use matched standard tier if qualified, else baseTier (After 7 Days / lowest tier).
  let currentTier: any = null;
  let isNewbieBoosted = false;

  if (matchedStandard) {
    if (isInNewbieWindow && baseTier && baseTier.dailyRewardBeans > matchedStandard.dailyRewardBeans) {
      currentTier = baseTier;
      isNewbieBoosted = true;
    } else {
      currentTier = matchedStandard;
      isNewbieBoosted = false;
    }
  } else if (baseTier) {
    currentTier = baseTier;
    isNewbieBoosted = isInNewbieWindow;
  } else {
    currentTier = standardAsc[0] || normalized[normalized.length - 1];
  }

  // 4. Determine next performance target tier above host's current 7-day gift income
  const nextTier = standardAsc.find((t) => t.minIncome7Days > giftIncome7Days) || null;
  const targetIncome7Days = nextTier
    ? nextTier.minIncome7Days
    : currentTier?.minIncome7Days || (standardDesc[0]?.minIncome7Days ?? 500000);
  const neededIncome7Days = nextTier ? Math.max(0, targetIncome7Days - giftIncome7Days) : 0;

  return {
    currentTier,
    nextTier,
    baseTier,
    isNewbieBoosted,
    targetIncome7Days,
    neededIncome7Days,
  };
}

/**
 * Aggregates real last-7-days gift income (Diamonds) for a single host from WalletTransaction.
 */
export async function getHostLast7DaysGiftIncome(userId: mongoose.Types.ObjectId | string): Promise<number> {
  const objectId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setHours(0, 0, 0, 0);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

  const agg = await WalletTransaction.aggregate([
    {
      $match: {
        userId: objectId,
        transactionType: 'gift_receive',
        createdAt: { $gte: sevenDaysAgo },
      },
    },
    {
      $group: {
        _id: null,
        totalAmount: { $sum: '$amount' },
      },
    },
  ]);

  return Number(agg[0]?.totalAmount) || 0;
}

/**
 * Batch aggregates real last-7-days gift income for multiple hosts (used by Admin Overview).
 */
export async function getBatchHostsLast7DaysGiftIncome(
  userIds: Array<mongoose.Types.ObjectId | string>
): Promise<Record<string, number>> {
  if (!userIds || userIds.length === 0) return {};
  const objectIds = userIds
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));
  if (objectIds.length === 0) return {};

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setHours(0, 0, 0, 0);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

  const agg = await WalletTransaction.aggregate([
    {
      $match: {
        userId: { $in: objectIds },
        transactionType: 'gift_receive',
        createdAt: { $gte: sevenDaysAgo },
      },
    },
    {
      $group: {
        _id: '$userId',
        totalAmount: { $sum: '$amount' },
      },
    },
  ]);

  const map: Record<string, number> = {};
  for (const row of agg) {
    if (row._id) {
      map[row._id.toString()] = Number(row.totalAmount) || 0;
    }
  }
  return map;
}

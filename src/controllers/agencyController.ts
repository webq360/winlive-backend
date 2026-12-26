import { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../types';
import mongoose from 'mongoose';
import { Agency } from '../models/Agency';
import { User } from '../models/User';
import BD from '../models/BD';
import { CoinSeller } from '../models/CoinSeller';
import { CoinSellerApplication } from '../models/CoinSellerApplication';
import { Room } from '../models/Room';
import { SalaryTier } from '../models/SalaryTier';
import { WalletTransaction } from '../models/WalletTransaction';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';
import { getRequestBaseUrl, isStorageConfigured, uploadToStorage } from '../config/storage';
import { getBatchHostsLast7DaysGiftIncome } from '../utils/hostSalaryHelper';
import {
  getGlobalAgencySupportPolicy,
  resolveAgencySupportStatus,
} from '../utils/agencySupportHelper';

// ==========================================
// AGENCY BEAN REWARD POLICY CONSTANTS
// ==========================================
const HOST_INVITE_PER_HOST_BEANS = 5000; // +5,000 Beans per qualified invited host
const HOST_INVITE_QUALIFY_MINUTES = 60;  // >= 60 mins (1h) real mic/live work
const HOST_INVITE_QUALIFY_BEANS = 5000;  // OR >= 5,000 Beans earned

const HOST_INVITE_MILESTONES = [
  { code: 'INV_3', title: 'Starter Recruiter', targetHosts: 3, rewardBeans: 10000 },
  { code: 'INV_10', title: 'Rising Agency', targetHosts: 10, rewardBeans: 35000 },
  { code: 'INV_25', title: 'Elite Agency', targetHosts: 25, rewardBeans: 100000 },
  { code: 'INV_50', title: 'Legend Agency', targetHosts: 50, rewardBeans: 250000 },
];

const ACTIVE_AGENT_WEEKLY_TIERS = [
  { code: 'ACTIVE_T1', title: 'Starter Active', minActiveHosts: 2, minTeamBeans: 10000, rewardBeans: 5000 },
  { code: 'ACTIVE_T2', title: 'Rising Active', minActiveHosts: 5, minTeamBeans: 50000, rewardBeans: 20000 },
  { code: 'ACTIVE_T3', title: 'Elite Active', minActiveHosts: 10, minTeamBeans: 200000, rewardBeans: 60000 },
  { code: 'ACTIVE_T4', title: 'Super Active', minActiveHosts: 20, minTeamBeans: 500000, rewardBeans: 150000 },
  { code: 'ACTIVE_T5', title: 'Legend Active', minActiveHosts: 35, minTeamBeans: 1000000, rewardBeans: 350000 },
];

const getCurrentIsoWeekInfo = (now: Date = new Date()) => {
  const utc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = utc.getUTCDay() || 7; // Mon=1 .. Sun=7
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const weekKey = `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  const weekStart = new Date(now);
  const localDay = weekStart.getDay() || 7;
  weekStart.setDate(weekStart.getDate() - (localDay - 1));
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  const fmt = (d: Date) => d.toISOString().slice(5, 10);

  return {
    weekKey,
    weekNumber: weekNo,
    weekRangeLabel: `${fmt(weekStart)} to ${fmt(weekEnd)}`,
  };
};

const getLast7DateKeys = (now: Date = new Date()): Set<string> => {
  const keys = new Set<string>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    keys.add(d.toISOString().slice(0, 10));
  }
  return keys;
};

const computeAgencyDashboardData = async (agency: any, requestedMonth?: string) => {
  const agencyCode = String(agency.agencyCode || '').trim().toUpperCase();
  const ownerIdStr = agency.ownerId ? String(agency.ownerId) : '';
  const ownerUserIdStr = agency.ownerUserId ? String(agency.ownerUserId) : '';

  const now = new Date();
  let targetYear = now.getFullYear();
  let targetMonthIndex = now.getMonth(); // 0-11
  if (requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth.trim())) {
    const [yStr, mStr] = requestedMonth.trim().split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    if (y >= 2020 && m >= 1 && m <= 12) {
      targetYear = y;
      targetMonthIndex = m - 1;
    }
  }
  const monthStart = new Date(targetYear, targetMonthIndex, 1, 0, 0, 0, 0);
  const monthEnd = new Date(targetYear, targetMonthIndex + 1, 0, 23, 59, 59, 999);
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setHours(0, 0, 0, 0);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);

  // 1. Fetch all approved hosts under this agency
  const hosts = await User.find({
    agencyCode,
    agencyJoinStatus: 'approved',
  })
    .select(
      'username fullName userId avatar gender country isHost isVerifiedHost hostStatus beans coins hasActiveRoom activeRoomId agencyJoinDate hostMetrics lastActive createdAt'
    )
    .sort({ agencyJoinDate: -1, createdAt: -1 })
    .lean();

  const hostObjectIds = hosts.map((h: any) => h._id);

  // 2. Parallel real lookups: 7-day gift income, 30-day host gift income, monthly daily agency commission, live rooms, invited partner agencies, agency salary tiers
  const [
    weeklyGiftMap,
    last30DaysGiftAgg,
    monthlyCommissionAgg,
    monthlyHostGiftAgg,
    liveRooms,
    invitedAgencies,
    dbAgencyTiers,
    globalSupportPolicy,
  ] = await Promise.all([
    getBatchHostsLast7DaysGiftIncome(hostObjectIds),
    hostObjectIds.length > 0
      ? WalletTransaction.aggregate([
          {
            $match: {
              userId: { $in: hostObjectIds },
              transactionType: 'gift_receive',
              createdAt: { $gte: thirtyDaysAgo },
            },
          },
          {
            $group: {
              _id: null,
              totalAmount: { $sum: '$amount' },
            },
          },
        ])
      : Promise.resolve([]),
    agency.ownerId
      ? WalletTransaction.aggregate([
          {
            $match: {
              userId: new mongoose.Types.ObjectId(String(agency.ownerId)),
              walletType: 'bean',
              transactionType: 'earning',
              createdAt: { $gte: monthStart, $lte: monthEnd },
            },
          },
          {
            $group: {
              _id: {
                date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                hostId: '$metadata.hostId',
              },
              totalAmount: { $sum: '$amount' },
            },
          },
        ])
      : Promise.resolve([]),
    hostObjectIds.length > 0
      ? WalletTransaction.aggregate([
          {
            $match: {
              userId: { $in: hostObjectIds },
              transactionType: 'gift_receive',
              createdAt: { $gte: monthStart, $lte: monthEnd },
            },
          },
          {
            $group: {
              _id: {
                date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                userId: '$userId',
              },
              totalAmount: { $sum: '$amount' },
            },
          },
        ])
      : Promise.resolve([]),
    hostObjectIds.length > 0
      ? Room.find({
          $or: [{ host: { $in: hostObjectIds } }, { owner: { $in: hostObjectIds } }],
          isLive: true,
        })
          .select('host owner roomId title viewerCount')
          .lean()
      : Promise.resolve([]),
    Agency.find({ invitedByAgencyCode: agencyCode })
      .select('agencyCode agencyName logo ownerName status totalHosts totalBeans createdAt')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    SalaryTier.find({ targetType: 'agency', isActive: true })
      .sort({ minAgencyMonthlyBeans: 1 })
      .lean(),
    getGlobalAgencySupportPolicy(),
  ]);

  const liveHostIdSet = new Set<string>();
  for (const r of liveRooms as any[]) {
    if (r.host) liveHostIdSet.add(String(r.host));
    if (r.owner) liveHostIdSet.add(String(r.owner));
  }

  const last7Keys = getLast7DateKeys();
  const claimedHostInviteSet = new Set<string>(
    Array.isArray(agency.claimedHostInviteIds) ? agency.claimedHostInviteIds.map(String) : []
  );
  const claimedMilestoneSet = new Set<string>(
    Array.isArray(agency.claimedInviteMilestones) ? agency.claimedInviteMilestones.map(String) : []
  );
  const claimedActiveAgentSet = new Set<string>(
    Array.isArray(agency.claimedActiveAgentKeys) ? agency.claimedActiveAgentKeys.map(String) : []
  );

  let weeklyTeamBeans = 0;

  const enrichedHosts = hosts.map((h: any) => {
    const idStr = String(h._id);
    const isOwner =
      (ownerIdStr && idStr === ownerIdStr) ||
      (ownerUserIdStr && h.userId !== undefined && String(h.userId) === ownerUserIdStr);

    const logs =
      h.hostMetrics && typeof h.hostMetrics.dailyWorkLogs === 'object'
        ? (h.hostMetrics.dailyWorkLogs as Record<string, any>)
        : {};

    let totalWorkMinutes = 0;
    let weeklyWorkMinutes = 0;
    let validDays7d = 0;

    for (const [dateKey, entry] of Object.entries(logs)) {
      if (!entry) continue;
      const mins = (Number(entry.micMinutes) || 0) + (Number(entry.liveMinutes) || 0);
      if (mins > 0) {
        totalWorkMinutes += mins;
        if (last7Keys.has(dateKey)) {
          weeklyWorkMinutes += mins;
          validDays7d += 1;
        }
      }
    }

    const weeklyBeans = Number(weeklyGiftMap[idStr]) || 0;
    const lifetimeBeans = Math.max(Number(h.beans) || 0, weeklyBeans);
    weeklyTeamBeans += weeklyBeans;

    const isLiveNow = Boolean(h.hasActiveRoom) || liveHostIdSet.has(idStr);
    const isActive = isLiveNow || weeklyWorkMinutes >= 30 || weeklyBeans >= 1000;

    // Invited host qualifies for the 5,000 Beans Invitation Reward once they complete >=60m work OR >=5,000 Beans
    const isQualifiedForInviteReward =
      !isOwner && (totalWorkMinutes >= HOST_INVITE_QUALIFY_MINUTES || lifetimeBeans >= HOST_INVITE_QUALIFY_BEANS);
    const inviteRewardClaimed = claimedHostInviteSet.has(idStr);

    return {
      _id: idStr,
      userId: h.userId ? String(h.userId) : idStr,
      fullName: h.fullName || h.username || 'Host',
      username: h.username || '',
      avatar: h.avatar || '',
      gender: String(h.gender || '').trim().toLowerCase(),
      country: h.country || '',
      isOwner,
      isLiveNow,
      isActive,
      beans: Number(h.beans) || 0,
      weeklyBeans,
      weeklyWorkMinutes,
      weeklyWorkHours: Math.round((weeklyWorkMinutes / 60) * 10) / 10,
      totalWorkMinutes,
      validDays7d,
      agencyJoinDate: h.agencyJoinDate || h.createdAt,
      isQualifiedForInviteReward,
      inviteRewardClaimed,
      inviteRewardBeans: HOST_INVITE_PER_HOST_BEANS,
    };
  });

  // 3. Host Invitation Rewards (Paid in Beans)
  const invitedHosts = enrichedHosts.filter((h) => !h.isOwner);
  const qualifiedInvitedHosts = invitedHosts.filter((h) => h.isQualifiedForInviteReward);
  const unclaimedHostIds = qualifiedInvitedHosts
    .filter((h) => !h.inviteRewardClaimed)
    .map((h) => h._id);

  const milestones = HOST_INVITE_MILESTONES.map((m) => {
    const claimed = claimedMilestoneSet.has(m.code);
    const unlocked = qualifiedInvitedHosts.length >= m.targetHosts;
    return {
      ...m,
      currentHosts: qualifiedInvitedHosts.length,
      status: claimed ? 'claimed' : unlocked ? 'claimable' : 'locked',
    };
  });

  const unclaimedMilestoneCodes = milestones
    .filter((m) => m.status === 'claimable')
    .map((m) => m.code);

  const perHostClaimableBeans = unclaimedHostIds.length * HOST_INVITE_PER_HOST_BEANS;
  const milestoneClaimableBeans = milestones
    .filter((m) => m.status === 'claimable')
    .reduce((sum, m) => sum + m.rewardBeans, 0);
  const hostInviteClaimableBeans = perHostClaimableBeans + milestoneClaimableBeans;

  // 4. Active Agent Rewards (Weekly Tiers — Paid in Beans)
  const weekInfo = getCurrentIsoWeekInfo();
  const activeHosts = enrichedHosts.filter((h) => h.isActive);

  const activeAgentTiers = ACTIVE_AGENT_WEEKLY_TIERS.map((t) => {
    const claimKey = `${weekInfo.weekKey}:${t.code}`;
    const claimed = claimedActiveAgentSet.has(claimKey);
    const unlocked =
      activeHosts.length >= t.minActiveHosts && weeklyTeamBeans >= t.minTeamBeans;
    return {
      ...t,
      claimKey,
      status: claimed ? 'claimed' : unlocked ? 'claimable' : 'locked',
    };
  });

  const unclaimedActiveTierKeys = activeAgentTiers
    .filter((t) => t.status === 'claimable')
    .map((t) => t.claimKey);

  const activeAgentClaimableBeans = activeAgentTiers
    .filter((t) => t.status === 'claimable')
    .reduce((sum, t) => sum + t.rewardBeans, 0);

  // 5. Weekly Idol Leaderboard (sorted by 7d Beans desc, then work mins desc)
  //    Titles: Top Male -> King | Top Female -> Queen | Next 3 (3,4,5) -> Idol Host | After 5 -> Regular
  const sortedIdols = [...enrichedHosts].sort((a, b) => {
    if (b.weeklyBeans !== a.weeklyBeans) return b.weeklyBeans - a.weeklyBeans;
    return b.weeklyWorkMinutes - a.weeklyWorkMinutes;
  });

  const topMale = sortedIdols.find((h) => h.gender === 'male' || h.gender === 'm');
  const topFemale = sortedIdols.find((h) => h.gender === 'female' || h.gender === 'f');
  const kingId = topMale?._id || null;
  const queenId = topFemale?._id || null;

  let idolHostSlotsUsed = 0;
  const weeklyIdols = sortedIdols.map((h, idx) => {
    let idolTitle: 'King' | 'Queen' | 'Idol Host' | 'Regular' = 'Regular';
    let idolTierCode: 'king' | 'queen' | 'idol' | 'regular' = 'regular';

    if (kingId && h._id === kingId) {
      idolTitle = 'King';
      idolTierCode = 'king';
    } else if (queenId && h._id === queenId) {
      idolTitle = 'Queen';
      idolTierCode = 'queen';
    } else if (idolHostSlotsUsed < 3) {
      idolTitle = 'Idol Host';
      idolTierCode = 'idol';
      idolHostSlotsUsed += 1;
    }

    return {
      ...h,
      idolRank: idx + 1,
      idolTitle,
      idolTierCode,
    };
  });

  const weeklyActiveIdolsCount = weeklyIdols.filter(
    (h) => h.weeklyBeans > 0 || h.weeklyWorkMinutes > 0 || h.isLiveNow
  ).length;

  // Keep agency.totalHosts synced
  if (agency.totalHosts !== enrichedHosts.length) {
    agency.totalHosts = enrichedHosts.length;
    await agency.save().catch(() => {});
  }

  // 6. Commission & 30-Day Host Gift Income Stats + Per-Date Host Work Details
  const dailyCommissionByDate: Record<string, number> = {};
  const perHostCommByDate: Record<string, Record<string, number>> = {};
  for (const row of monthlyCommissionAgg as any[]) {
    const dateKey = row._id?.date ? String(row._id.date) : '';
    if (!dateKey) continue;
    const amt = Number(row.totalAmount) || 0;
    dailyCommissionByDate[dateKey] = (dailyCommissionByDate[dateKey] || 0) + amt;
    if (row._id?.hostId) {
      const hid = String(row._id.hostId);
      if (!perHostCommByDate[dateKey]) perHostCommByDate[dateKey] = {};
      perHostCommByDate[dateKey][hid] = (perHostCommByDate[dateKey][hid] || 0) + amt;
    }
  }

  const dailyHostGiftByDate: Record<string, number> = {};
  const perHostGiftByDate: Record<string, Record<string, number>> = {};
  for (const row of monthlyHostGiftAgg as any[]) {
    const dateKey = row._id?.date ? String(row._id.date) : '';
    if (!dateKey) continue;
    const amt = Number(row.totalAmount) || 0;
    dailyHostGiftByDate[dateKey] = (dailyHostGiftByDate[dateKey] || 0) + amt;
    if (row._id?.userId) {
      const uid = String(row._id.userId);
      if (!perHostGiftByDate[dateKey]) perHostGiftByDate[dateKey] = {};
      perHostGiftByDate[dateKey][uid] = (perHostGiftByDate[dateKey][uid] || 0) + amt;
    }
  }

  // Build Work Details per date in the selected month
  const monthPrefix = `${targetYear}-${String(targetMonthIndex + 1).padStart(2, '0')}-`;
  const allMonthDates = new Set<string>([
    ...Object.keys(perHostCommByDate),
    ...Object.keys(perHostGiftByDate),
  ]);
  for (const h of hosts as any[]) {
    const logs =
      h.hostMetrics && typeof h.hostMetrics.dailyWorkLogs === 'object'
        ? (h.hostMetrics.dailyWorkLogs as Record<string, any>)
        : {};
    for (const dKey of Object.keys(logs)) {
      if (dKey.startsWith(monthPrefix)) allMonthDates.add(dKey);
    }
  }

  const workDetailsByDate: Record<string, Array<Record<string, any>>> = {};
  for (const dateKey of allMonthDates) {
    const rows: Array<Record<string, any>> = [];
    for (const h of hosts as any[]) {
      const idStr = String(h._id);
      const logs =
        h.hostMetrics && typeof h.hostMetrics.dailyWorkLogs === 'object'
          ? (h.hostMetrics.dailyWorkLogs as Record<string, any>)
          : {};
      const dayLog = logs[dateKey];
      const mins = dayLog ? (Number(dayLog.micMinutes) || 0) + (Number(dayLog.liveMinutes) || 0) : 0;
      const workHours = Math.round((mins / 60) * 100) / 100;
      const giftIncome = perHostGiftByDate[dateKey]?.[idStr] || 0;
      const commission = perHostCommByDate[dateKey]?.[idStr] || 0;

      if (giftIncome > 0 || workHours > 0 || commission > 0) {
        rows.push({
          _id: idStr,
          userId: h.userId ? String(h.userId) : idStr,
          fullName: h.fullName || h.username || 'Host',
          username: h.username || '',
          avatar: h.avatar || '',
          giftIncome,
          workHours,
          commission,
        });
      }
    }
    if (rows.length > 0) {
      rows.sort((a, b) => {
        if (b.giftIncome !== a.giftIncome) return b.giftIncome - a.giftIncome;
        return b.workHours - a.workHours;
      });
      workDetailsByDate[dateKey] = rows;
    }
  }

  const hostGiftIncome30Days = Number((last30DaysGiftAgg as any[])[0]?.totalAmount) || 0;

  const fallbackAgencyTiers = [
    { name: 'D', code: 'D', minAgencyMonthlyBeans: 0, maxAgencyMonthlyBeans: 1500000, agencyCommissionPercent: 6, badgeIcon: '🥉', color: '#94A3B8' },
    { name: 'Baron', code: 'BARON', minAgencyMonthlyBeans: 1500000, maxAgencyMonthlyBeans: 4000000, agencyCommissionPercent: 8, badgeIcon: '🥈', color: '#60A5FA' },
    { name: 'Viscount', code: 'VISCOUNT', minAgencyMonthlyBeans: 4000000, maxAgencyMonthlyBeans: 10000000, agencyCommissionPercent: 10, badgeIcon: '🥇', color: '#38BDF8' },
    { name: 'Marquis', code: 'MARQUIS', minAgencyMonthlyBeans: 10000000, maxAgencyMonthlyBeans: 30000000, agencyCommissionPercent: 12, badgeIcon: '👑', color: '#A78BFA' },
    { name: 'Dream', code: 'DREAM', minAgencyMonthlyBeans: 30000000, maxAgencyMonthlyBeans: 60000000, agencyCommissionPercent: 15, badgeIcon: '✨', color: '#F472B6' },
    { name: 'Duke', code: 'DUKE', minAgencyMonthlyBeans: 60000000, maxAgencyMonthlyBeans: 90000000, agencyCommissionPercent: 17, badgeIcon: '⚜️', color: '#FB923C' },
    { name: 'King', code: 'KING', minAgencyMonthlyBeans: 90000000, maxAgencyMonthlyBeans: 120000000, agencyCommissionPercent: 20, badgeIcon: '👑', color: '#FBBF24' },
    { name: 'Legend', code: 'LEGEND', minAgencyMonthlyBeans: 120000000, maxAgencyMonthlyBeans: 150000000, agencyCommissionPercent: 22, badgeIcon: '🏆', color: '#F59E0B' },
  ];

  const sourceTiers = dbAgencyTiers.length > 0 ? dbAgencyTiers : fallbackAgencyTiers;
  const normalizedTiers = sourceTiers
    .map((t: any, idx: number) => ({
      name: String(t.name || `Tier ${idx + 1}`),
      levelCode: String(t.name || t.code || `L${idx + 1}`),
      code: String(t.code || t.name || `L${idx + 1}`),
      badgeIcon: String(t.badgeIcon || '👑'),
      color: String(t.color || '#F59E0B'),
      minBeans: Number(t.minAgencyMonthlyBeans) || 0,
      maxBeans: Number(t.maxAgencyMonthlyBeans) || 0,
      commissionRate: Number(t.agencyCommissionPercent) || 6,
    }))
    .sort((a, b) => a.minBeans - b.minBeans);

  // Fill maxBeans from next tier's minBeans when not explicitly set
  for (let i = 0; i < normalizedTiers.length; i++) {
    if (!normalizedTiers[i].maxBeans || normalizedTiers[i].maxBeans <= normalizedTiers[i].minBeans) {
      normalizedTiers[i].maxBeans =
        i + 1 < normalizedTiers.length
          ? normalizedTiers[i + 1].minBeans
          : Math.max(normalizedTiers[i].minBeans, 150000000);
    }
  }

  let currentTierIdx = 0;
  for (let i = 0; i < normalizedTiers.length; i++) {
    if (hostGiftIncome30Days >= normalizedTiers[i].minBeans) {
      currentTierIdx = i;
    }
  }
  const currentTier = normalizedTiers[currentTierIdx] || normalizedTiers[0];
  const nextTier =
    currentTierIdx + 1 < normalizedTiers.length
      ? normalizedTiers[currentTierIdx + 1]
      : null;

  const supportStatus = resolveAgencySupportStatus(agency, globalSupportPolicy, now);
  const supportRemainingDays = supportStatus.supportRemainingDays;
  const supportCommissionRate = supportStatus.supportCommissionRate;
  const actualCommissionRate = currentTier.commissionRate;

  const tierMinBeans = currentTier.minBeans;
  const tierMaxBeans = nextTier ? nextTier.minBeans : Math.max(currentTier.maxBeans, hostGiftIncome30Days);
  const neededBeansToNext = nextTier
    ? Math.max(0, nextTier.minBeans - hostGiftIncome30Days)
    : 0;

  return {
    summary: {
      totalHosts: enrichedHosts.length,
      activeHostsCount: activeHosts.length,
      liveNowCount: enrichedHosts.filter((h) => h.isLiveNow).length,
      invitedAgenciesCount: invitedAgencies.length,
      weeklyIdolsCount: weeklyActiveIdolsCount,
      weeklyTeamBeans,
      totalAgencyBeans: Number(agency.totalBeans) || 0,
      monthlyAgencyBeans: Number(agency.monthlyBeans) || 0,
      totalRewardBeansClaimed:
        (Number(agency.hostInviteRewardBeans) || 0) + (Number(agency.activeAgentRewardBeans) || 0),
    },
    commissionStats: {
      monthKey: `${targetYear}-${String(targetMonthIndex + 1).padStart(2, '0')}`,
      supportCommissionRate,
      isSupportFix: supportStatus.isSupportFix,
      supportRemainingDays,
      supportDurationDays: supportStatus.supportDurationDays,
      isCustomSupportOverride: supportStatus.isCustomOverride,
      globalSupportRate: supportStatus.globalRate,
      globalSupportDurationDays: supportStatus.globalDurationDays,
      globalSupportEnabled: supportStatus.globalEnabled,
      actualCommissionRate,
      hostGiftIncome30Days,
      currentLevelCode: currentTier.levelCode,
      currentTierName: currentTier.name,
      nextLevelRate: nextTier ? nextTier.commissionRate : currentTier.commissionRate,
      nextTierName: nextTier ? nextTier.name : 'Max Tier',
      tierMinBeans,
      tierMaxBeans,
      neededBeansToNext,
      isMaxTier: !nextTier,
      dailyCommissionByDate,
      dailyHostGiftByDate,
      workDetailsByDate,
      tiers: normalizedTiers,
    },
    hostInvitationReward: {
      currency: 'beans',
      perHostRewardBeans: HOST_INVITE_PER_HOST_BEANS,
      qualifyMinutes: HOST_INVITE_QUALIFY_MINUTES,
      qualifyBeans: HOST_INVITE_QUALIFY_BEANS,
      totalInvitedHosts: invitedHosts.length,
      qualifiedHostsCount: qualifiedInvitedHosts.length,
      unclaimedHostsCount: unclaimedHostIds.length,
      claimableBeans: hostInviteClaimableBeans,
      perHostClaimableBeans,
      milestoneClaimableBeans,
      claimedBeansTotal: Number(agency.hostInviteRewardBeans) || 0,
      unclaimedHostIds,
      unclaimedMilestoneCodes,
      milestones,
      invitedHosts,
    },
    activeAgentReward: {
      currency: 'beans',
      weekKey: weekInfo.weekKey,
      weekNumber: weekInfo.weekNumber,
      weekRangeLabel: weekInfo.weekRangeLabel,
      activeHostsCount: activeHosts.length,
      weeklyTeamBeans,
      claimableBeans: activeAgentClaimableBeans,
      claimedBeansTotal: Number(agency.activeAgentRewardBeans) || 0,
      unclaimedTierKeys: unclaimedActiveTierKeys,
      tiers: activeAgentTiers,
    },
    allHosts: enrichedHosts,
    activeHosts,
    invitedAgencies,
    weeklyIdols,
  };
};

// Helper to generate unique Agency Code
const generateAgencyCode = async (proposedCode?: string): Promise<string> => {
  if (proposedCode && proposedCode.trim().length >= 3) {
    const clean = proposedCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const exists = await Agency.findOne({ agencyCode: clean });
    if (!exists) return clean;
  }
  // Generate AG + 5 random uppercase alphanumerics
  for (let i = 0; i < 10; i++) {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000).toString();
    const candidate = `AG${randomSuffix}`;
    const exists = await Agency.findOne({ agencyCode: candidate });
    if (!exists) return candidate;
  }
  return `AG${Date.now().toString().slice(-6)}`;
};

/**
 * USER: Apply for Agency License
 * POST /api/agencies/apply
 */
export const applyForAgency = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const agencyName = req.body.agencyName;
  const proposedCode = req.body.proposedCode || req.body.agencyCode;
  const ownerName = req.body.ownerName;
  const phone = req.body.phone || req.body.ownerPhone;
  const whatsapp = req.body.whatsapp;
  const telegram = req.body.telegram;
  const country = req.body.country;
  const expectedHosts = req.body.expectedHosts;
  const experience = req.body.experience;
  const description = req.body.description || req.body.notes;
  const rawReferralCode = req.body.referralCode || req.body.invitedByAgencyCode;

  let invitedByAgencyCode: string | undefined;
  let invitedByAgencyId: mongoose.Types.ObjectId | undefined;
  if (rawReferralCode && typeof rawReferralCode === 'string' && rawReferralCode.trim().length > 0) {
    const cleanRef = rawReferralCode.trim().toUpperCase();
    const refAgency = await Agency.findOne({ agencyCode: cleanRef, status: 'approved' }).select('_id agencyCode');
    if (refAgency) {
      invitedByAgencyCode = refAgency.agencyCode;
      invitedByAgencyId = refAgency._id as mongoose.Types.ObjectId;
    }
  }

  if (!agencyName || typeof agencyName !== 'string' || agencyName.trim().length < 2) {
    return responses.badRequest(res, 'Please provide a valid Agency Name (minimum 2 characters)');
  }
  if (!phone || typeof phone !== 'string' || phone.trim().length < 6) {
    return responses.badRequest(res, 'Please provide a valid contact Phone Number');
  }

  // Check if user already submitted an application
  const existingApp = await Agency.findOne({ ownerId: userId });
  if (existingApp) {
    if (existingApp.status === 'pending') {
      return responses.badRequest(
        res,
        'You already have an agency application under review. Please wait for admin approval.'
      );
    }
    if (existingApp.status === 'approved') {
      return responses.badRequest(
        res,
        'You are already an official Agency Partner with code: ' + existingApp.agencyCode
      );
    }
  }

  // Generate or sanitize agency code
  const agencyCode = await generateAgencyCode(proposedCode);

  const newAgency = new Agency({
    agencyCode,
    agencyName: agencyName.trim(),
    ownerId: user._id,
    ownerName: (ownerName || user.fullName || user.username || 'Agency Owner').trim(),
    ownerUserId: user.userId ? String(user.userId) : user._id.toString(),
    ownerPhone: phone.trim(),
    ownerEmail: user.email || undefined,
    whatsapp: whatsapp ? whatsapp.trim() : undefined,
    telegram: telegram ? telegram.trim() : undefined,
    country: (country || user.country || 'Bangladesh').toString().trim(),
    expectedHosts: String(expectedHosts ?? '10-30').trim(),
    experience: experience ? String(experience).trim() : undefined,
    description: description ? String(description).trim() : undefined,
    invitedByAgencyCode,
    invitedByAgencyId,
    status: 'pending',
    commissionRate: 20,
    totalHosts: 0,
    totalEarnings: 0,
  });

  await newAgency.save();

  return responses.created(res, 'Agency application submitted successfully! Our team will review it shortly. ✨', {
    agency: newAgency,
  });
});

/**
 * USER: Get My Agency Application / Status
 * GET /api/agencies/my-application
 */
export const getMyAgencyApplication = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId);
  const agency = await Agency.findOne({
    $or: [
      { ownerId: userId },
      ...(user?.userId ? [{ ownerUserId: String(user.userId) }] : []),
    ],
  }).sort({ createdAt: -1 });

  if (!agency) {
    return responses.ok(res, 'No agency application found', {
      hasApplication: false,
      agency: null,
    });
  }

  // If approved, count joined streamers
  let joinedHostsCount = agency.totalHosts;
  if (agency.status === 'approved') {
    const liveHosts = await User.countDocuments({
      agencyCode: agency.agencyCode,
      agencyJoinStatus: 'approved',
    });
    if (liveHosts !== agency.totalHosts) {
      agency.totalHosts = liveHosts;
      await agency.save();
      joinedHostsCount = liveHosts;
    }
  }

  return responses.ok(res, 'Agency application retrieved successfully', {
    hasApplication: true,
    agency: {
      ...agency.toObject(),
      totalHosts: joinedHostsCount,
    },
  });
});

/**
 * USER: Get My Agency Details (If Approved)
 * GET /api/agencies/my-agency
 */
export const getMyAgencyDetails = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const agency = await Agency.findOne({ ownerId: userId, status: 'approved' });
  if (!agency) {
    return responses.notFound(res, 'Approved agency not found for this account');
  }

  // Fetch hosts list under this agency
  const hosts = await User.find({
    agencyCode: agency.agencyCode,
    agencyJoinStatus: 'approved',
  })
    .select('username fullName userId avatar isHost isLive hostStatus coins beans country createdAt lastActive')
    .sort({ createdAt: -1 })
    .limit(50);

  return responses.ok(res, 'Agency details retrieved successfully', {
    agency,
    hosts,
    totalHosts: hosts.length,
  });
});

/**
 * USER (AGENCY OWNER): Update My Agency Settings (Logo, Agency Name, Phone, WhatsApp, Telegram)
 * PUT /api/agencies/my-agency
 */
export const updateMyAgencySettings = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId).select('_id userId').lean();
  const agency = await Agency.findOne({
    status: 'approved',
    $or: [
      { ownerId: userId },
      ...(user?.userId ? [{ ownerUserId: String(user.userId) }] : []),
    ],
  }).sort({ createdAt: -1 });

  if (!agency) {
    return responses.notFound(res, 'Approved agency not found for this account');
  }

  const { agencyName, ownerPhone, whatsapp, telegram, logo } = req.body;

  if (agencyName !== undefined) {
    const trimmedName = String(agencyName).trim();
    if (trimmedName.length < 2) {
      return responses.badRequest(res, 'Agency Name must be at least 2 characters');
    }
    agency.agencyName = trimmedName;
  }

  if (ownerPhone !== undefined) {
    agency.ownerPhone = String(ownerPhone).trim();
  }

  if (whatsapp !== undefined) {
    agency.whatsapp = String(whatsapp).trim();
  }

  if (telegram !== undefined) {
    agency.telegram = String(telegram).trim();
  }

  // Handle Agency Logo file upload (Multipart -> Cloudinary optimized) or base64 / URL string
  if (req.file) {
    if (!isStorageConfigured()) {
      return responses.serverError(res, 'Media storage is not configured on server for agency logo upload');
    }
    const uploaded = await uploadToStorage(req.file, 'agencies', [], getRequestBaseUrl(req));
    agency.logo = uploaded.optimizedUrl || uploaded.secureUrl || uploaded.url;
  } else if (typeof logo === 'string' && logo.trim().length > 0) {
    const cleanLogo = logo.trim();
    if (cleanLogo.startsWith('data:image/')) {
      if (!isStorageConfigured()) {
        return responses.serverError(res, 'Media storage is not configured on server for agency logo upload');
      }
      const uploaded = await uploadToStorage(cleanLogo, 'agencies', [], getRequestBaseUrl(req));
      agency.logo = uploaded.optimizedUrl || uploaded.secureUrl || uploaded.url;
    } else {
      agency.logo = cleanLogo;
    }
  }

  await agency.save();

  // Sync updated agencyName & agencyLogo to all hosts/users belonging to this agency
  await User.updateMany(
    { agencyCode: agency.agencyCode },
    {
      $set: {
        agencyName: agency.agencyName,
        ...(agency.logo ? { agencyLogo: agency.logo } : {}),
      },
    }
  ).catch((err) => console.error('Error syncing agency updates to hosts:', err));

  return responses.ok(res, 'Agency settings updated successfully', {
    agency,
  });
});

/**
 * USER (AGENCY OWNER): Get Full Real Agency Center Dashboard (Rewards in Beans + All/Active Hosts + Sub-Agencies + Weekly Idol Data)
 * GET /api/agencies/my-dashboard
 */
export const getMyAgencyDashboard = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId).select('_id userId beans').lean();
  const agency = await Agency.findOne({
    status: 'approved',
    $or: [
      { ownerId: userId },
      ...(user?.userId ? [{ ownerUserId: String(user.userId) }] : []),
    ],
  }).sort({ createdAt: -1 });

  if (!agency) {
    return responses.notFound(res, 'Approved agency not found for this account');
  }

  const requestedMonth = typeof req.query?.month === 'string' ? req.query.month : undefined;
  const dashboard = await computeAgencyDashboardData(agency, requestedMonth);

  return responses.ok(res, 'Agency dashboard retrieved successfully', {
    agency: agency.toObject(),
    ownerBeansBalance: Number(user?.beans) || 0,
    ...dashboard,
  });
});

const agencyRewardLocks = new Set<string>();

/**
 * USER (AGENCY OWNER): Collect Host Invitation Reward or Active Agent Reward (Credits Beans directly to Agency Owner Wallet)
 * POST /api/agencies/rewards/collect
 */
export const collectAgencyReward = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const rewardType = String(req.body?.rewardType || '').trim();
  if (rewardType !== 'host_invitation' && rewardType !== 'active_agent') {
    return responses.badRequest(res, 'Invalid rewardType. Must be host_invitation or active_agent');
  }

  const owner = await User.findById(userId);
  if (!owner) {
    return responses.notFound(res, 'User not found');
  }

  const agency = await Agency.findOne({
    status: 'approved',
    $or: [
      { ownerId: owner._id },
      ...(owner.userId ? [{ ownerUserId: String(owner.userId) }] : []),
    ],
  }).sort({ createdAt: -1 });

  if (!agency) {
    return responses.notFound(res, 'Approved agency not found for this account');
  }

  const lockKey = `${agency._id}_${rewardType}`;
  if (agencyRewardLocks.has(lockKey)) {
    return responses.badRequest(res, 'Reward claim already in progress. Please retry.');
  }
  agencyRewardLocks.add(lockKey);
  try {
  const requestedMonth = typeof req.query?.month === 'string' ? req.query.month : undefined;
  const dashboard = await computeAgencyDashboardData(agency, requestedMonth);

  let claimedBeans = 0;
  let txTitle = '';
  let txRef = '';
  let txMeta: Record<string, any> = {};

  if (rewardType === 'host_invitation') {
    const inv = dashboard.hostInvitationReward;
    claimedBeans = inv.claimableBeans;
    if (claimedBeans <= 0) {
      return responses.badRequest(
        res,
        `No claimable Host Invitation Beans yet. Invited hosts unlock +${HOST_INVITE_PER_HOST_BEANS.toLocaleString()} Beans once they complete ≥ 1 hour live/mic or earn ≥ 5,000 Beans.`
      );
    }

    const existingHostIds = new Set<string>(
      Array.isArray(agency.claimedHostInviteIds) ? agency.claimedHostInviteIds.map(String) : []
    );
    for (const hid of inv.unclaimedHostIds) existingHostIds.add(hid);
    agency.claimedHostInviteIds = Array.from(existingHostIds);

    const existingMilestones = new Set<string>(
      Array.isArray(agency.claimedInviteMilestones) ? agency.claimedInviteMilestones.map(String) : []
    );
    for (const mc of inv.unclaimedMilestoneCodes) existingMilestones.add(mc);
    agency.claimedInviteMilestones = Array.from(existingMilestones);

    agency.hostInviteRewardBeans = (Number(agency.hostInviteRewardBeans) || 0) + claimedBeans;
    txTitle = `Agency Host Invitation Reward (${inv.unclaimedHostsCount} host${inv.unclaimedHostsCount === 1 ? '' : 's'}${inv.unclaimedMilestoneCodes.length > 0 ? ` + ${inv.unclaimedMilestoneCodes.length} milestone` : ''})`;
    txRef = `AG_INV_${agency.agencyCode}_${Date.now()}`;
    txMeta = {
      source: 'agency_host_invitation_reward',
      agencyId: agency._id,
      agencyCode: agency.agencyCode,
      claimedHostIds: inv.unclaimedHostIds,
      claimedMilestones: inv.unclaimedMilestoneCodes,
    };
  } else {
    const act = dashboard.activeAgentReward;
    claimedBeans = act.claimableBeans;
    if (claimedBeans <= 0) {
      return responses.badRequest(
        res,
        `No claimable Active Agent Beans for ${act.weekKey} yet. Reach ≥ 2 active hosts and ≥ 10k weekly team Beans to unlock Tier 1 (+5,000 Beans).`
      );
    }

    const existingKeys = new Set<string>(
      Array.isArray(agency.claimedActiveAgentKeys) ? agency.claimedActiveAgentKeys.map(String) : []
    );
    for (const k of act.unclaimedTierKeys) existingKeys.add(k);
    agency.claimedActiveAgentKeys = Array.from(existingKeys);

    agency.activeAgentRewardBeans = (Number(agency.activeAgentRewardBeans) || 0) + claimedBeans;
    txTitle = `Active Agent Weekly Reward (${act.weekKey})`;
    txRef = `AG_ACT_${agency.agencyCode}_${act.weekKey}_${Date.now()}`;
    txMeta = {
      source: 'agency_active_agent_reward',
      agencyId: agency._id,
      agencyCode: agency.agencyCode,
      weekKey: act.weekKey,
      claimedTierKeys: act.unclaimedTierKeys,
    };
  }

  // Credit real Beans atomically to Agency Owner's Bean Wallet & Agency totals
  const updatedOwner = await User.findByIdAndUpdate(
    owner._id,
    { $inc: { beans: claimedBeans } },
    { new: true }
  );
  const balanceAfter = updatedOwner?.beans ?? ((Number(owner.beans) || 0) + claimedBeans);
  const balanceBefore = balanceAfter - claimedBeans;

  agency.totalBeans = (Number(agency.totalBeans) || 0) + claimedBeans;
  agency.monthlyBeans = (Number(agency.monthlyBeans) || 0) + claimedBeans;
  agency.totalEarnings = (Number(agency.totalEarnings) || 0) + claimedBeans;

  await Promise.all([
    agency.save(),
    WalletTransaction.create({
      userId: owner._id,
      userNumericId: owner.userId ? String(owner.userId) : undefined,
      userName: owner.fullName || owner.username,
      walletType: 'bean',
      transactionType: 'bonus',
      title: txTitle,
      amount: claimedBeans,
      isPositive: true,
      balanceBefore,
      balanceAfter,
      status: 'completed',
      referenceId: txRef,
      metadata: txMeta,
    }),
  ]);

  const refreshedDashboard = await computeAgencyDashboardData(agency);

  return responses.ok(
    res,
    `Collected +${claimedBeans.toLocaleString()} Beans into your wallet!`,
    {
      rewardType,
      claimedBeans,
      ownerBeansBalance: balanceAfter,
      agency: agency.toObject(),
      ...refreshedDashboard,
    }
  );
  } finally {
    agencyRewardLocks.delete(lockKey);
  }
});

/**
 * PUBLIC: Get Approved Agencies List (For Streamers to browse/join)
 * GET /api/agencies/list
 */
export const getPublicAgencies = asyncHandler(async (req: Request, res: Response) => {
  const { search, country } = req.query;

  const query: any = { status: 'approved' };
  if (search && typeof search === 'string' && search.trim() !== '') {
    const s = search.trim();
    query.$or = [
      { agencyName: { $regex: s, $options: 'i' } },
      { agencyCode: { $regex: s, $options: 'i' } },
    ];
  }
  if (country && typeof country === 'string' && country !== 'all') {
    query.country = country;
  }

  const agencies = await Agency.find(query)
    .select('agencyCode agencyName logo banner country description commissionRate totalHosts')
    .sort({ totalHosts: -1, createdAt: -1 })
    .limit(30);

  return responses.ok(res, 'Agencies retrieved successfully', {
    agencies,
    total: agencies.length,
  });
});

// ==========================================
// ADMIN DASHBOARD CONTROLLERS
// ==========================================

/**
 * ADMIN: Get all agencies with pagination, search, status & stats
 * GET /api/agencies/admin/list
 */
export const getAdminAgencies = asyncHandler(async (req: Request, res: Response) => {
  const {
    search,
    status,
    country,
    page = '1',
    limit = '10',
    sortBy = 'createdAt',
    sortOrder = 'desc',
  } = req.query;

  const pageNum = Math.max(1, parseInt(page as string, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit as string, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  const filter: any = {};

  if (status && status !== 'all') {
    filter.status = status;
  }

  if (country && country !== 'all') {
    filter.country = country;
  }

  if (search && typeof search === 'string' && search.trim().length > 0) {
    const s = search.trim();
    filter.$or = [
      { agencyName: { $regex: s, $options: 'i' } },
      { agencyCode: { $regex: s, $options: 'i' } },
      { ownerName: { $regex: s, $options: 'i' } },
      { ownerPhone: { $regex: s, $options: 'i' } },
      { ownerEmail: { $regex: s, $options: 'i' } },
      { ownerUserId: { $regex: s, $options: 'i' } },
    ];
  }

  const sortOptions: any = {};
  sortOptions[sortBy as string] = sortOrder === 'asc' ? 1 : -1;

  const [agencies, total, stats] = await Promise.all([
    Agency.find(filter).sort(sortOptions).skip(skip).limit(limitNum).lean(),
    Agency.countDocuments(filter),
    Agency.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalHosts: { $sum: '$totalHosts' },
          totalEarnings: { $sum: '$totalEarnings' },
        },
      },
    ]),
  ]);

  // Format stats
  const statCounts: Record<string, number> = {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
    totalHosts: 0,
    totalEarnings: 0,
  };

  stats.forEach((item) => {
    statCounts.total += item.count;
    if (item._id && statCounts[item._id] !== undefined) {
      statCounts[item._id] = item.count;
    }
    statCounts.totalHosts += item.totalHosts || 0;
    statCounts.totalEarnings += item.totalEarnings || 0;
  });

  return responses.ok(res, 'Agencies retrieved successfully', {
    agencies,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
    },
    stats: statCounts,
  });
});

/**
 * Helper to find Agency by MongoDB _id or agencyCode
 */
const findAgencyByIdOrCode = async (id: string) => {
  if (!id || id === 'undefined' || id === 'null' || typeof id !== 'string') return null;
  const cleanId = id.trim();
  if (mongoose.Types.ObjectId.isValid(cleanId)) {
    const byId = await Agency.findById(cleanId);
    if (byId) return byId;
  }
  return await Agency.findOne({ agencyCode: cleanId.toUpperCase() });
};

/**
 * ADMIN: Get agency details by ID
 * GET /api/agencies/admin/:id
 */
export const getAgencyById = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  let agency = null;
  if (id && id !== 'undefined' && mongoose.Types.ObjectId.isValid(id)) {
    agency = await Agency.findById(id).populate('ownerId', 'username fullName email phone avatar userId numericId country');
  }
  if (!agency && id) {
    agency = await Agency.findOne({ agencyCode: id.toUpperCase() }).populate('ownerId', 'username fullName email phone avatar userId numericId country');
  }

  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  // Get hosts under agency
  const hosts = await User.find({
    agencyCode: agency.agencyCode,
    agencyJoinStatus: 'approved',
  })
    .select('username fullName userId avatar isHost isLive hostStatus coins beans country createdAt lastActive')
    .sort({ createdAt: -1 })
    .limit(100);

  return responses.ok(res, 'Agency details retrieved successfully', {
    agency,
    hosts,
    totalHosts: hosts.length,
  });
});

/**
 * ADMIN: Create new Agency manually
 * POST /api/agencies/admin/create
 */
export const createAdminAgency = asyncHandler(async (req: Request, res: Response) => {
  const {
    agencyName,
    agencyCode,
    ownerUserId,
    ownerName,
    ownerPhone,
    ownerEmail,
    whatsapp,
    telegram,
    country,
    commissionRate,
    monthlyTarget,
    status: requestedStatus = 'approved',
  } = req.body;
  const status = (req as AuthenticatedRequest).user?.type === 'employee' ? 'pending' : requestedStatus;

  if (!agencyName || !ownerName || !ownerPhone) {
    return responses.badRequest(res, 'Agency name, owner name, and owner phone are required');
  }

  let owner = null;
  if (ownerUserId) {
    owner = await User.findOne({
      $or: [{ userId: ownerUserId }, { _id: ownerUserId.match(/^[0-9a-fA-F]{24}$/) ? ownerUserId : null }],
    });
  }

  const code = await generateAgencyCode(agencyCode);

  const newAgency = new Agency({
    agencyCode: code,
    agencyName: agencyName.trim(),
    ownerId: owner ? owner._id : undefined,
    ownerName: ownerName.trim(),
    ownerUserId: owner ? (owner.userId ? String(owner.userId) : owner._id.toString()) : ownerUserId,
    ownerPhone: ownerPhone.trim(),
    ownerEmail: ownerEmail ? ownerEmail.trim() : (owner?.email || undefined),
    whatsapp: whatsapp ? whatsapp.trim() : undefined,
    telegram: telegram ? telegram.trim() : undefined,
    country: country || 'Bangladesh',
    commissionRate: Number(commissionRate) || 20,
    monthlyTarget: Number(monthlyTarget) || 100000,
    status,
    approvedAt: status === 'approved' ? new Date() : undefined,
    totalHosts: 0,
    totalEarnings: 0,
  });

  await newAgency.save();

  if (owner && status === 'approved') {
    owner.isVerifiedHost = true;
    owner.isHost = true;
    owner.hostStatus = 'active';
    owner.hostApplicationStatus = 'approved';
    owner.agencyCode = newAgency.agencyCode;
    owner.agencyJoinStatus = 'approved';
    owner.agencyJoinDate = owner.agencyJoinDate || new Date();
    await owner.save();
  }

  return responses.created(res, 'Agency created successfully', {
    agency: newAgency,
  });
});

/**
 * ADMIN: Update Agency details
 * PUT /api/agencies/admin/:id
 */
export const updateAdminAgency = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const {
    agencyName,
    ownerName,
    ownerPhone,
    ownerEmail,
    whatsapp,
    telegram,
    country,
    commissionRate,
    monthlyTarget,
    description,
    experience,
    logo,
  } = req.body;

  const agency = await findAgencyByIdOrCode(id);
  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  if (agencyName !== undefined) agency.agencyName = agencyName.trim();
  if (ownerName !== undefined) agency.ownerName = ownerName.trim();
  if (ownerPhone !== undefined) agency.ownerPhone = ownerPhone.trim();
  if (ownerEmail !== undefined) agency.ownerEmail = ownerEmail.trim();
  if (whatsapp !== undefined) agency.whatsapp = whatsapp.trim();
  if (telegram !== undefined) agency.telegram = telegram.trim();
  if (country !== undefined) agency.country = country.trim();
  if (commissionRate !== undefined) agency.commissionRate = Number(commissionRate);
  if (monthlyTarget !== undefined) agency.monthlyTarget = Number(monthlyTarget);
  if (description !== undefined) agency.description = description.trim();
  if (experience !== undefined) agency.experience = experience.trim();
  if (typeof logo === 'string' && logo.trim().length > 0) {
    const cleanLogo = logo.trim();
    if (cleanLogo.startsWith('data:image/') && isStorageConfigured()) {
      const uploaded = await uploadToStorage(cleanLogo, 'agencies', [], getRequestBaseUrl(req));
      agency.logo = uploaded.optimizedUrl || uploaded.secureUrl || uploaded.url;
    } else {
      agency.logo = cleanLogo;
    }
  }

  await agency.save();

  // Sync updated agencyName & agencyLogo to all hosts belonging to this agency
  await User.updateMany(
    { agencyCode: agency.agencyCode },
    {
      $set: {
        agencyName: agency.agencyName,
        ...(agency.logo ? { agencyLogo: agency.logo } : {}),
      },
    }
  ).catch((err) => console.error('Error syncing agency updates to hosts:', err));

  return responses.ok(res, 'Agency updated successfully', {
    agency,
  });
});

/**
 * ADMIN: Update Agency Status (Approve / Reject / Suspend)
 * PATCH /api/agencies/admin/:id/status
 */
export const updateAgencyStatus = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status, reason, rejectionReason, commissionRate } = req.body;

  if (!['pending', 'approved', 'rejected', 'suspended'].includes(status)) {
    return responses.badRequest(res, 'Invalid status value. Must be pending, approved, rejected, or suspended');
  }

  const agency = await findAgencyByIdOrCode(id);
  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  agency.status = status;

  if (status === 'approved') {
    agency.approvedAt = agency.approvedAt || new Date();
    agency.rejectionReason = undefined;
    agency.suspensionReason = undefined;
    if (commissionRate !== undefined && !isNaN(Number(commissionRate))) {
      agency.commissionRate = Number(commissionRate);
    }

    // Automatically make the Agency Owner an Approved Host under their own Agency
    let owner = null;
    if (agency.ownerId) {
      owner = await User.findById(agency.ownerId);
    }
    if (!owner && agency.ownerUserId) {
      owner = await User.findOne({
        $or: [
          { userId: isNaN(Number(agency.ownerUserId)) ? undefined : Number(agency.ownerUserId) },
          { _id: mongoose.Types.ObjectId.isValid(agency.ownerUserId) ? agency.ownerUserId : undefined },
        ].filter(Boolean) as any,
      });
    }
    if (!owner && agency.ownerPhone) {
      owner = await User.findOne({ phone: agency.ownerPhone.trim() });
    }
    if (!owner && agency.ownerEmail) {
      owner = await User.findOne({ email: agency.ownerEmail.toLowerCase().trim() });
    }

    if (owner) {
      owner.isVerifiedHost = true;
      owner.isHost = true;
      owner.hostStatus = 'active';
      owner.hostApplicationStatus = 'approved';
      owner.agencyCode = agency.agencyCode;
      owner.agencyJoinStatus = 'approved';
      owner.agencyJoinDate = owner.agencyJoinDate || new Date();
      await owner.save();

      if (!agency.ownerId) {
        agency.ownerId = owner._id;
      }
    }
  } else if (status === 'rejected') {
    agency.rejectionReason = (reason || rejectionReason) ? String(reason || rejectionReason).trim() : 'Application did not meet official requirements.';
  } else if (status === 'suspended') {
    agency.suspensionReason = reason ? String(reason).trim() : 'Suspended by system administrator.';
  }

  await agency.save();

  return responses.ok(
    res,
    `Agency status updated to '${status.toUpperCase()}' successfully.`,
    { agency }
  );
});

/**
 * ADMIN: Delete Agency
 * DELETE /api/agencies/admin/:id
 */
export const deleteAgency = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const agency = await findAgencyByIdOrCode(id);
  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  await Agency.findByIdAndDelete(agency._id);

  // Clean up associated coin seller records for this agency
  try {
    await CoinSeller.deleteMany({
      $or: [{ agencyId: agency._id }, { agencyCode: agency.agencyCode }, { userId: agency.ownerId }],
    });
    await CoinSellerApplication.deleteMany({
      $or: [{ agencyId: agency._id }, { agencyCode: agency.agencyCode }, { userId: agency.ownerId }],
    });
  } catch (err) {
    console.warn('Failed to clean up associated coin seller records for deleted agency:', err);
  }

  return responses.ok(res, `Agency '${agency.agencyName}' (${agency.agencyCode}) deleted successfully.`);
});

/**
 * AGENCY / ADMIN: Get Pending Hosts for Agency
 * GET /api/agencies/hosts/pending
 */
export const getAgencyPendingHosts = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const user = await User.findById(userId);
  let agencyCode = req.query.agencyCode || user?.agencyCode;

  if (!agencyCode && userId) {
    const ownedAgency = await Agency.findOne({
      $or: [
        { owner: userId },
        { ownerEmail: user?.email },
        { ownerPhone: user?.phone },
      ],
    });
    if (ownedAgency) {
      agencyCode = ownedAgency.agencyCode;
    }
  }

  if (!agencyCode) {
    return responses.badRequest(res, 'Agency code is required');
  }

  const pendingHosts = await User.find({
    agencyCode: String(agencyCode).toUpperCase(),
    agencyJoinStatus: 'pending',
  }).select('username fullName userId avatar country agencyJoinDate isVerifiedHost verificationStatus phone email');

  return responses.ok(res, 'Pending hosts retrieved successfully', {
    pendingHosts,
    agencyCode,
    total: pendingHosts.length,
  });
});

/**
 * AGENCY / ADMIN: Approve Host Join Request
 * POST /api/agencies/hosts/:hostUserId/approve
 */
export const approveHostJoinRequest = asyncHandler(async (req: any, res: Response) => {
  const { hostUserId } = req.params;
  const callerId = req.user?.id || req.user?._id;
  const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';

  const user = await User.findOne({
    $or: [
      { _id: mongoose.Types.ObjectId.isValid(hostUserId) ? hostUserId : undefined },
      { userId: isNaN(Number(hostUserId)) ? undefined : Number(hostUserId) },
      { username: hostUserId },
    ].filter(Boolean) as any,
  });

  if (!user) {
    return responses.notFound(res, 'Host user not found');
  }

  if (!isAdmin) {
    const callerAgency = await Agency.findOne({
      status: 'approved',
      agencyCode: user.agencyCode,
      $or: [{ ownerId: callerId }, ...(req.user?.userId ? [{ ownerUserId: String(req.user.userId) }] : [])],
    });
    if (!callerAgency) {
      return responses.forbidden(res, 'Only the owning agency or an admin can approve this host');
    }
  }

  user.agencyJoinStatus = 'approved';
  user.isHost = true;
  user.hostStatus = 'active';
  user.isVerifiedHost = true;
  user.verificationStatus = 'verified';
  user.verifiedDate = user.verifiedDate || new Date();
  user.verifiedRealName = user.verifiedRealName || user.fullName || user.username;
  user.verificationRejectReason = undefined;
  user.hostApplicationStatus = 'approved';
  await user.save();

  // Increment totalHosts in agency
  if (user.agencyCode) {
    const liveHosts = await User.countDocuments({
      agencyCode: user.agencyCode,
      agencyJoinStatus: 'approved',
    });
    await Agency.updateOne({ agencyCode: user.agencyCode }, { $set: { totalHosts: liveHosts } });
  }

  return responses.ok(res, `Host ${user.fullName || user.username} has been approved successfully.`, {
    user,
  });
});

/**
 * AGENCY / ADMIN: Reject Host Join Request
 * POST /api/agencies/hosts/:hostUserId/reject
 */
export const rejectHostJoinRequest = asyncHandler(async (req: any, res: Response) => {
  const { hostUserId } = req.params;
  const callerId = req.user?.id || req.user?._id;
  const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';

  const user = await User.findOne({
    $or: [
      { _id: mongoose.Types.ObjectId.isValid(hostUserId) ? hostUserId : undefined },
      { userId: isNaN(Number(hostUserId)) ? undefined : Number(hostUserId) },
      { username: hostUserId },
    ].filter(Boolean) as any,
  });

  if (!user) {
    return responses.notFound(res, 'Host user not found');
  }

  if (!isAdmin) {
    const callerAgency = await Agency.findOne({
      status: 'approved',
      agencyCode: user.agencyCode,
      $or: [{ ownerId: callerId }, ...(req.user?.userId ? [{ ownerUserId: String(req.user.userId) }] : [])],
    });
    if (!callerAgency) {
      return responses.forbidden(res, 'Only the owning agency or an admin can reject this host');
    }
  }

  user.agencyJoinStatus = 'rejected';
  user.hostApplicationStatus = 'rejected';
  await user.save();

  return responses.ok(res, `Host request for ${user.fullName || user.username} has been rejected.`, {
    user,
  });
});

/**
 * AGENCY / ADMIN: Remove Host From Agency
 * POST /api/agencies/hosts/:hostUserId/remove
 */
export const removeHostFromAgency = asyncHandler(async (req: any, res: Response) => {
  const { hostUserId } = req.params;
  const callerId = req.user?.id || req.user?._id;
  const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';

  const user = await User.findOne({
    $or: [
      { _id: mongoose.Types.ObjectId.isValid(hostUserId) ? hostUserId : undefined },
      { userId: isNaN(Number(hostUserId)) ? undefined : Number(hostUserId) },
      { username: hostUserId },
    ].filter(Boolean) as any,
  });

  if (!user) {
    return responses.notFound(res, 'Host user not found');
  }

  if (!isAdmin) {
    const callerAgency = await Agency.findOne({
      status: 'approved',
      agencyCode: user.agencyCode,
      $or: [{ ownerId: callerId }, ...(req.user?.userId ? [{ ownerUserId: String(req.user.userId) }] : [])],
    });
    if (!callerAgency) {
      return responses.forbidden(res, 'Only the owning agency or an admin can remove this host');
    }
  }

  const previousAgencyCode = user.agencyCode;
  user.agencyCode = undefined;
  user.agencyName = undefined;
  user.agencyLogo = undefined;
  user.agencyJoinStatus = 'none';
  user.agencyJoinDate = undefined;
  user.hostApplicationStatus = 'none';
  user.isHost = false;
  user.hostStatus = undefined;
  await user.save();

  if (previousAgencyCode) {
    const liveHosts = await User.countDocuments({
      agencyCode: previousAgencyCode,
      agencyJoinStatus: 'approved',
    });
    await Agency.updateOne({ agencyCode: previousAgencyCode }, { $set: { totalHosts: liveHosts } });
  }

  return responses.ok(res, `Host ${user.fullName || user.username} has been removed from agency.`);
});

/**
 * AGENCY: Send Join Request to BD
 * POST /api/agencies/join-bd
 */
export const requestJoinBD = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const { bdCode } = req.body;

  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  if (!bdCode || typeof bdCode !== 'string' || bdCode.trim().length === 0) {
    return responses.badRequest(res, 'Please provide a valid BD Code');
  }

  const cleanBdCode = bdCode.trim();
  const codeRegex = new RegExp(`^${cleanBdCode.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}$`, 'i');

  // Find agency owned by user
  const agency = await Agency.findOne({
    $or: [{ ownerId: userId }, { ownerUserId: String(userId) }],
    status: 'approved',
  });

  if (!agency) {
    return responses.badRequest(res, 'You do not have an approved agency');
  }

  // Find BD Leader by bdId or code or userNumericId or agencyCode
  const bd = await BD.findOne({
    $or: [
      { bdId: codeRegex },
      { code: codeRegex },
      { userNumericId: cleanBdCode },
      { agencyCode: codeRegex },
    ],
  });

  if (!bd) {
    return responses.notFound(res, `BD Leader with code "${cleanBdCode}" not found or inactive`);
  }

  // Update agency record
  agency.bdCode = bd.bdId || bd.code;
  agency.bdId = bd._id as any;
  agency.joinedBDName = bd.name;
  agency.bdJoinStatus = 'pending';
  await agency.save();

  return responses.ok(res, `BD join request sent to ${bd.name} (${bd.bdId}) successfully! ⏳`, {
    agency,
    bd,
  });
});

/**
 * AGENCY: Cancel BD Join Request
 * POST /api/agencies/cancel-bd-join
 */
export const cancelBDJoinRequest = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const agency = await Agency.findOne({
    $or: [{ ownerId: userId }, { ownerUserId: String(userId) }],
    status: 'approved',
  });

  if (!agency) {
    return responses.badRequest(res, 'You do not have an approved agency');
  }

  agency.bdJoinStatus = 'none';
  agency.bdCode = undefined;
  agency.bdId = undefined;
  agency.joinedBDName = undefined;
  await agency.save();

  return responses.ok(res, 'BD join request cancelled successfully.', { agency });
});



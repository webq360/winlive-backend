import { Setting } from '../models/Setting';

export interface GlobalAgencySupportPolicy {
  enabled: boolean;
  rate: number;
  durationDays: number;
}

export interface ResolvedAgencySupport {
  supportCommissionRate: number;
  supportRemainingDays: number;
  supportDurationDays: number;
  isSupportFix: boolean;
  isCustomOverride: boolean;
  mode: 'global' | 'custom' | 'disabled';
  globalRate: number;
  globalDurationDays: number;
  globalEnabled: boolean;
}

/**
 * Reads global New Agency Support Commission settings from MongoDB Setting collection.
 */
export async function getGlobalAgencySupportPolicy(): Promise<GlobalAgencySupportPolicy> {
  const doc = await Setting.findOne()
    .select('agencySupportEnabled agencySupportRate agencySupportDurationDays')
    .lean();

  if (!doc) {
    return { enabled: true, rate: 15, durationDays: 30 };
  }

  return {
    enabled: doc.agencySupportEnabled !== false,
    rate: Number.isFinite(Number(doc.agencySupportRate)) ? Number(doc.agencySupportRate) : 15,
    durationDays: Number.isFinite(Number(doc.agencySupportDurationDays))
      ? Number(doc.agencySupportDurationDays)
      : 30,
  };
}

/**
 * Resolves the effective Support Commission Rate & remaining days for a specific agency,
 * respecting per-agency custom overrides first, then falling back to global policy.
 */
export function resolveAgencySupportStatus(
  agency: any,
  globalPolicy: GlobalAgencySupportPolicy,
  now: Date = new Date()
): ResolvedAgencySupport {
  if (agency?.customSupportEnabled === false) {
    return {
      supportCommissionRate: 0,
      supportRemainingDays: 0,
      supportDurationDays: 0,
      isSupportFix: false,
      isCustomOverride: true,
      mode: 'disabled',
      globalRate: globalPolicy.rate,
      globalDurationDays: globalPolicy.durationDays,
      globalEnabled: globalPolicy.enabled,
    };
  }

  if (agency?.customSupportEnabled === true) {
    const rate = Number.isFinite(Number(agency.customSupportRate))
      ? Number(agency.customSupportRate)
      : globalPolicy.rate;
    const durationDays = Number.isFinite(Number(agency.customSupportDurationDays))
      ? Number(agency.customSupportDurationDays)
      : globalPolicy.durationDays;
    const startDate = agency.customSupportStartDate
      ? new Date(agency.customSupportStartDate)
      : agency.approvedAt
        ? new Date(agency.approvedAt)
        : agency.createdAt
          ? new Date(agency.createdAt)
          : now;
    const elapsedDays = Math.max(0, Math.floor((now.getTime() - startDate.getTime()) / 86400000));
    const remaining = Math.max(0, durationDays - elapsedDays);
    const activeRate = remaining > 0 ? rate : 0;

    return {
      supportCommissionRate: activeRate,
      supportRemainingDays: remaining,
      supportDurationDays: durationDays,
      isSupportFix: activeRate > 0,
      isCustomOverride: true,
      mode: 'custom',
      globalRate: globalPolicy.rate,
      globalDurationDays: globalPolicy.durationDays,
      globalEnabled: globalPolicy.enabled,
    };
  }

  // Global policy
  if (!globalPolicy.enabled || globalPolicy.rate <= 0 || globalPolicy.durationDays <= 0) {
    return {
      supportCommissionRate: 0,
      supportRemainingDays: 0,
      supportDurationDays: globalPolicy.durationDays,
      isSupportFix: false,
      isCustomOverride: false,
      mode: 'global',
      globalRate: globalPolicy.rate,
      globalDurationDays: globalPolicy.durationDays,
      globalEnabled: globalPolicy.enabled,
    };
  }

  const approvalDate = agency?.approvedAt
    ? new Date(agency.approvedAt)
    : agency?.createdAt
      ? new Date(agency.createdAt)
      : now;
  const elapsedDays = Math.max(0, Math.floor((now.getTime() - approvalDate.getTime()) / 86400000));
  const remaining = Math.max(0, globalPolicy.durationDays - elapsedDays);
  const activeRate = remaining > 0 ? globalPolicy.rate : 0;

  return {
    supportCommissionRate: activeRate,
    supportRemainingDays: remaining,
    supportDurationDays: globalPolicy.durationDays,
    isSupportFix: activeRate > 0,
    isCustomOverride: false,
    mode: 'global',
    globalRate: globalPolicy.rate,
    globalDurationDays: globalPolicy.durationDays,
    globalEnabled: globalPolicy.enabled,
  };
}

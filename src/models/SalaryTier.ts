import mongoose, { Schema, Document } from 'mongoose';

export type SalaryTargetType = 'host' | 'agency' | 'bd' | 'bdm';
export type HostTierGroup = 'newbie_boost' | 'standard';

export interface ISalaryTier extends Document {
  targetType: SalaryTargetType;
  tierGroup?: HostTierGroup; // 'newbie_boost' (1-7Days / After 7 Days) | 'standard' (SS..B)
  name: string;
  code: string;
  color?: string;
  badgeIcon?: string;
  description?: string;

  // Host criteria (7-day income & daily duration policy)
  minIncome7Days: number;        // Income for the last 7days (Diamonds)
  dailyValidHours: number;       // Daily valid duration (Hours/day)
  minHostDays: number;           // Min days since registration (e.g. 1 for 1-7Days, 8 for After 7 Days)
  maxHostDays?: number | null;   // Max days since registration (e.g. 7 for 1-7Days, null = forever)
  minLiveHours: number;
  minBeansReceived: number;      // Kept in sync with minIncome7Days for legacy compatibility
  minActiveDays: number;

  // Host commissions & rewards
  giftCommissionPercent: number; // % of coin gift value host receives as beans/diamonds
  hourlySalaryBeans: number;     // Salary (Diamonds / hour)
  targetBonusBeans: number;      // Subsidy / target bonus diamonds
  dailyRewardBeans: number;      // Daily reward (Diamonds) = hourlySalaryBeans * dailyValidHours
  dailyRewardUsd: number;        // Daily reward ($)

  // Agency criteria & commission
  minAgencyMonthlyBeans?: number;
  maxAgencyMonthlyBeans?: number;
  agencyCommissionPercent?: number;

  // BD & BDM criteria & salary
  minActiveAgencies?: number;
  minBDCount?: number;
  minTotalPlatformBeans?: number;
  monthlyBaseSalaryUsd?: number;

  order: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const SalaryTierSchema: Schema = new Schema(
  {
    targetType: {
      type: String,
      required: true,
      enum: ['host', 'agency', 'bd', 'bdm'],
      default: 'host',
      index: true,
    },
    tierGroup: {
      type: String,
      enum: ['newbie_boost', 'standard'],
      default: 'standard',
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    color: {
      type: String,
      default: '#F59E0B',
    },
    badgeIcon: {
      type: String,
      default: '👑',
    },
    description: {
      type: String,
      default: '',
    },

    // Host 7-day policy & requirements
    minIncome7Days: {
      type: Number,
      default: 0,
    },
    dailyValidHours: {
      type: Number,
      default: 1,
    },
    minHostDays: {
      type: Number,
      default: 0,
    },
    maxHostDays: {
      type: Number,
      default: null,
    },
    minLiveHours: {
      type: Number,
      default: 0,
    },
    minBeansReceived: {
      type: Number,
      default: 0,
    },
    minActiveDays: {
      type: Number,
      default: 0,
    },

    // Host Commission & Rewards
    giftCommissionPercent: {
      type: Number,
      default: 70, // Standard 70%
    },
    hourlySalaryBeans: {
      type: Number,
      default: 6000, // Diamonds/hr
    },
    targetBonusBeans: {
      type: Number,
      default: 0,
    },
    dailyRewardBeans: {
      type: Number,
      default: 6000,
    },
    dailyRewardUsd: {
      type: Number,
      default: 0,
    },

    // Agency
    minAgencyMonthlyBeans: {
      type: Number,
      default: 0,
    },
    maxAgencyMonthlyBeans: {
      type: Number,
      default: 0,
    },
    agencyCommissionPercent: {
      type: Number,
      default: 6, // Base 6% (Level D)
    },

    // BD & BDM
    minActiveAgencies: {
      type: Number,
      default: 0,
    },
    minBDCount: {
      type: Number,
      default: 0,
    },
    minTotalPlatformBeans: {
      type: Number,
      default: 0,
    },
    monthlyBaseSalaryUsd: {
      type: Number,
      default: 0,
    },

    order: {
      type: Number,
      default: 1,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

SalaryTierSchema.index({ targetType: 1, order: 1 });
SalaryTierSchema.index({ targetType: 1, code: 1 }, { unique: true });

export const SalaryTier = mongoose.model<ISalaryTier>('SalaryTier', SalaryTierSchema);
export default SalaryTier;

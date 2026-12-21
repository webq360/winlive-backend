import mongoose, { Schema, Document } from 'mongoose';

export interface ISetting extends Document {
  // Coin pricing & limits
  coinBaseAmount: number; // e.g. 10 units of the admin default currency
  coinBaseCoins: number; // e.g. 1000 Coins
  coinDefaultPrice: number; // Price per coin: coinBaseAmount / coinBaseCoins (e.g. 0.01)
  minCoinBuyAmount: number; // Minimum purchase amount in the admin default currency (e.g. 1.00)
  minCoinBuyCoins: number; // Minimum coins to buy (e.g. 100)
  coinSellerUserSaleRate?: number; // BDT per 1 Coin when Coin Seller sells to Users (e.g. 0.10)

  // Bean pricing & limits
  beanBaseAmount: number; // e.g. 10 units of the admin default currency
  beanBaseBeans: number; // e.g. 10000 Beans
  beanDefaultPrice: number; // Value per bean: beanBaseAmount / beanBaseBeans (e.g. 0.001)
  minBeanWithdrawAmount: number; // Minimum cashout amount in the admin default currency (e.g. 5.00)
  minBeanWithdrawBeans: number; // Minimum beans to withdraw (e.g. 5000)

  // Conversion
  beanConvertBaseBeans: number; // e.g. 100 Beans
  beanConvertBaseCoins: number; // e.g. 100 Coins
  beanToCoinRate: number; // 1 Bean = X Coins: beanConvertBaseCoins / beanConvertBaseBeans (e.g. 1.0, 0.8)
  minBeanToCoinConvert: number; // Minimum beans required to convert (default 100)

  // Live-gift settlement: Beans awarded per Coin spent on a recipient.
  giftConvertBaseCoins: number;
  giftConvertBaseBeans: number;
  giftCoinToBeanRate: number;
  luckyPocketMinCoins: number;
  luckyPocketMinPeople: number;

  // General settings
  appName: string;
  supportEmail: string;
  contactPhone: string;
  aboutText: string;

  // App & Maintenance
  bdmTargetRegions?: string[];
  appVersion: string;
  minAppVersion: string;
  maintenanceMode: boolean;
  pkBattleDefaultDurationSeconds?: number;
  pkBattleDurationsSeconds?: number[];

  // Agency New-Partner Support Policy
  agencySupportEnabled: boolean;
  agencySupportRate: number;
  agencySupportDurationDays: number;

  // Security
  twoFactorAuth: boolean;
  sessionTimeoutHours: number;

  createdAt: Date;
  updatedAt: Date;
}

const SettingSchema: Schema = new Schema(
  {
    // Coin Pricing & Limits
    coinBaseAmount: {
      type: Number,
      default: 10,
      min: 0.01,
    },
    coinBaseCoins: {
      type: Number,
      default: 1000,
      min: 1,
    },
    coinDefaultPrice: {
      type: Number,
      default: 0.01,
      min: 0.000001,
    },
    minCoinBuyAmount: {
      type: Number,
      default: 1.0,
      min: 0.01,
    },
    minCoinBuyCoins: {
      type: Number,
      default: 100,
      min: 1,
    },

    // Bean Pricing & Limits
    beanBaseAmount: {
      type: Number,
      default: 10,
      min: 0.01,
    },
    beanBaseBeans: {
      type: Number,
      default: 10000,
      min: 1,
    },
    beanDefaultPrice: {
      type: Number,
      default: 0.001,
      min: 0.000001,
    },
    minBeanWithdrawAmount: {
      type: Number,
      default: 5.0,
      min: 0.01,
    },
    minBeanWithdrawBeans: {
      type: Number,
      default: 5000,
      min: 1,
    },

    // Conversion
    beanConvertBaseBeans: {
      type: Number,
      default: 100,
      min: 1,
    },
    beanConvertBaseCoins: {
      type: Number,
      default: 100,
      min: 1,
    },
    beanToCoinRate: {
      type: Number,
      default: 1.0,
      min: 0.000001,
    },
    minBeanToCoinConvert: {
      type: Number,
      default: 100,
      min: 1,
    },
    // Gift Coin -> Bean conversion. Separate from the user Bean -> Coin exchange.
    giftConvertBaseCoins: { type: Number, default: 100, min: 1 },
    giftConvertBaseBeans: { type: Number, default: 60, min: 1 },
    giftCoinToBeanRate: { type: Number, default: 0.6, min: 0.000001 },
    luckyPocketMinCoins: { type: Number, default: 5000, min: 1, max: 999999999 },
    luckyPocketMinPeople: { type: Number, default: 1, min: 1, max: 50 },

    // General
    appName: {
      type: String,
      default: 'WinLive',
      trim: true,
    },
    supportEmail: {
      type: String,
      default: 'support@winlive.com',
      trim: true,
    },
    contactPhone: {
      type: String,
      default: '+880 1800-WINLIVE',
      trim: true,
    },
    aboutText: {
      type: String,
      default:
        'WinLive is the leading interactive voice social, live entertainment, and multiplayer gaming platform for connected communities worldwide.',
      trim: true,
    },

    // App & Maintenance
    appVersion: {
      type: String,
      default: '1.0.4',
      trim: true,
    },
    minAppVersion: {
      type: String,
      default: '1.0.0',
      trim: true,
    },
    maintenanceMode: {
      type: Boolean,
      default: false,
    },
    pkBattleDefaultDurationSeconds: {
      type: Number,
      default: 180,
      min: 30,
      max: 3600,
    },
    pkBattleDurationsSeconds: {
      type: [Number],
      default: [180, 300, 600],
    },

    // Agency New-Partner Support Policy
    agencySupportEnabled: {
      type: Boolean,
      default: true,
    },
    agencySupportRate: {
      type: Number,
      default: 15,
      min: 0,
      max: 100,
    },
    agencySupportDurationDays: {
      type: Number,
      default: 30,
      min: 0,
      max: 365,
    },
    bdmTargetRegions: {
      type: [String],
      default: ['South Asia', 'Southeast Asia', 'Middle East', 'Europe', 'North America', 'Global'],
    },
    coinSellerUserSaleRate: {
      type: Number,
      default: 0.10,
      min: 0,
    },

    // Security
    twoFactorAuth: {
      type: Boolean,
      default: true,
    },
    sessionTimeoutHours: {
      type: Number,
      default: 24,
    },
  },
  {
    timestamps: true,
  }
);

export const Setting = mongoose.model<ISetting>('Setting', SettingSchema);

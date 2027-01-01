import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';
import { Country } from './Country';
import { Currency } from './Currency';
import { resolveCountryCurrency } from '../utils/countryCurrency';
import { EntryEffectMedia, entryEffectMediaFields } from '../utils/entryEffect';

interface IUserDocument extends Document {
  userId?: number;
  username: string;
  fullName?: string;
  email: string;
  phone?: string;
  gender?: string;
  country?: string;
  currency?: string;
  dateOfBirth?: Date;
  age?: number;
  googleId?: string;
  password?: string;
  payPassword?: string;
  avatar?: string;
  coverImage?: string;
  bio?: string;
  level: number;
  richLevel?: number;
  charmLevel?: number;
  wealthExp?: number;
  charmExp?: number;
  monthlySend?: string;
  monthlyReceived?: string;
  coins: number;
  beans?: number;
  loginCount?: number;
  unlockedBadgeIds?: mongoose.Types.ObjectId[];
  equippedBadgeIds?: mongoose.Types.ObjectId[];
  followers: number;
  following?: number;
  friends?: number;
  visited?: number;
  visitors?: number;
  visitorsList?: Array<{
    userId: string;
    visitedAt: Date;
  }>;
  followingList?: string[];
  followersList?: string[];
  vipStatus: 'none' | 'silver' | 'gold' | 'platinum' | 'diamond';
  status: 'active' | 'inactive' | 'suspended' | 'banned';
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  isVerifiedHost?: boolean;
  isHost?: boolean;
  hostStatus?: string;
  verificationStatus?: 'unverified' | 'pending' | 'verified' | 'rejected';
  verifiedRealName?: string;
  verifiedDate?: Date;
  verificationRejectReason?: string;
  verificationSubmittedDate?: Date;
  verificationDocuments?: {
    idType?: string;
    idNumber?: string;
    idFrontUrl?: string;
    idBackUrl?: string;
    faceVideoUrl?: string;
    recordingId?: string;
    stepTimesMs?: number[];
    livenessScore?: number;
    livenessPassedSteps?: string[];
    verificationMethod?: string;
    verifiedAt?: Date;
  };
  hostApplicationStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  hostApplicationData?: any;
  agencyCode?: string;
  agencyName?: string;
  agencyLogo?: string;
  agencyJoinStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  agencyJoinDate?: Date;
  isAgencyOwner?: boolean;
  isCoinSeller?: boolean;
  coinSellerStatus?: 'none' | 'pending' | 'under_review' | 'approved' | 'rejected';
  isBD?: boolean;
  bdStatus?: 'none' | 'pending' | 'under_review' | 'approved' | 'rejected';
  isBDM?: boolean;
  bdmStatus?: 'none' | 'pending' | 'under_review' | 'approved' | 'rejected';
  isExcludedFromRanking?: boolean;
  hostMetrics?: any;
  hasActiveRoom?: boolean;
  activeRoomId?: string | null;
  referralCode?: string;
  referredBy?: string;
  invitedCount?: number;
  activeGamersCount?: number;
  referralEarnings?: number;
  unclaimedReferralBonus?: number;
  joinedDate: Date;
  lastActive?: Date;
  suspendedUntil?: Date | null;
  suspensionReason?: string | null;
  blockedUsers?: string[];
  fcmToken?: string; // Firebase Cloud Messaging token for push notifications
  equippedFrame?: {
    id?: string;
    name?: string;
    image?: string;
  } | null;
  equippedEntryEffect?: {
    id?: string;
    name?: string;
    image?: string;
    previewUrl?: string;
    entryMedia?: EntryEffectMedia;
  } | null;
  equippedTheme?: {
    id?: string;
    name?: string;
    image?: string;
  } | null;
  equippedChatBubble?: {
    id?: string;
    name?: string;
    image?: string;
  } | null;
  equippedSpecialBadge?: {
    id?: string;
    name?: string;
    image?: string;
  } | null;
  inventory?: Array<{
    itemId: string;
    name: string;
    category: string;
    image: string;
    previewUrl?: string;
    entryMedia?: EntryEffectMedia;
    purchasedAt: Date;
    expiresAt: Date | null;
  }>;
  preferences?: {
    voiceOn?: boolean;
    gameEntry?: boolean;
    entryEffect?: boolean;
    showOwnEntryEffect?: boolean;
    entryEffectSound?: boolean;
    giftEffects?: boolean;
    luckyGiftSound?: boolean;
    notificationSound?: boolean;
    language?: string;
  };
  comparePassword(password: string): Promise<boolean>;
  comparePayPassword(pin: string): Promise<boolean>;
}

const userSchema = new Schema<IUserDocument>(
  {
    userId: {
      type: Number,
      unique: true,
      sparse: true,
      index: true,
    },
    username: {
      type: String,
      required: [true, 'Username is required'],
      unique: true,
      trim: true,
      minlength: [3, 'Username must be at least 3 characters'],
      maxlength: [30, 'Username cannot exceed 30 characters'],
      match: [/^[a-zA-Z0-9_.-]+$/, 'Username can only contain alphanumeric characters, underscores, dots, and hyphens'],
    },
    fullName: {
      type: String,
      trim: true,
      maxlength: [100, 'Full name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email'],
    },
    phone: {
      type: String,
      trim: true,
      sparse: true,
      default: undefined,
    },
    gender: {
      type: String,
      enum: ['Male', 'Female', 'Other', ''],
      default: 'Male',
    },
    country: {
      type: String,
      trim: true,
      default: 'Bangladesh',
    },
    currency: { type: String, trim: true, uppercase: true, match: /^[A-Z]{3}$/ },
    dateOfBirth: {
      type: Date,
      default: null,
    },
    age: {
      type: Number,
      default: null,
    },
    googleId: {
      type: String,
      sparse: true,
      index: true,
      default: undefined,
    },
    password: {
      type: String,
      minlength: [6, 'Password must be at least 6 characters'],
      select: false, // Don't include password in queries by default
    },
    payPassword: {
      type: String,
      select: false, // 6-digit wallet & payment PIN hash
    },
    avatar: {
      type: String,
      default: null,
    },
    coverImage: {
      type: String,
      default: null,
    },
    bio: {
      type: String,
      default: null,
      maxlength: [200, 'Bio cannot exceed 200 characters'],
    },
    level: {
      type: Number,
      default: 1,
      min: 1,
      max: 99,
    },
    richLevel: {
      type: Number,
      default: 0,
    },
    charmLevel: {
      type: Number,
      default: 1,
    },
    wealthExp: {
      type: Number,
      default: 0,
      min: 0,
    },
    charmExp: {
      type: Number,
      default: 0,
      min: 0,
    },
    monthlySend: {
      type: String,
      default: '114K',
    },
    monthlyReceived: {
      type: String,
      default: '15.8K',
    },
    friends: {
      type: Number,
      default: 0,
      min: 0,
    },
    coins: {
      type: Number,
      default: 0,
      min: 0,
    },
    beans: {
      type: Number,
      default: 0,
      min: 0,
    },
    loginCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    unlockedBadgeIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Badge' }],
      default: [],
    },
    equippedBadgeIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Badge' }],
      default: [],
    },
    followers: {
      type: Number,
      default: 0,
      min: 0,
    },
    following: {
      type: Number,
      default: 0,
      min: 0,
    },
    visited: {
      type: Number,
      default: 0,
      min: 0,
    },
    visitors: {
      type: Number,
      default: 0,
      min: 0,
    },
    visitorsList: {
      type: [
        {
          userId: { type: String, required: true },
          visitedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    followingList: {
      type: [String],
      default: [],
    },
    followersList: {
      type: [String],
      default: [],
    },
    vipStatus: {
      type: String,
      enum: ['none', 'silver', 'gold', 'platinum', 'diamond'],
      default: 'none',
    },
    status: {
      type: String,
      enum: ['active', 'inactive', 'suspended', 'banned'],
      default: 'active',
    },
    suspendedUntil: {
      type: Date,
      default: null,
    },
    suspensionReason: {
      type: String,
      default: null,
      trim: true,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    isPhoneVerified: {
      type: Boolean,
      default: false,
    },
    isVerifiedHost: {
      type: Boolean,
      default: false,
    },
    verificationStatus: {
      type: String,
      enum: ['unverified', 'pending', 'verified', 'rejected'],
      default: 'unverified',
    },
    verifiedRealName: {
      type: String,
      default: null,
    },
    verifiedDate: {
      type: Date,
      default: null,
    },
    verificationRejectReason: {
      type: String,
      default: null,
    },
    verificationSubmittedDate: {
      type: Date,
      default: null,
    },
    verificationDocuments: {
      idType: { type: String, default: 'face_verification' },
      idNumber: { type: String, default: null },
      idFrontUrl: { type: String, default: null },
      idBackUrl: { type: String, default: null },
      faceVideoUrl: { type: String, default: null },
      recordingId: String,
      stepTimesMs: [Number],
      livenessScore: { type: Number, default: 0 },
      livenessPassedSteps: [{ type: String }],
      verificationMethod: { type: String, default: 'active_liveness' },
      verifiedAt: { type: Date, default: null },
    },
    hostApplicationStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
    },
    hostApplicationData: {
      type: Schema.Types.Mixed,
      default: null,
    },
    agencyCode: {
      type: String,
      default: null,
      trim: true,
    },
    agencyName: {
      type: String,
      default: null,
      trim: true,
    },
    agencyLogo: {
      type: String,
      default: null,
    },
    agencyJoinStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
    },
    agencyJoinDate: {
      type: Date,
      default: null,
    },
    isAgencyOwner: {
      type: Boolean,
      default: false,
    },
    isCoinSeller: {
      type: Boolean,
      default: false,
    },
    coinSellerStatus: {
      type: String,
      enum: ['none', 'pending', 'under_review', 'approved', 'rejected'],
      default: 'none',
    },
    isBD: {
      type: Boolean,
      default: false,
    },
    bdStatus: {
      type: String,
      enum: ['none', 'pending', 'under_review', 'approved', 'rejected'],
      default: 'none',
    },
    isBDM: {
      type: Boolean,
      default: false,
    },
    bdmStatus: {
      type: String,
      enum: ['none', 'pending', 'under_review', 'approved', 'rejected'],
      default: 'none',
    },
    isExcludedFromRanking: {
      type: Boolean,
      default: false,
      index: true,
    },
    hostMetrics: {
      type: Schema.Types.Mixed,
      default: null,
    },
    hasActiveRoom: {
      type: Boolean,
      default: false,
    },
    activeRoomId: {
      type: String,
      default: null,
    },
    referralCode: {
      type: String,
      sparse: true,
      index: true,
    },
    referredBy: {
      type: String,
      default: null,
    },
    invitedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    activeGamersCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    referralEarnings: {
      type: Number,
      default: 0,
      min: 0,
    },
    unclaimedReferralBonus: {
      type: Number,
      default: 0,
      min: 0,
    },
    joinedDate: {
      type: Date,
      default: Date.now,
    },
    lastActive: {
      type: Date,
      default: Date.now,
    },
    blockedUsers: {
      type: [String],
      default: [],
    },
    fcmToken: {
      type: String,
      sparse: true,
      default: undefined,
    },
    equippedFrame: {
      id: { type: String, default: null },
      name: { type: String, default: null },
      image: { type: String, default: null },
    },
    equippedEntryEffect: {
      id: { type: String, default: null },
      name: { type: String, default: null },
      image: { type: String, default: null },
      previewUrl: { type: String, default: null },
      entryMedia: { type: new Schema(entryEffectMediaFields, { _id: false }), default: undefined },
    },
    equippedTheme: {
      id: { type: String, default: null },
      name: { type: String, default: null },
      image: { type: String, default: null },
    },
    equippedChatBubble: {
      id: { type: String, default: null },
      name: { type: String, default: null },
      image: { type: String, default: null },
    },
    equippedSpecialBadge: {
      id: { type: String, default: null },
      name: { type: String, default: null },
      image: { type: String, default: null },
    },
    inventory: [
      {
        itemId: { type: String, required: true },
        name: { type: String, required: true },
        category: { type: String, required: true },
        image: { type: String, required: true },
        previewUrl: { type: String, default: '' },
        entryMedia: { type: new Schema(entryEffectMediaFields, { _id: false }), default: undefined },
        purchasedAt: { type: Date, default: Date.now },
        expiresAt: { type: Date, default: null },
      },
    ],
    preferences: {
      voiceOn: { type: Boolean, default: true },
      gameEntry: { type: Boolean, default: true },
      entryEffect: { type: Boolean, default: true },
      showOwnEntryEffect: { type: Boolean, default: undefined },
      entryEffectSound: { type: Boolean, default: true },
      giftEffects: { type: Boolean, default: true },
      luckyGiftSound: { type: Boolean, default: true },
      notificationSound: { type: Boolean, default: true },
      language: { type: String, default: 'English' },
    },
  },
  {
    timestamps: true,
  }
);

// Hash password and payPassword before saving
userSchema.pre<IUserDocument>('save', async function (next) {
  try {
    if (this.isNew || this.isModified('country')) {
      const [countries, currencies] = await Promise.all([
        Country.find({}).select('name isoCode').lean(),
        Currency.find({ status: 'active' }).select('currencyCode countryCode countryCodes status').lean(),
      ]);
      this.currency = resolveCountryCurrency(this.country || '', countries, currencies);
    }
    if (this.isModified('password') && this.password) {
      const salt = await bcrypt.genSalt(10);
      this.password = await bcrypt.hash(this.password, salt);
    }
    if (this.isModified('payPassword') && this.payPassword) {
      const salt = await bcrypt.genSalt(10);
      this.payPassword = await bcrypt.hash(this.payPassword, salt);
    }
    next();
  } catch (error) {
    next(error as Error);
  }
});

// Method to compare passwords
userSchema.methods.comparePassword = async function (password: string): Promise<boolean> {
  if (!this.password) return false;
  return await bcrypt.compare(password, this.password);
};

// Method to compare 6-digit pay password
userSchema.methods.comparePayPassword = async function (pin: string): Promise<boolean> {
  if (!this.payPassword) return false;
  return await bcrypt.compare(pin, this.payPassword);
};

// Remove password & payPassword from JSON response
userSchema.methods.toJSON = function () {
  const user = this.toObject();
  delete user.password;
  delete user.payPassword;
  return user;
};

export const User = mongoose.model<IUserDocument>('User', userSchema);

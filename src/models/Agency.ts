import mongoose, { Document, Schema } from 'mongoose';

export interface IAgency extends Document {
  agencyCode: string;
  agencyName: string;
  ownerId: mongoose.Types.ObjectId;
  ownerName: string;
  ownerUserId?: string;
  ownerPhone: string;
  ownerEmail?: string;
  whatsapp?: string;
  telegram?: string;
  country: string;
  logo?: string;
  banner?: string;
  description?: string;
  experience?: string;
  expectedHosts: string;
  commissionRate: number;
  monthlyTarget?: number;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejectionReason?: string;
  suspensionReason?: string;
  totalHosts: number;
  totalEarnings: number;
  totalBeans?: number;
  monthlyBeans?: number;
  bdCode?: string;
  bdJoinStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  bdId?: mongoose.Types.ObjectId;
  joinedBDName?: string;
  invitedByAgencyCode?: string;
  invitedByAgencyId?: mongoose.Types.ObjectId;
  claimedHostInviteIds?: string[];
  claimedInviteMilestones?: string[];
  claimedActiveAgentKeys?: string[];
  hostInviteRewardBeans?: number;
  activeAgentRewardBeans?: number;
  customSupportEnabled?: boolean | null;
  customSupportRate?: number | null;
  customSupportDurationDays?: number | null;
  customSupportStartDate?: Date | null;
  approvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const agencySchema = new Schema<IAgency>(
  {
    agencyCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    agencyName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    ownerName: {
      type: String,
      required: true,
      trim: true,
    },
    ownerUserId: {
      type: String,
      trim: true,
    },
    ownerPhone: {
      type: String,
      required: true,
      trim: true,
    },
    ownerEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    whatsapp: {
      type: String,
      trim: true,
    },
    telegram: {
      type: String,
      trim: true,
    },
    country: {
      type: String,
      required: true,
      default: 'Bangladesh',
    },
    logo: {
      type: String,
      default: 'assets/icons/agency_application.png',
    },
    banner: {
      type: String,
    },
    description: {
      type: String,
      trim: true,
    },
    experience: {
      type: String,
      trim: true,
    },
    expectedHosts: {
      type: String,
      default: '10-30',
    },
    commissionRate: {
      type: Number,
      required: true,
      default: 20, // 20%
    },
    monthlyTarget: {
      type: Number,
      default: 100000,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'suspended'],
      default: 'pending',
      index: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
    },
    suspensionReason: {
      type: String,
      trim: true,
    },
    totalHosts: {
      type: Number,
      default: 0,
    },
    totalEarnings: {
      type: Number,
      default: 0,
    },
    totalBeans: {
      type: Number,
      default: 0,
    },
    monthlyBeans: {
      type: Number,
      default: 0,
    },
    bdCode: {
      type: String,
      trim: true,
    },
    bdJoinStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
      index: true,
    },
    bdId: {
      type: Schema.Types.ObjectId,
      ref: 'BD',
    },
    joinedBDName: {
      type: String,
      trim: true,
    },
    invitedByAgencyCode: {
      type: String,
      trim: true,
      uppercase: true,
      index: true,
    },
    invitedByAgencyId: {
      type: Schema.Types.ObjectId,
      ref: 'Agency',
    },
    claimedHostInviteIds: {
      type: [String],
      default: [],
    },
    claimedInviteMilestones: {
      type: [String],
      default: [],
    },
    claimedActiveAgentKeys: {
      type: [String],
      default: [],
    },
    hostInviteRewardBeans: {
      type: Number,
      default: 0,
    },
    activeAgentRewardBeans: {
      type: Number,
      default: 0,
    },
    customSupportEnabled: {
      type: Boolean,
      default: null,
    },
    customSupportRate: {
      type: Number,
      default: null,
    },
    customSupportDurationDays: {
      type: Number,
      default: null,
    },
    customSupportStartDate: {
      type: Date,
      default: null,
    },
    approvedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Search indexes
agencySchema.index({ agencyName: 'text', agencyCode: 'text', ownerName: 'text' });

export const Agency = mongoose.model<IAgency>('Agency', agencySchema);
export default Agency;


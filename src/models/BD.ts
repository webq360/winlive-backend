import mongoose, { Document, Schema } from 'mongoose';

export interface IBD extends Document {
  bdId: string; // 6-digit unique numeric ID (e.g. 104859)
  code?: string; // alias for compatibility
  userId?: mongoose.Types.ObjectId | string;
  userNumericId?: string;
  name: string;
  email: string;
  phone: string;
  whatsapp?: string;
  logo?: string;
  agencyId?: mongoose.Types.ObjectId | string;
  agencyCode?: string;
  agencyName?: string;
  isVerified: boolean;
  bdmId?: mongoose.Types.ObjectId | string;
  bdmCode?: string;
  bdmName?: string;
  joinedBDMName?: string;
  bdmJoinStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  country: string;
  agenciesCount: number;
  hostsCount: number;
  commissionRate: number;
  monthlyTarget: number;
  monthlyRevenue: number;
  status: 'active' | 'pending' | 'suspended';
  createdAt: Date;
  updatedAt: Date;
}

const bdSchema = new Schema<IBD>(
  {
    bdId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    code: {
      type: String,
      trim: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    userNumericId: {
      type: String,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
    },
    whatsapp: {
      type: String,
      trim: true,
    },
    logo: {
      type: String,
      trim: true,
    },
    agencyId: {
      type: Schema.Types.ObjectId,
      ref: 'Agency',
      index: true,
    },
    agencyCode: {
      type: String,
      trim: true,
    },
    agencyName: {
      type: String,
      trim: true,
    },
    isVerified: {
      type: Boolean,
      default: true,
    },
    bdmId: {
      type: Schema.Types.ObjectId,
      ref: 'BDM',
      index: true,
    },
    bdmName: {
      type: String,
      trim: true,
    },
    joinedBDMName: {
      type: String,
      trim: true,
    },
    bdmCode: {
      type: String,
      trim: true,
    },
    bdmJoinStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
      index: true,
    },
    country: {
      type: String,
      default: 'Bangladesh',
      trim: true,
    },
    agenciesCount: {
      type: Number,
      default: 0,
    },
    hostsCount: {
      type: Number,
      default: 0,
    },
    commissionRate: {
      type: Number,
      default: 8.0,
    },
    monthlyTarget: {
      type: Number,
      default: 50000,
    },
    monthlyRevenue: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['active', 'pending', 'suspended'],
      default: 'active',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const BD = mongoose.model<IBD>('BD', bdSchema);
export default BD;

import mongoose, { Document, Schema } from 'mongoose';

export interface IBDM extends Document {
  bdmId: string;
  code?: string;
  userId?: mongoose.Types.ObjectId;
  userNumericId?: string;
  name: string;
  email: string;
  phone: string;
  whatsapp?: string;
  logo?: string;
  region: string;
  country: string;
  totalBDs: number;
  totalAgencies: number;
  totalHosts?: number;
  totalRevenue: number;
  monthlyBeans?: number;
  targetAchievement: number;
  commissionRate: number;
  status: 'active' | 'pending' | 'suspended';
  createdAt: Date;
  updatedAt: Date;
}

const bdmSchema = new Schema<IBDM>(
  {
    bdmId: {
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
    region: {
      type: String,
      default: 'South Asia',
      trim: true,
    },
    country: {
      type: String,
      default: 'Bangladesh',
      trim: true,
    },
    totalBDs: {
      type: Number,
      default: 0,
    },
    totalAgencies: {
      type: Number,
      default: 0,
    },
    totalHosts: {
      type: Number,
      default: 0,
    },
    totalRevenue: {
      type: Number,
      default: 0,
    },
    monthlyBeans: {
      type: Number,
      default: 0,
    },
    targetAchievement: {
      type: Number,
      default: 100,
    },
    commissionRate: {
      type: Number,
      default: 5.0,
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

export const BDM = mongoose.model<IBDM>('BDM', bdmSchema);
export default BDM;

import mongoose, { Document, Schema } from 'mongoose';

export interface IVipMember extends Document {
  userId?: mongoose.Types.ObjectId;
  userNumericId: string;
  userName: string;
  userAvatar?: string;
  packageId?: mongoose.Types.ObjectId;
  packageName: string;
  packageImage?: string;
  pricePaid: number;
  startDate: Date;
  expiryDate: Date;
  status: 'active' | 'expired' | 'revoked';
  createdAt: Date;
  updatedAt: Date;
}

const vipMemberSchema = new Schema<IVipMember>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    userNumericId: {
      type: String,
      default: '',
      trim: true,
      index: true,
    },
    userName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    userAvatar: {
      type: String,
      default: '',
      trim: true,
    },
    packageId: {
      type: Schema.Types.ObjectId,
      ref: 'VipPackage',
      default: null,
    },
    packageName: {
      type: String,
      required: true,
      trim: true,
    },
    packageImage: {
      type: String,
      default: '',
      trim: true,
    },
    pricePaid: {
      type: Number,
      default: 0,
    },
    startDate: {
      type: Date,
      default: Date.now,
    },
    expiryDate: {
      type: Date,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'expired', 'revoked'],
      default: 'active',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const VipMember = mongoose.model<IVipMember>('VipMember', vipMemberSchema);


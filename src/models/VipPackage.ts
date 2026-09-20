import mongoose, { Document, Schema } from 'mongoose';

export interface IVipPackage extends Document {
  name: string;
  image: string;
  price: number;
  duration: number; // in days
  benefits: string;
  activeMembers: number;
  status: 'active' | 'inactive';
  order: number;
  color?: string;
  createdAt: Date;
  updatedAt: Date;
}

const vipPackageSchema = new Schema<IVipPackage>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    image: {
      type: String,
      default: '',
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    duration: {
      type: Number,
      required: true,
      default: 30,
      min: 1,
    },
    benefits: {
      type: String,
      default: '',
      trim: true,
    },
    activeMembers: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    order: {
      type: Number,
      default: 0,
    },
    color: {
      type: String,
      default: '#F59E0B',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

export const VipPackage = mongoose.model<IVipPackage>('VipPackage', vipPackageSchema);


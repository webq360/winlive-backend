import mongoose, { Schema, Document } from 'mongoose';

export type UserTypeTarget = 'all' | 'user' | 'bdm' | 'bd' | 'host' | 'agency' | 'coin_seller';

export interface ICoinPlan extends Document {
  name: string;
  userType: UserTypeTarget;
  price: number;
  coins: number;
  bonus: number;
  currency: string;
  status: 'active' | 'inactive';
  badge?: string;
  description?: string;
  order: number;
  icon?: string;
  features?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const CoinPlanSchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Package name is required'],
      trim: true,
    },
    userType: {
      type: String,
      enum: ['all', 'user', 'bdm', 'bd', 'host', 'agency', 'coin_seller'],
      default: 'all',
      index: true,
    },
    price: {
      type: Number,
      required: [true, 'Price is required'],
      min: [0, 'Price cannot be negative'],
    },
    coins: {
      type: Number,
      required: [true, 'Coins count is required'],
      min: [1, 'Coins must be at least 1'],
    },
    bonus: {
      type: Number,
      default: 0,
      min: [0, 'Bonus cannot be negative'],
    },
    currency: {
      type: String,
      default: 'USD',
      trim: true,
      uppercase: true,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    badge: {
      type: String,
      trim: true,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    order: {
      type: Number,
      default: 0,
    },
    icon: {
      type: String,
      default: '',
    },
    features: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// Helpful index for sorting & filtering
CoinPlanSchema.index({ userType: 1, status: 1, price: 1 });

export const CoinPlan = mongoose.model<ICoinPlan>('CoinPlan', CoinPlanSchema);


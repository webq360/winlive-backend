import mongoose, { Document, Schema } from 'mongoose';

export interface ICoinSeller extends Document {
  merchantId: string;
  code?: string;
  merchantName: string;
  ownerName: string;
  userId?: mongoose.Types.ObjectId;
  userNumericId?: string;
  email?: string;
  phone: string;
  whatsapp?: string;
  agencyId?: mongoose.Types.ObjectId;
  agencyCode?: string;
  agencyName?: string;
  isVerified?: boolean;
  paymentMethods: string[];
  coinBalance: number;
  totalCoinsSold: number;
  totalRevenue: number;
  discountRate: number;
  dailyLimit: number;
  rating: number;
  status: 'active' | 'pending' | 'suspended';
  createdAt: Date;
  updatedAt: Date;
}

const coinSellerSchema = new Schema<ICoinSeller>(
  {
    merchantId: {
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
    merchantName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    ownerName: {
      type: String,
      required: true,
      trim: true,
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
    email: {
      type: String,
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
    paymentMethods: {
      type: [String],
      default: ['bKash', 'Nagad', 'Rocket', 'Bank Transfer'],
    },
    coinBalance: {
      type: Number,
      default: 0,
    },
    totalCoinsSold: {
      type: Number,
      default: 0,
    },
    totalRevenue: {
      type: Number,
      default: 0,
    },
    discountRate: {
      type: Number,
      default: 3.5,
    },
    dailyLimit: {
      type: Number,
      default: 2000000,
    },
    rating: {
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

export const CoinSeller = mongoose.model<ICoinSeller>('CoinSeller', coinSellerSchema);
export default CoinSeller;

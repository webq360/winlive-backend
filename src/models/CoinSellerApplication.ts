import mongoose, { Document, Schema } from 'mongoose';

export interface ICoinSellerApplication extends Document {
  userId: mongoose.Types.ObjectId;
  userNumericId?: string;
  userName: string;
  userEmail?: string;
  phone: string;
  whatsapp?: string;
  country?: string;
  agencyId?: mongoose.Types.ObjectId;
  agencyCode?: string;
  agencyName: string;
  monthlyCapacity?: string;
  experience?: string;
  status: 'pending' | 'under_review' | 'approved' | 'rejected';
  rejectionReason?: string;
  reviewedBy?: mongoose.Types.ObjectId;
  reviewedAt?: Date;
  approvedAt?: Date;
  coinSellerId?: mongoose.Types.ObjectId; // Reference to created CoinSeller if approved
  createdAt: Date;
  updatedAt: Date;
}

const coinSellerApplicationSchema = new Schema<ICoinSellerApplication>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    userNumericId: {
      type: String,
      trim: true,
      index: true,
    },
    userName: {
      type: String,
      required: true,
      trim: true,
    },
    userEmail: {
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
    country: {
      type: String,
      trim: true,
      default: 'Bangladesh',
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
      required: true,
      trim: true,
    },
    monthlyCapacity: {
      type: String,
      default: 'Standard',
    },
    experience: {
      type: String,
      default: 'Official Partner',
    },
    status: {
      type: String,
      enum: ['pending', 'under_review', 'approved', 'rejected'],
      default: 'under_review',
      index: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: 'Admin',
    },
    reviewedAt: {
      type: Date,
    },
    approvedAt: {
      type: Date,
    },
    coinSellerId: {
      type: Schema.Types.ObjectId,
      ref: 'CoinSeller',
    },
  },
  {
    timestamps: true,
  }
);

// Index for finding user's application
coinSellerApplicationSchema.index({ userId: 1, status: 1 });

// Prevent multiple active applications from same user
coinSellerApplicationSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['pending', 'under_review', 'approved'] },
    },
  }
);

export const CoinSellerApplication = mongoose.model<ICoinSellerApplication>(
  'CoinSellerApplication',
  coinSellerApplicationSchema
);

export default CoinSellerApplication;

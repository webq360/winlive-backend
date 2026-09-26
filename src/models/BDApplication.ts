import mongoose, { Document, Schema } from 'mongoose';

export interface IBDApplication extends Document {
  userId: mongoose.Types.ObjectId;
  fullName: string;
  phone: string;
  email: string;
  experience: string;
  referralPlan: string;
  targetMarket: string;
  whyJoin: string;
  status: 'pending' | 'under_review' | 'approved' | 'rejected';
  rejectionReason?: string;
  submittedAt: Date;
  reviewedAt?: Date;
  reviewedBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const BDApplicationSchema: Schema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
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
    experience: {
      type: String,
      required: true,
    },
    referralPlan: {
      type: String,
      required: true,
    },
    targetMarket: {
      type: String,
      required: true,
    },
    whyJoin: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'under_review', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    rejectionReason: {
      type: String,
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
    reviewedAt: {
      type: Date,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: 'Admin',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient queries
BDApplicationSchema.index({ userId: 1, status: 1 });
BDApplicationSchema.index({ status: 1, submittedAt: -1 });
BDApplicationSchema.index({ createdAt: -1 });

export default mongoose.model<IBDApplication>('BDApplication', BDApplicationSchema);

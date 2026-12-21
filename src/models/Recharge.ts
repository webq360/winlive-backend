import mongoose, { Schema, Document } from 'mongoose';

export type RechargeStatus = 'completed' | 'pending' | 'failed' | 'refunded' | 'rejected';

export interface IRecharge extends Document {
  userId?: mongoose.Types.ObjectId;
  userNumericId?: string;
  userName: string;
  userEmail?: string;
  userPhone?: string;
  userAvatar?: string;
  userRole?: string;
  packageName: string;
  coins: number;
  bonusCoins: number;
  totalCoins: number;
  amount: number;
  currency: string;
  paymentMethod: string;
  transactionId: string;
  gatewayTransactionId?: string;
  paymentPhone?: string;
  paymentAccount?: string;
  bankName?: string;
  branchName?: string;
  accountNumber?: string;
  proofImage?: string;
  status: RechargeStatus;
  adminNote?: string;
  failureReason?: string;
  processedAt?: Date;
  processedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const RechargeSchema: Schema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
    userNumericId: {
      type: String,
      trim: true,
      default: '',
    },
    userName: {
      type: String,
      required: [true, 'User name is required'],
      trim: true,
    },
    userEmail: {
      type: String,
      trim: true,
      default: '',
    },
    userPhone: {
      type: String,
      trim: true,
      default: '',
    },
    userAvatar: {
      type: String,
      default: '',
    },
    userRole: {
      type: String,
      default: 'User',
    },
    packageName: {
      type: String,
      required: [true, 'Package name is required'],
      trim: true,
    },
    coins: {
      type: Number,
      required: [true, 'Coins amount is required'],
      min: [1, 'Coins must be at least 1'],
    },
    bonusCoins: {
      type: Number,
      default: 0,
    },
    totalCoins: {
      type: Number,
      required: true,
    },
    amount: {
      type: Number,
      required: [true, 'Payment amount is required'],
      min: [0, 'Amount must be positive'],
    },
    currency: {
      type: String,
      default: 'BDT',
      trim: true,
      uppercase: true,
    },
    paymentMethod: {
      type: String,
      required: [true, 'Payment method is required'],
      trim: true,
    },
    transactionId: {
      type: String,
      required: [true, 'Transaction ID is required'],
      unique: true,
      trim: true,
    },
    gatewayTransactionId: {
      type: String,
      trim: true,
      default: '',
    },
    paymentPhone: {
      type: String,
      trim: true,
      default: '',
    },
    paymentAccount: {
      type: String,
      trim: true,
      default: '',
    },
    bankName: {
      type: String,
      trim: true,
      default: '',
    },
    branchName: {
      type: String,
      trim: true,
      default: '',
    },
    accountNumber: {
      type: String,
      trim: true,
      default: '',
    },
    proofImage: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['completed', 'pending', 'failed', 'refunded', 'rejected'],
      default: 'pending',
      index: true,
    },
    adminNote: {
      type: String,
      trim: true,
      default: '',
    },
    failureReason: {
      type: String,
      trim: true,
      default: '',
    },
    processedAt: {
      type: Date,
    },
    processedBy: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

RechargeSchema.index({ status: 1, createdAt: -1 });

export const Recharge = mongoose.model<IRecharge>('Recharge', RechargeSchema);


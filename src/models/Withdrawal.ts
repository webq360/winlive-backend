import mongoose, { Schema, Document } from 'mongoose';

export type WithdrawalStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface IWithdrawal extends Document {
  userId?: mongoose.Types.ObjectId;
  userName: string;
  userEmail?: string;
  userPhone?: string;
  userAvatar?: string;
  userRole?: string;
  amount: number;
  currency: string;
  diamonds: number;
  paymentMethod: string;
  accountName: string;
  accountNumber: string;
  bankName?: string;
  branchName?: string;
  routingNumber?: string;
  swiftCode?: string;
  walletAddress?: string;
  status: WithdrawalStatus;
  adminNote?: string;
  rejectionReason?: string;
  transactionId?: string;
  processedAt?: Date;
  processedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WithdrawalSchema: Schema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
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
      default: 'Host',
    },
    amount: {
      type: Number,
      required: [true, 'Withdrawal amount is required'],
      min: [0.01, 'Amount must be greater than 0'],
    },
    currency: {
      type: String,
      default: 'USD',
      trim: true,
      uppercase: true,
    },
    diamonds: {
      type: Number,
      default: 0,
    },
    paymentMethod: {
      type: String,
      required: [true, 'Payment method is required'],
      trim: true,
    },
    accountName: {
      type: String,
      required: [true, 'Account name is required'],
      trim: true,
    },
    accountNumber: {
      type: String,
      required: [true, 'Account number is required'],
      trim: true,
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
    routingNumber: {
      type: String,
      trim: true,
      default: '',
    },
    swiftCode: {
      type: String,
      trim: true,
      default: '',
    },
    walletAddress: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled'],
      default: 'pending',
      index: true,
    },
    adminNote: {
      type: String,
      trim: true,
      default: '',
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: '',
    },
    transactionId: {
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

WithdrawalSchema.index({ status: 1, createdAt: -1 });

export const Withdrawal = mongoose.model<IWithdrawal>('Withdrawal', WithdrawalSchema);


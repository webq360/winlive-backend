import mongoose, { Schema, Document } from 'mongoose';

export type WalletType = 'coin' | 'bean';
export type TransactionType =
  | 'recharge'
  | 'conversion_in'
  | 'conversion_out'
  | 'withdrawal'
  | 'gift_send'
  | 'gift_receive'
  | 'store_purchase'
  | 'red_packet_send'
  | 'red_packet_claim'
  | 'bonus'
  | 'earning';

export type TransactionStatus = 'completed' | 'pending' | 'failed' | 'rejected' | 'cancelled';

export interface IWalletTransaction extends Document {
  userId: mongoose.Types.ObjectId;
  userNumericId?: string;
  userName?: string;
  walletType: WalletType;
  transactionType: TransactionType;
  title: string;
  amount: number;
  isPositive: boolean;
  balanceBefore?: number;
  balanceAfter?: number;
  status: TransactionStatus;
  referenceId?: string;
  metadata?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const WalletTransactionSchema: Schema = new Schema(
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
      trim: true,
    },
    walletType: {
      type: String,
      enum: ['coin', 'bean'],
      required: true,
      index: true,
    },
    transactionType: {
      type: String,
      enum: [
        'recharge',
        'conversion_in',
        'conversion_out',
        'withdrawal',
        'gift_send',
        'gift_receive',
      'store_purchase',
      'red_packet_send',
      'red_packet_claim',
        'bonus',
        'earning',
      ],
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    isPositive: {
      type: Boolean,
      required: true,
    },
    balanceBefore: {
      type: Number,
      default: 0,
    },
    balanceAfter: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['completed', 'pending', 'failed', 'rejected', 'cancelled'],
      default: 'completed',
      index: true,
    },
    referenceId: {
      type: String,
      trim: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

WalletTransactionSchema.index({ userId: 1, walletType: 1, createdAt: -1 });
WalletTransactionSchema.index({ referenceId: 1, walletType: 1, transactionType: 1, status: 1 });
WalletTransactionSchema.index(
  { 'metadata.roomHostId': 1, walletType: 1, transactionType: 1, status: 1 },
  { partialFilterExpression: { 'metadata.roomHostId': { $exists: true } } },
);

export const WalletTransaction = mongoose.model<IWalletTransaction>(
  'WalletTransaction',
  WalletTransactionSchema
);

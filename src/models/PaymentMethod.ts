import mongoose, { Schema, Document } from 'mongoose';

export type WalletType = 'mobile_banking' | 'bank_transfer';
export type MobileAccountType = 'personal' | 'merchant' | 'agent';

export interface IPaymentMethod extends Document {
  name: string;
  country: string;
  countryCode?: string;
  currency: string;
  walletType: WalletType;
  accountType?: MobileAccountType | string;
  accountNumber: string;
  accountHolderName?: string;
  bankName?: string;
  branchName?: string;
  routingNumber?: string;
  swiftCode?: string;
  icon?: string;
  instructions?: string;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  totalReceived: number;
  totalWithdrawn: number;
  currentBalance: number;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentMethodSchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Wallet name is required'],
      trim: true,
    },
    country: {
      type: String,
      required: [true, 'Country is required'],
      trim: true,
      index: true,
    },
    countryCode: {
      type: String,
      trim: true,
      default: '',
    },
    currency: {
      type: String,
      required: [true, 'Currency is required'],
      trim: true,
      uppercase: true,
      default: 'BDT',
    },
    walletType: {
      type: String,
      enum: ['mobile_banking', 'bank_transfer'],
      required: [true, 'Wallet type is required'],
      default: 'mobile_banking',
      index: true,
    },
    accountType: {
      type: String,
      trim: true,
      default: 'personal',
    },
    accountNumber: {
      type: String,
      required: [true, 'Account number is required'],
      trim: true,
    },
    accountHolderName: {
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
    icon: {
      type: String,
      trim: true,
      default: '',
    },
    instructions: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    totalReceived: {
      type: Number,
      default: 0,
    },
    totalWithdrawn: {
      type: Number,
      default: 0,
    },
    currentBalance: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

PaymentMethodSchema.index({ country: 1, isActive: 1, sortOrder: 1 });

export const PaymentMethod = mongoose.model<IPaymentMethod>('PaymentMethod', PaymentMethodSchema);

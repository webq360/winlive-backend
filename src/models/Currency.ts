import mongoose, { Schema, Document } from 'mongoose';

export interface ICurrency extends Document {
  name: string;
  symbol: string;
  countryCode: string;
  currencyCode: string;
  isDefault: boolean;
  status: 'active' | 'inactive';
  rateToUSD?: number;
  exchangeAnchor?: number;
  countryCodes?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const CurrencySchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Currency name is required'],
      trim: true,
    },
    symbol: {
      type: String,
      required: [true, 'Currency symbol is required'],
      trim: true,
    },
    countryCode: {
      type: String,
      required: [true, 'Country code is required'],
      trim: true,
      uppercase: true,
    },
    currencyCode: {
      type: String,
      required: [true, 'Currency code is required'],
      trim: true,
      uppercase: true,
      unique: true,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
    },
    rateToUSD: {
      type: Number,
      default: 1,
    },
    exchangeAnchor: { type: Number, min: Number.MIN_VALUE },
    countryCodes: [{ type: String, trim: true, uppercase: true }],
  },
  {
    timestamps: true,
  }
);

export const Currency = mongoose.model<ICurrency>('Currency', CurrencySchema);


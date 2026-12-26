import mongoose, { Document, Schema } from 'mongoose';

export interface ICoinSellerSale extends Document {
  sellerUserId: mongoose.Types.ObjectId;
  sellerMerchantId?: string;
  recipientUserId: mongoose.Types.ObjectId;
  recipientNumericId?: string;
  recipientName: string;
  recipientAvatar?: string;
  coinAmount: number;
  sellPrice: number;
  currency?: string;
  paymentMethod: string;
  transactionId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const coinSellerSaleSchema = new Schema<ICoinSellerSale>(
  {
    sellerUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sellerMerchantId: {
      type: String,
      trim: true,
    },
    recipientUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    recipientNumericId: {
      type: String,
      trim: true,
    },
    recipientName: {
      type: String,
      required: true,
      trim: true,
    },
    recipientAvatar: {
      type: String,
      default: '',
    },
    coinAmount: {
      type: Number,
      required: true,
      min: 1,
    },
    currency: { type: String, uppercase: true, trim: true },
    sellPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentMethod: {
      type: String,
      default: 'bKash',
      trim: true,
    },
    transactionId: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

coinSellerSaleSchema.index({ sellerUserId: 1, createdAt: -1 });

export const CoinSellerSale = mongoose.model<ICoinSellerSale>('CoinSellerSale', coinSellerSaleSchema);
export default CoinSellerSale;

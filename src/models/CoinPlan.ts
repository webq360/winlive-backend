import mongoose, { Schema, Document } from 'mongoose';

export interface ICoinPlan extends Document {
  name: string;
  baseCoins: number;
  coinSellerBuyingPrice: number;
  coinSellerSellingPrice: number;
  userBuyingPrice: number;
  coinSellerBonusPercentage: number;
  userBonusPercentage: number;
  status: 'active' | 'inactive';
  description?: string;
  badge?: string;
  currency: string;
  order: number;
  icon?: string;
  features?: string[];
  // Backwards compatibility legacy fields
  price?: number;
  coins?: number;
  bonus?: number;
  userType?: string;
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
    baseCoins: {
      type: Number,
      required: [true, 'Base coins count is required'],
      min: [1, 'Base coins must be at least 1'],
      default: 100,
    },
    coinSellerBuyingPrice: {
      type: Number,
      required: [true, 'Coin seller buying price is required'],
      min: [0, 'Buying price cannot be negative'],
      default: 0.8,
    },
    coinSellerSellingPrice: {
      type: Number,
      required: [true, 'Coin seller selling price is required'],
      min: [0, 'Selling price cannot be negative'],
      default: 1.0,
    },
    userBuyingPrice: {
      type: Number,
      required: [true, 'User buying price is required'],
      min: [0, 'User buying price cannot be negative'],
      default: 1.0,
    },
    coinSellerBonusPercentage: {
      type: Number,
      default: 0,
      min: [0, 'Bonus percentage cannot be negative'],
    },
    userBonusPercentage: {
      type: Number,
      default: 0,
      min: [0, 'Bonus percentage cannot be negative'],
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    badge: {
      type: String,
      trim: true,
      default: '',
    },
    currency: {
      type: String,
      default: 'USD',
      trim: true,
      uppercase: true,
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
    // Legacy support fields
    price: {
      type: Number,
      default: 1.0,
    },
    coins: {
      type: Number,
      default: 100,
    },
    bonus: {
      type: Number,
      default: 0,
    },
    userType: {
      type: String,
      default: 'all',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Pre-save hook to ensure userBuyingPrice == coinSellerSellingPrice & sync legacy fields
CoinPlanSchema.pre('save', function (next) {
  // Enforce equality: userBuyingPrice = coinSellerSellingPrice
  if (this.coinSellerSellingPrice !== undefined && this.userBuyingPrice === undefined) {
    this.userBuyingPrice = this.coinSellerSellingPrice;
  }
  if (this.userBuyingPrice !== undefined && this.coinSellerSellingPrice === undefined) {
    this.coinSellerSellingPrice = this.userBuyingPrice;
  }

  // Ensure user buying price and seller selling price are identical
  if (this.userBuyingPrice !== undefined) {
    this.coinSellerSellingPrice = this.userBuyingPrice;
  }

  // Sync legacy compatibility fields
  this.price = this.userBuyingPrice ?? 1.0;
  this.coins = this.baseCoins ?? 100;
  this.bonus = Math.round((this.baseCoins ?? 100) * ((this.userBonusPercentage ?? 0) / 100));
  if (!this.userType) {
    this.userType = 'all';
  }

  next();
});

// Index for performant querying and sorting
CoinPlanSchema.index({ status: 1, order: 1, userBuyingPrice: 1 });

export const CoinPlan = mongoose.model<ICoinPlan>('CoinPlan', CoinPlanSchema);

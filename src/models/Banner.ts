import mongoose, { Document, Schema } from 'mongoose';

export interface IBanner extends Document {
  title: string;
  image: string;
  targetPage: string;
  targetPages?: string[];
  position: string;
  actionType: 'url' | 'room' | 'recharge' | 'game' | 'profile' | 'none';
  actionValue?: string;
  status: 'active' | 'inactive';
  startDate?: Date;
  endDate?: Date;
  order: number;
  clicksCount: number;
  viewsCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const bannerSchema = new Schema<IBanner>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    image: {
      type: String,
      required: true,
      trim: true,
    },
    targetPage: {
      type: String,
      default: 'home_live',
      index: true,
    },
    targetPages: {
      type: [String],
      default: undefined,
      index: true,
    },
    position: {
      type: String,
      default: 'hero',
      index: true,
    },
    actionType: {
      type: String,
      enum: ['url', 'room', 'recharge', 'game', 'profile', 'none'],
      default: 'none',
    },
    actionValue: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    startDate: {
      type: Date,
    },
    endDate: {
      type: Date,
    },
    order: {
      type: Number,
      default: 1,
      index: true,
    },
    clicksCount: {
      type: Number,
      default: 0,
    },
    viewsCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

export const Banner = mongoose.model<IBanner>('Banner', bannerSchema);
export default Banner;


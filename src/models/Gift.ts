import mongoose, { Document, Schema } from 'mongoose';

export interface IGift extends Document {
  name: string;
  categoryId: mongoose.Types.ObjectId;
  categoryName?: string;
  coinPrice: number;
  fileType: 'svga' | 'image' | 'gif';
  icon?: string;
  image?: string;
  animationUrl?: string;
  soundUrl?: string;
  eventGift: boolean;
  limitedTime: boolean;
  order: number;
  status: 'active' | 'inactive';
  createdAt: Date;
  updatedAt: Date;
}

const giftSchema = new Schema<IGift>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'GiftCategory',
      required: true,
      index: true,
    },
    categoryName: {
      type: String,
      trim: true,
    },
    coinPrice: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    fileType: {
      type: String,
      enum: ['svga', 'image', 'gif'],
      default: 'image',
    },
    icon: {
      type: String,
      default: '',
    },
    image: {
      type: String,
      default: '',
    },
    animationUrl: {
      type: String,
      default: '',
    },
    soundUrl: {
      type: String,
      default: '',
    },
    eventGift: {
      type: Boolean,
      default: false,
    },
    limitedTime: {
      type: Boolean,
      default: false,
    },
    order: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const Gift = mongoose.model<IGift>('Gift', giftSchema);
export default Gift;

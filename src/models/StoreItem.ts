import mongoose, { Document, Schema } from 'mongoose';
import { EntryEffectMedia, entryEffectMediaFields } from '../utils/entryEffect';

export type StoreCategory = 'theme' | 'avatar_frame' | 'entry_effect' | 'special_badge' | 'chat_bubble';

export interface IStoreItem extends Document {
  name: string;
  category: StoreCategory;
  image: string;
  previewUrl?: string;
  entryMedia?: EntryEffectMedia | null;
  price: number;
  validityDays: number;
  badge?: string;
  status: 'active' | 'inactive';
  visibility: 'public' | 'private';
  allowedUsers: mongoose.Types.ObjectId[];
  order: number;
  description?: string;
  salesCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const storeItemSchema = new Schema<IStoreItem>(
  {
    name: {
      type: String,
      required: [true, 'Item name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    category: {
      type: String,
      enum: ['theme', 'avatar_frame', 'entry_effect', 'special_badge', 'chat_bubble'],
      required: [true, 'Category is required'],
      index: true,
    },
    image: {
      type: String,
      required: [true, 'Item image or icon is required'],
      trim: true,
    },
    previewUrl: {
      type: String,
      default: '',
      trim: true,
    },
    entryMedia: { type: new Schema(entryEffectMediaFields, { _id: false }), default: undefined },
    price: {
      type: Number,
      required: [true, 'Coin price is required'],
      min: [0, 'Price must be non-negative'],
      default: 0,
    },
    validityDays: {
      type: Number,
      default: 30, // 30 Days default, 0 = permanent
      min: 0,
    },
    badge: {
      type: String,
      default: '', // 'Hot 🔥', 'VIP ⭐', 'Popular', 'New'
      trim: true,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    visibility: {
      type: String,
      enum: ['public', 'private'],
      default: 'public',
      index: true,
    },
    allowedUsers: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    order: {
      type: Number,
      default: 0,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
    },
    salesCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

storeItemSchema.index({ category: 1, status: 1, order: 1 });
storeItemSchema.index({ visibility: 1, allowedUsers: 1 });
storeItemSchema.index({ name: 'text', description: 'text' });

export const StoreItem = mongoose.model<IStoreItem>('StoreItem', storeItemSchema);
export default StoreItem;


import mongoose, { Document, Schema } from 'mongoose';

export interface IGiftCategory extends Document {
  name: string;
  image?: string;
  slug?: string;
  description?: string;
  giftCount: number;
  order: number;
  status: 'active' | 'inactive';
  createdAt: Date;
  updatedAt: Date;
}

const giftCategorySchema = new Schema<IGiftCategory>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    image: {
      type: String,
      trim: true,
      default: '',
    },
    slug: {
      type: String,
      trim: true,
      lowercase: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    giftCount: {
      type: Number,
      default: 0,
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

// Pre-save hook to auto generate slug if not provided
giftCategorySchema.pre('save', function (next) {
  if (!this.slug && this.name) {
    this.slug = this.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  }
  next();
});

export const GiftCategory = mongoose.model<IGiftCategory>('GiftCategory', giftCategorySchema);
export default GiftCategory;


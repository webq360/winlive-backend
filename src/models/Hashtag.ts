import mongoose, { Document, Schema } from 'mongoose';

export interface IHashtag extends Document {
  name: string;
  icon: string;
  description?: string;
  isTrending: boolean;
  isOfficial: boolean;
  order: number;
  postsCount: number;
  status: 'active' | 'inactive';
  createdAt: Date;
  updatedAt: Date;
}

const HashtagSchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Hashtag name is required'],
      unique: true,
      trim: true,
      index: true,
    },
    icon: {
      type: String,
      default: '🔥',
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    isTrending: {
      type: Boolean,
      default: false,
      index: true,
    },
    isOfficial: {
      type: Boolean,
      default: true,
    },
    order: {
      type: Number,
      default: 0,
      index: true,
    },
    postsCount: {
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

HashtagSchema.index({ status: 1, order: 1, createdAt: -1 });

export const Hashtag = mongoose.model<IHashtag>('Hashtag', HashtagSchema);

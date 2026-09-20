import mongoose, { Document, Schema } from 'mongoose';

export interface ISong extends Document {
  title: string;
  singer: string;
  audioUrl: string;
  coverImage?: string;
  duration?: number;
  durationFormatted?: string;
  category: string;
  status: 'active' | 'inactive';
  playCount: number;
  order: number;
  isTrending: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const songSchema = new Schema<ISong>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    singer: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    audioUrl: {
      type: String,
      required: true,
      trim: true,
    },
    coverImage: {
      type: String,
      default: '',
      trim: true,
    },
    duration: {
      type: Number,
      default: 0,
    },
    durationFormatted: {
      type: String,
      default: '',
    },
    category: {
      type: String,
      default: 'General',
      trim: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    playCount: {
      type: Number,
      default: 0,
    },
    order: {
      type: Number,
      default: 1,
      index: true,
    },
    isTrending: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Add text search index on title and singer
songSchema.index({ title: 'text', singer: 'text', category: 'text' });

export const Song = mongoose.model<ISong>('Song', songSchema);
export default Song;


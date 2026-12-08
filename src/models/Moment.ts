import mongoose, { Document, Schema } from 'mongoose';

export interface IMomentComment {
  id: string;
  userId: string;
  username: string;
  avatar?: string;
  badge?: string;
  vip?: string;
  flag?: string;
  comment: string;
  createdAt: Date;
}

export interface IMoment extends Document {
  creatorId: string;
  username: string;
  avatar?: string;
  badge?: string;
  vip?: string;
  flag?: string;
  location?: string;
  hashtag?: string;
  caption: string;
  image?: string;
  images?: string[];
  music?: string;
  likesCount: number;
  likedBy: string[];
  commentsCount: number;
  comments: IMomentComment[];
  sharesCount: number;
  sharesBreakdown?: {
    whatsapp: number;
    facebook: number;
    telegram: number;
    copy: number;
  };
  savedBy: string[];
  bookmarksCount: number;
  giftsCount: number;
  giftCoinsTotal: number;
  status: 'active' | 'hidden' | 'flagged';
  privacy: 'public' | 'followers' | 'private';
  isFeatured: boolean;
  reportCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const MomentCommentSchema = new Schema(
  {
    userId: { type: String, required: true },
    username: { type: String, required: true },
    avatar: { type: String },
    badge: { type: String, default: 'Lv.1' },
    vip: { type: String },
    flag: { type: String, default: '👑' },
    comment: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const MomentSchema: Schema = new Schema(
  {
    creatorId: { type: String, required: true, index: true },
    username: { type: String, required: true },
    avatar: { type: String },
    badge: { type: String, default: 'Lv.1' },
    vip: { type: String },
    flag: { type: String, default: '👑' },
    location: { type: String },
    hashtag: { type: String, default: '#WinLive Event', index: true },
    caption: { type: String, required: true },
    image: { type: String },
    images: { type: [String], default: [] },
    music: { type: String, default: '🎵 Original Audio - WinLive' },
    likesCount: { type: Number, default: 0 },
    likedBy: { type: [String], default: [] },
    commentsCount: { type: Number, default: 0 },
    comments: { type: [MomentCommentSchema], default: [] },
    sharesCount: { type: Number, default: 0 },
    sharesBreakdown: {
      whatsapp: { type: Number, default: 0 },
      facebook: { type: Number, default: 0 },
      telegram: { type: Number, default: 0 },
      copy: { type: Number, default: 0 },
    },
    savedBy: { type: [String], default: [] },
    bookmarksCount: { type: Number, default: 0 },
    giftsCount: { type: Number, default: 0 },
    giftCoinsTotal: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['active', 'hidden', 'flagged'],
      default: 'active',
      index: true,
    },
    isFeatured: { type: Boolean, default: false },
    privacy: {
      type: String,
      enum: ['public', 'followers', 'private'],
      default: 'public',
      index: true,
    },
    reportCount: { type: Number, default: 0 },
  },
  {
    timestamps: true,
  }
);

MomentSchema.index({ createdAt: -1 });
MomentSchema.index({ hashtag: 1, createdAt: -1 });
MomentSchema.index({ status: 1, createdAt: -1 });

export const Moment = mongoose.model<IMoment>('Moment', MomentSchema);


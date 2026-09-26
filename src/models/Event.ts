import mongoose, { Document, Schema } from 'mongoose';

export interface IEvent extends Document {
  title: string;
  subtitle?: string;
  description?: string;
  image: string;
  category: 'festival' | 'pk' | 'tournament' | 'daily' | 'special' | 'general';
  startDate: Date;
  endDate: Date;
  prizePool?: string;
  rules?: string;
  status: 'active' | 'upcoming' | 'ended' | 'inactive';
  order: number;
  actionType: 'room' | 'recharge' | 'url' | 'none';
  actionValue?: string;
  participantsCount: number;
  isFeatured: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const eventSchema = new Schema<IEvent>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    subtitle: {
      type: String,
      default: '',
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    image: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: ['festival', 'pk', 'tournament', 'daily', 'special', 'general'],
      default: 'festival',
      index: true,
    },
    startDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    endDate: {
      type: Date,
      required: true,
    },
    prizePool: {
      type: String,
      default: '1,000,000 Coins',
      trim: true,
    },
    rules: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: ['active', 'upcoming', 'ended', 'inactive'],
      default: 'active',
      index: true,
    },
    order: {
      type: Number,
      default: 0,
      index: true,
    },
    actionType: {
      type: String,
      enum: ['room', 'recharge', 'url', 'none'],
      default: 'none',
    },
    actionValue: {
      type: String,
      default: '',
      trim: true,
    },
    participantsCount: {
      type: Number,
      default: 0,
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

eventSchema.index({ status: 1, order: 1, createdAt: -1 });

export const Event = mongoose.model<IEvent>('Event', eventSchema);
export default Event;


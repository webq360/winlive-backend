import mongoose, { Document, Schema } from 'mongoose';

export interface IReaction extends Document {
  name: string;
  emoji?: string;
  image?: string;
  iconUrl?: string;
  animationType: 'floating' | 'burst' | 'bounce' | 'explosion';
  duration: number;
  soundUrl?: string;
  status: 'active' | 'inactive';
  usageCount: number;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

const reactionSchema = new Schema<IReaction>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    emoji: {
      type: String,
      trim: true,
      default: '',
    },
    iconUrl: {
      type: String,
      trim: true,
      default: '',
    },
    image: {
      type: String,
      trim: true,
      default: '',
    },
    animationType: {
      type: String,
      enum: ['floating', 'burst', 'bounce', 'explosion'],
      default: 'floating',
    },
    duration: {
      type: Number,
      default: 3,
    },
    soundUrl: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    usageCount: {
      type: Number,
      default: 0,
    },
    order: {
      type: Number,
      default: 1,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const Reaction = mongoose.model<IReaction>('Reaction', reactionSchema);
export default Reaction;


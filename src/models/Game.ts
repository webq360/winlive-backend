import mongoose, { Document, Schema } from 'mongoose';

export interface IGame extends Document {
  name: string;
  link: string;
  image: string;
  minWinPercent: number;
  maxWinPercent: number;
  category: string;
  status: 'active' | 'inactive';
  broadcastEnabled: boolean;
  totalPlayed: number;
  totalWinCoins: number;
  totalBetCoins: number;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

const gameSchema = new Schema<IGame>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    link: {
      type: String,
      required: true,
      trim: true,
    },
    image: {
      type: String,
      default: '',
      trim: true,
    },
    minWinPercent: {
      type: Number,
      required: true,
      default: 10,
      min: 0,
      max: 100,
    },
    maxWinPercent: {
      type: Number,
      required: true,
      default: 80,
      min: 0,
      max: 100,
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
    broadcastEnabled: { type: Boolean, default: false },
    totalPlayed: {
      type: Number,
      default: 0,
    },
    totalWinCoins: {
      type: Number,
      default: 0,
    },
    totalBetCoins: {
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

gameSchema.index({ name: 'text', category: 'text' });

export const Game = mongoose.model<IGame>('Game', gameSchema);
export default Game;


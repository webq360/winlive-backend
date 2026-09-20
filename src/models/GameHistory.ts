import mongoose, { Document, Schema } from 'mongoose';

export interface IGameHistory extends Document {
  gameId: mongoose.Types.ObjectId | string;
  gameName: string;
  userId?: mongoose.Types.ObjectId | string;
  userNumericId?: string;
  userName?: string;
  userAvatar?: string;
  adminCoin: number;
  outcome: 'win' | 'lose' | 'loss';
  winnerCoinMinus: number;
  totalAddCoin: number;
  winPercent?: number;
  transactionId?: string;
  roundId?: string;
  info?: string;
  createdAt: Date;
  updatedAt: Date;
}

const gameHistorySchema = new Schema<IGameHistory>(
  {
    gameId: {
      type: Schema.Types.ObjectId,
      ref: 'Game',
      required: true,
      index: true,
    },
    gameName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    userNumericId: {
      type: String,
      default: '',
      index: true,
    },
    userName: {
      type: String,
      default: 'Player',
      trim: true,
    },
    userAvatar: {
      type: String,
      default: '',
    },
    adminCoin: {
      type: Number,
      default: 0,
    },
    outcome: {
      type: String,
      enum: ['win', 'lose', 'loss'],
      required: true,
      default: 'lose',
      index: true,
    },
    winnerCoinMinus: {
      type: Number,
      default: 0,
    },
    totalAddCoin: {
      type: Number,
      default: 0,
    },
    winPercent: {
      type: Number,
      default: 0,
    },
    transactionId: {
      type: String,
      default: '',
    },
    roundId: {
      type: String,
      default: '',
    },
    info: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

gameHistorySchema.index({ createdAt: -1 });

export const GameHistory = mongoose.model<IGameHistory>('GameHistory', gameHistorySchema);
export default GameHistory;

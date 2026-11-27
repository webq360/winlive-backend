import mongoose, { Document, Schema } from 'mongoose';

export interface ILevel extends Document {
  name: string;
  coin: number;
  image: string;
  accessibleFunction: string;
  order: number;
  status: 'active' | 'inactive';
  type: 'wealth' | 'charm';
  createdAt: Date;
  updatedAt: Date;
}

const levelSchema = new Schema<ILevel>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    coin: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      index: true,
    },
    image: {
      type: String,
      default: '',
      trim: true,
    },
    accessibleFunction: {
      type: String,
      default: '',
      trim: true,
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
    type: {
      type: String,
      enum: ['wealth', 'charm'],
      default: 'wealth',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Compound index for sorting
levelSchema.index({ type: 1, coin: 1, order: 1 });

export const Level = mongoose.model<ILevel>('Level', levelSchema);


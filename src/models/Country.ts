import mongoose, { Schema, Document } from 'mongoose';

export interface ICountry extends Document {
  name: string;
  flag: string;
  code: string;
  isoCode?: string;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

const CountrySchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Country name is required'],
      trim: true,
      unique: true,
    },
    flag: {
      type: String,
      required: [true, 'Flag emoji is required'],
      trim: true,
    },
    code: {
      type: String,
      required: [true, 'Dialing code is required'],
      trim: true,
    },
    isoCode: {
      type: String,
      trim: true,
      uppercase: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
CountrySchema.index({ isActive: 1, sortOrder: 1, name: 1 });
CountrySchema.index({ isDefault: 1 });

export const Country = mongoose.model<ICountry>('Country', CountrySchema);


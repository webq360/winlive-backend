import mongoose, { Schema, Document } from 'mongoose';

export interface ILanguage extends Document {
  name: string;
  nativeName: string;
  code: string;
  flag: string;
  isRtl: boolean;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  translations: Map<string, string> | Record<string, string>;
  createdAt: Date;
  updatedAt: Date;
}

const LanguageSchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Language name is required'],
      trim: true,
      unique: true,
    },
    nativeName: {
      type: String,
      trim: true,
      default: '',
    },
    code: {
      type: String,
      required: [true, 'Language code is required'],
      trim: true,
      lowercase: true,
      unique: true,
    },
    flag: {
      type: String,
      required: [true, 'Flag emoji is required'],
      trim: true,
    },
    isRtl: {
      type: Boolean,
      default: false,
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
    translations: {
      type: Map,
      of: String,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

LanguageSchema.index({ isActive: 1, sortOrder: 1, name: 1 });
LanguageSchema.index({ isDefault: 1 });

export const Language = mongoose.model<ILanguage>('Language', LanguageSchema);

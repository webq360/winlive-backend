import mongoose, { Schema, Document } from 'mongoose';

export interface IAboutUs extends Document {
  appName: string;
  tagline: string;
  version: string;
  description: string;
  mission: string;
  highlights: string[];
  supportEmail: string;
  contactPhone: string;
  websiteUrl: string;
  companyName: string;
  copyrightText: string;
  privacyPolicyUrl: string;
  termsUrl: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AboutUsSchema: Schema = new Schema(
  {
    appName: { type: String, trim: true, default: 'WinLive' },
    tagline: {
      type: String,
      trim: true,
      default: 'Interactive live voice party, video streaming & social gaming platform.',
    },
    version: { type: String, trim: true, default: '1.0.4' },
    description: {
      type: String,
      trim: true,
      default:
        'WinLive connects people worldwide through real-time voice chat rooms, live streaming, interactive mini-games, and vibrant social communities.',
    },
    mission: {
      type: String,
      trim: true,
      default:
        'Building a safe, rewarding, and entertaining space for creators, hosts, and friends everywhere.',
    },
    highlights: {
      type: [String],
      default: [
        '24/7 Live Voice Party Rooms',
        'Interactive Gifts & PK Battles',
        'Verified Hosts & Agency Ecosystem',
      ],
    },
    supportEmail: { type: String, trim: true, default: 'support@winlive.com' },
    contactPhone: { type: String, trim: true, default: '+880 1800-WINLIVE' },
    websiteUrl: { type: String, trim: true, default: 'https://winlive.app' },
    companyName: { type: String, trim: true, default: 'WinLive Entertainment' },
    copyrightText: { type: String, trim: true, default: '© 2026 WinLive. All rights reserved.' },
    privacyPolicyUrl: { type: String, trim: true, default: '' },
    termsUrl: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const AboutUs = mongoose.model<IAboutUs>('AboutUs', AboutUsSchema);

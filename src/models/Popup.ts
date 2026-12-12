import mongoose, { Document, Schema } from 'mongoose';
import { popupDestinationValues } from '../constants/popupDestinations';

export interface IPopup extends Document {
  title: string;
  image: string;
  buttonText: string;
  targetType: string;
  targetValue?: string;
  triggerEvent: 'app_launch' | 'login' | 'every_time' | 'once_daily';
  status: 'active' | 'inactive';
  startDate?: Date;
  endDate?: Date;
  order: number;
  clicksCount: number;
  viewsCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const popupSchema = new Schema<IPopup>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      default: 'Special Announcement',
    },
    image: {
      type: String,
      required: true,
      trim: true,
    },
    buttonText: {
      type: String,
      trim: true,
      default: 'Join Now',
    },
    targetType: {
      type: String,
      enum: popupDestinationValues('v1'),
      default: 'live_room',
      index: true,
    },
    targetValue: {
      type: String,
      default: '',
      trim: true,
    },
    triggerEvent: {
      type: String,
      enum: ['app_launch', 'login', 'every_time', 'once_daily'],
      default: 'app_launch',
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    startDate: {
      type: Date,
    },
    endDate: {
      type: Date,
    },
    order: {
      type: Number,
      default: 1,
      index: true,
    },
    clicksCount: {
      type: Number,
      default: 0,
    },
    viewsCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

popupSchema.index({ status: 1, order: 1, createdAt: -1, _id: 1 });
popupSchema.index({ status: 1, startDate: 1 });

export const Popup = mongoose.model<IPopup>('Popup', popupSchema);
export default Popup;


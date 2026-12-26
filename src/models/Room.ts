import mongoose, { Document, Schema } from 'mongoose';

export interface ISeat {
  seatNumber: number;
  label: string;
  isHost: boolean;
  userId?: mongoose.Types.ObjectId | string | null;
  name: string;
  avatar?: string | null;
  avatarFrame?: string | null;
  gender?: string | null;
  score?: string | null;
  isMicOn: boolean;
  isLocked: boolean;
  isEmpty: boolean;
  // Session-only gift earnings for the current broadcast. Reset when it ends.
  beansReceived?: number;
  joinedAt?: Date;
}

export interface ITopFan {
  userId: mongoose.Types.ObjectId | string;
  name: string;
  avatar?: string;
  totalGifts: number;
  score: number;
}

export interface IBroadcastBeanEarning {
  userId: string;
  beans: number;
}

export interface IRoomMessage {
  id: string;
  user: string;
  userId?: string | null;
  avatar?: string | null;
  avatarFrame?: string | null;
  specialBadgeUrl?: string | null;
  country?: string | null;
  gender?: string | null;
  isHost?: boolean;
  isAgencyOwner?: boolean;
  isCoinSeller?: boolean;
  isBDM?: boolean;
  isBD?: boolean;
  badge?: string | null;
  badgeType?: string | null;
  isVerified?: boolean;
  userType?: string | null;
  userRole?: string | null;
  time: string;
  text: string;
  imageUrl?: string;
  type?: string;
  messageType?: string;
  giftImage?: string | null;
  giftName?: string | null;
  giftCoins?: number | null;
  giftQuantity?: number | null;
  isWelcome?: boolean;
  createdAt: Date;
}

export interface IRoomMusic {
  id: string;
  title: string;
  artist?: string;
  url?: string;
  duration?: number;
  fileName?: string;
  size?: number;
  uploadedBy?: string;
  uploadedAt: Date;
}

export interface IRoom extends Document {
  roomId: string;
  title: string;
  description?: string;
  category: string;
  host: mongoose.Types.ObjectId;
  owner: mongoose.Types.ObjectId;
  hostInfo: {
    name: string;
    username: string;
    avatar?: string;
    avatarFrame?: string;
    gender?: string;
    displayId?: string;
    level?: number;
  };
  micCount: number;
  isLocked: boolean;
  lockPassword?: string | null;
  isLive?: boolean;
  liveAudience?: 'public' | 'followers';
  liveMinimumAge?: number;
  liveEffect?: string;
  liveVisualEffect?: string;
  liveEffectIntensity?: number;
  liveSticker?: string;
  liveStickerX?: number;
  liveStickerY?: number;
  liveStickerScale?: number;
  liveStickerRotation?: number;
  liveImageUrl?: string | null;
  liveImageX?: number;
  liveImageY?: number;
  liveImageScale?: number;
  startedAt?: Date;
  endedAt?: Date;
  hostAgoraUid?: number;
  settings: {
    giftEffects: boolean;
    voiceOn: boolean;
    gameEntry: boolean;
    floatOn: boolean;
    entryEffect: boolean;
    luckyGiftSound: boolean;
    freeMic: boolean;
    calculator: boolean;
    background?: string;
    cover?: string;
    type?: string;
    autoApproveMicRequests?: boolean;
    autoApproveLevel?: number;
  };
  seats: ISeat[];
  // Earned Beans keyed by user for the currently active broadcast. This is
  // deliberately independent of the seat a user happens to occupy.
  broadcastBeanEarnings: IBroadcastBeanEarning[];
  viewers: string[];
  viewerCount: number;
  flameScore: number;
  announcements: string;
  topFans: ITopFan[];
  messages: IRoomMessage[];
  // Marker used to reject delayed messages that were cleared by moderation.
  chatClearedAt?: Date;
  bgMusics: IRoomMusic[];
  seatInvitations: Array<{ userId: string; seatNumber: number; expiresAt: Date }>;
  speakRequests: Array<{
    userId: string;
    name: string;
    avatar?: string;
    seatNumber?: number;
    requestedAt: Date;
  }>;
  whitelistedUsers?: Array<{
    userId: string;
    name: string;
    avatar?: string;
    addedAt: Date;
  }>;
  blacklistedUsers?: Array<{
    userId: string;
    name: string;
    avatar?: string;
    reason?: string;
    addedAt: Date;
  }>;
  roomAdmins?: Array<{
    userId: string;
    displayId?: string;
    name: string;
    avatar?: string;
    avatarFrame?: string;
    gender?: string;
    addedAt: Date;
  }>;
  delegatedRoomAdminId?: string;
  redPackets?: Array<{
    id: string;
    senderId: string;
    senderName: string;
    senderAvatar?: string;
    totalCoins: number;
    remainingCoins: number;
    totalPackets: number;
    remainingPackets: number;
    blessing?: string;
    claimableAt?: Date;
    claimedUsers: Array<{
      userId: string;
      userName: string;
      avatar?: string;
      coins: number;
      claimedAt: Date;
    }>;
    expiresAt: Date;
    createdAt: Date;
  }>;
  status: 'active' | 'ended';
  background?: string;
  country?: string;
  tag?: string;
  image?: string;
  isFeatured?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const SeatSchema = new Schema<ISeat>(
  {
    seatNumber: { type: Number, required: true },
    label: { type: String, required: true },
    isHost: { type: Boolean, default: false },
    userId: { type: Schema.Types.Mixed, default: null },
    name: { type: String, default: 'Request' },
    avatar: { type: String, default: null },
    avatarFrame: { type: String, default: null },
    gender: { type: String, default: null },
    score: { type: String, default: null },
    isMicOn: { type: Boolean, default: true },
    isLocked: { type: Boolean, default: false },
    isEmpty: { type: Boolean, default: true },
    beansReceived: { type: Number, default: 0, min: 0 },
    joinedAt: { type: Date, default: null },
  },
  { _id: false }
);

const TopFanSchema = new Schema<ITopFan>(
  {
    userId: { type: Schema.Types.Mixed, required: true },
    name: { type: String, required: true },
    avatar: { type: String, default: null },
    totalGifts: { type: Number, default: 0 },
    score: { type: Number, default: 0 },
  },
  { _id: false }
);

const BroadcastBeanEarningSchema = new Schema<IBroadcastBeanEarning>(
  {
    userId: { type: String, required: true },
    beans: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const RoomMessageSchema = new Schema<IRoomMessage>(
  {
    id: { type: String, required: true },
    user: { type: String, required: true },
    userId: { type: String },
    avatar: { type: String },
    avatarFrame: { type: String, default: null },
    specialBadgeUrl: { type: String, default: undefined },
    country: { type: String, default: null },
    gender: { type: String, default: null },
    isHost: { type: Boolean, default: false },
    isAgencyOwner: { type: Boolean, default: false },
    isCoinSeller: { type: Boolean, default: false },
    isBDM: { type: Boolean, default: false },
    isBD: { type: Boolean, default: false },
    badge: { type: String, default: null },
    badgeType: { type: String, default: 'star' },
    isVerified: { type: Boolean, default: false },
    userType: { type: String, default: null },
    userRole: { type: String, default: null },
    time: { type: String, required: true },
    text: { type: String, required: true },
    imageUrl: { type: String },
    type: { type: String, default: 'public' },
    messageType: { type: String, default: 'public' },
    giftImage: { type: String, default: null },
    giftName: { type: String, default: null },
    giftCoins: { type: Number, default: 0 },
    giftQuantity: { type: Number, default: 1 },
    isWelcome: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const RoomMusicSchema = new Schema<IRoomMusic>(
  {
    id: { type: String, required: true },
    title: { type: String, required: true },
    artist: { type: String, default: 'Local Music' },
    url: { type: String, default: '' },
    duration: { type: Number, default: 0 },
    fileName: { type: String },
    size: { type: Number, default: 0 },
    uploadedBy: { type: String },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const RoomSchema = new Schema<IRoom>(
  {
    roomId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    title: {
      type: String,
      default: 'Live Voice Party 🎉',
      trim: true,
    },
    category: {
      type: String,
      default: 'Party',
    },
    host: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    owner: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    hostInfo: {
      name: { type: String, required: true },
      username: { type: String, required: true },
      avatar: { type: String },
      avatarFrame: { type: String, default: null },
      gender: { type: String, default: null },
      displayId: { type: String },
      level: { type: Number, default: 1 },
    },
    micCount: {
      type: Number,
      enum: [2, 7, 9, 12, 15, 16, 20, 25],
      default: 7,
    },
    isLocked: {
      type: Boolean,
      default: false,
    },
    lockPassword: {
      type: String,
      select: false,
      default: null,
    },
    settings: {
      giftEffects: { type: Boolean, default: true },
      voiceOn: { type: Boolean, default: true },
      gameEntry: { type: Boolean, default: true },
      floatOn: { type: Boolean, default: true },
      entryEffect: { type: Boolean, default: true },
      luckyGiftSound: { type: Boolean, default: true },
      freeMic: { type: Boolean, default: false },
      calculator: { type: Boolean, default: true },
      background: { type: String, default: null },
      cover: { type: String, default: null },
      type: { type: String, default: 'Chat' },
      autoApproveMicRequests: { type: Boolean, default: false },
      autoApproveLevel: { type: Number, default: 0 },
    },
    seats: {
      type: [SeatSchema],
      default: [],
    },
    broadcastBeanEarnings: {
      type: [BroadcastBeanEarningSchema],
      default: [],
    },
    viewers: {
      type: [String],
      default: [],
    },
    viewerCount: {
      type: Number,
      default: 1,
    },
    hostAgoraUid: {
      type: Number,
      default: null,
    },
    flameScore: {
      type: Number,
      default: 12500,
    },
    announcements: {
      type: String,
      default: 'Welcome everyone! Let\'s chat, make friends and enjoy together! 🎙️🔥',
    },
    topFans: {
      type: [TopFanSchema],
      default: [],
    },
    messages: {
      type: [RoomMessageSchema],
      default: [],
    },
    chatClearedAt: {
      type: Date,
      default: null,
    },
    bgMusics: {
      type: [RoomMusicSchema],
      default: [],
    },
    seatInvitations: {
      type: [{ userId: String, seatNumber: Number, expiresAt: Date }],
      select: false,
      default: [],
    },
    speakRequests: [
      {
        userId: { type: String, required: true },
        name: { type: String, required: true },
        avatar: { type: String },
        seatNumber: { type: Number },
        requestedAt: { type: Date, default: Date.now },
      },
    ],
    whitelistedUsers: [
      {
        userId: { type: String, required: true },
        displayId: { type: String },
        name: { type: String, required: true },
        avatar: { type: String },
        avatarFrame: { type: String },
        gender: { type: String },
        addedAt: { type: Date, default: Date.now },
      },
    ],
    blacklistedUsers: [
      {
        userId: { type: String, required: true },
        name: { type: String, required: true },
        avatar: { type: String },
        reason: { type: String, default: '' },
        addedAt: { type: Date, default: Date.now },
      },
    ],
    roomAdmins: [
      {
        userId: { type: String, required: true },
        name: { type: String, default: 'Admin' },
        avatar: { type: String, default: null },
        addedAt: { type: Date, default: Date.now },
      },
    ],
    delegatedRoomAdminId: String,
    status: {
      type: String,
      enum: ['active', 'ended'],
      default: 'active',
    },
    background: {
      type: String,
      default: 'assets/images/voice_chat_screen_bg.png',
    },
    country: {
      type: String,
      default: 'Bangladesh',
    },
    tag: {
      type: String,
      default: 'Party',
    },
    image: {
      type: String,
      default: '',
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
    description: {
      type: String,
      default: '',
    },
    isLive: {
      type: Boolean,
      default: false,
    },
    liveAudience: { type: String, enum: ['public', 'followers'] },
    liveMinimumAge: { type: Number, enum: [0, 13, 16, 18, 21, 25] },
    liveEffect: { type: String, enum: ['none', 'warm', 'cool', 'vivid', 'noir', 'golden', ...Array.from({ length: 30 }, (_, i) => `nature${i + 1}`)] },
    liveVisualEffect: { type: String, default: 'none', enum: ['none', 'sparkle', 'hearts', 'snow', 'bubbles', 'fire', 'party', 'flowers'] },
    liveEffectIntensity: { type: Number, default: 0.5, min: 0, max: 1 },
    liveSticker: { type: String, default: 'none', maxlength: 32 },
    liveStickerX: { type: Number, default: 0.5 },
    liveStickerY: { type: Number, default: 0.225 },
    liveStickerScale: { type: Number, default: 1 },
    liveStickerRotation: { type: Number, default: 0 },
    liveImageUrl: { type: String, default: null, maxlength: 2048 },
    liveImageX: { type: Number, default: 0.78, min: 0, max: 1 },
    liveImageY: { type: Number, default: 0.36, min: 0, max: 1 },
    liveImageScale: { type: Number, default: 1, min: 0.65, max: 1.6 },
    startedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    redPackets: {
      type: [
        {
          id: { type: String, required: true },
          senderId: { type: String, required: true },
          senderName: { type: String, required: true },
          senderAvatar: { type: String },
          totalCoins: { type: Number, required: true },
          remainingCoins: { type: Number, required: true },
          totalPackets: { type: Number, required: true },
          remainingPackets: { type: Number, required: true },
          blessing: String,
          claimableAt: Date,
          claimedUsers: [
            {
              userId: { type: String, required: true },
              userName: { type: String, required: true },
              avatar: { type: String },
              coins: { type: Number, required: true },
              claimedAt: { type: Date, default: Date.now },
            },
          ],
          expiresAt: { type: Date },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

export const Room = mongoose.model<IRoom>('Room', RoomSchema);


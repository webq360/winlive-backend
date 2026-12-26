import { randomUUID } from 'crypto';
import { commitRoomPayment, roomPaymentRequestId } from '../services/roomPaymentService';
import { postRoomMessage } from '../services/roomChatService';
import { RoomActionError } from '../utils/roomActionError';
import { Report } from '../models/Report';
import { authorizeRoomEntry, getRoomIdentity, hashRoomPin, isRoomPin, liveDiscoveryFilter, roomAccessQuery, matchesRoomIdentity, canManageRoom, isRoomOwner } from '../utils/roomAccess';
import { Request, Response } from 'express';
import { Room, IRoom, ISeat, IRoomMessage, ITopFan } from '../models/Room';
import { User } from '../models/User';
import { Admin } from '../models/Admin';
import { WalletTransaction } from '../models/WalletTransaction';
import { Gift } from '../models/Gift';
import { SalaryTier } from '../models/SalaryTier';
import { Agency } from '../models/Agency';
import { BD } from '../models/BD';
import { BDM } from '../models/BDM';
import { Setting } from '../models/Setting';
import { verifyAccessToken } from '../utils/jwt';
import { calculateLevelFromExp } from '../utils/levelHelper';
import mongoose from 'mongoose';
import { getRequestBaseUrl, isStorageConfigured, uploadToStorage } from '../config/storage';
import { getImageUrl } from '../middleware/uploadMiddleware';
import { recordHostWorkMinutes } from '../utils/hostWorkTracker';
import {
  getRoomHostGifters,
  getLiveRoomGifters,
  getRoomHostLifetimeBeans,
  getRoomHostLifetimeBeanTotals,
  preserveRoomGiftHistory,
} from '../utils/roomGiftStats';
import {
  ensureHostPolicyTiersSeeded,
  computeHostRegistrationDays,
  resolveHostSalaryTier,
  getHostLast7DaysGiftIncome,
} from '../utils/hostSalaryHelper';
import {
  getGlobalAgencySupportPolicy,
  resolveAgencySupportStatus,
} from '../utils/agencySupportHelper';

async function roomWithFlameScore(room: IRoom) {
  const data = room.toObject();
  delete data.lockPassword;
  const hostId = String(room.owner || room.host || '');
  const occupiedSeats = ((data.seats ?? []) as ISeat[]).filter(seat => !seat.isEmpty && seat.userId);
  const chatMessages = ((data.messages ?? []) as IRoomMessage[]).filter(message =>
    message.userId && (message.messageType === 'public' ||
      ['public', 'image', 'gift'].includes(message.type ?? ''))
  );
  const ids = Array.from(new Set(
    [hostId, ...occupiedSeats.map(seat => String(seat.userId)),
      ...chatMessages.map(message => String(message.userId))].filter(Boolean)
  ));
  const objectIds = ids.filter(id => mongoose.isValidObjectId(id));
  const displayIds = ids.filter(id => !mongoose.isValidObjectId(id) && /^\d+$/.test(id)).map(Number);
  const [flameScore, users] = await Promise.all([
    getRoomHostLifetimeBeans(room),
    User.find({ $or: [{ _id: { $in: objectIds } }, { userId: { $in: displayIds } }] })
      .select('userId country gender isVerifiedHost isHost isBD isBDM isAgencyOwner isCoinSeller equippedFrame equippedSpecialBadge').lean(),
  ]);
  const profiles = new Map(users.flatMap(user => [
    [String(user._id), user] as const, [String(user.userId), user] as const,
  ]));
  const hostProfile = profiles.get(hostId);
  if (data.hostInfo && hostProfile) data.hostInfo.avatarFrame = hostProfile.equippedFrame?.image ?? null;
  for (const seat of occupiedSeats) {
    const profile = profiles.get(String(seat.userId));
    if (profile) seat.avatarFrame = profile.equippedFrame?.image ?? null;
  }
  for (const message of chatMessages) {
    const profile = profiles.get(String(message.userId));
    if (!profile) continue;
    message.avatarFrame ??= profile.equippedFrame?.image ?? null;
    if (message.specialBadgeUrl === undefined) {
      message.specialBadgeUrl = profile.equippedSpecialBadge?.image ?? null;
    }
    message.country ??= profile.country ?? null;
    message.gender ??= profile.gender ?? null;
    message.isVerified = message.isVerified === true || profile.isVerifiedHost === true;
    message.isHost = message.isHost === true || String(message.userId) === hostId || profile.isHost === true;
    message.isAgencyOwner = message.isAgencyOwner === true || profile.isAgencyOwner === true;
    message.isCoinSeller = message.isCoinSeller === true || profile.isCoinSeller === true;
    message.isBDM = message.isBDM === true || profile.isBDM === true;
    message.isBD = message.isBD === true || profile.isBD === true;
  }
  return { ...data, flameScore };
}

// Helper to generate clean, dynamic seats array
const generateSeats = (count: number, _hostInfo?: any): ISeat[] => {
  const seats: ISeat[] = [];

  // Host Seat (0) - Starts empty so host can sit on any seat
  seats.push({
    seatNumber: 0,
    label: 'Host',
    isHost: true,
    userId: null,
    name: 'Host',
    avatar: null,
    score: '0',
    isMicOn: false,
    isLocked: false,
    isEmpty: true,
  });

  // Empty participant seats (1 to count - 1)
  for (let i = 1; i < count; i++) {
    seats.push({
      seatNumber: i,
      label: `${i}`,
      isHost: false,
      userId: null,
      name: `${i}`,
      avatar: null,
      score: '0',
      isMicOn: false,
      isLocked: false,
      isEmpty: true,
    });
  }

  return seats;
};

/**
 * Check if user can create a room
 * Validates: verification status, agency approval, and no existing active room
 */
export const checkRoomEligibility = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    if (!userId) {
      res.status(401).json({
        success: false,
        canCreate: false,
        reason: 'authentication_required',
        message: 'Please login to create a room',
      });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({
        success: false,
        canCreate: false,
        reason: 'user_not_found',
        message: 'User not found',
      });
      return;
    }

    // Check 1: User must be verified
    if (user.verificationStatus !== 'verified') {
      res.json({
        success: true,
        canCreate: false,
        reason: 'not_verified',
        message: 'You must verify your account first before creating a room',
        verificationStatus: user.verificationStatus,
      });
      return;
    }

    // Check 2: User must be in an approved agency
    if (user.agencyJoinStatus !== 'approved') {
      res.json({
        success: true,
        canCreate: false,
        reason: 'agency_not_approved',
        message: 'You must join an agency and get approved by the agency owner before creating a room',
        agencyJoinStatus: user.agencyJoinStatus,
      });
      return;
    }

    // Check 3: User must not have an existing active room
    if (user.hasActiveRoom && user.activeRoomId) {
      const existingRoom = await Room.findOne({
        roomId: user.activeRoomId,
        status: 'active',
      });

      if (existingRoom) {
        res.json({
          success: true,
          canCreate: false,
          reason: 'already_has_room',
          message: 'You already have an active room. You can only create one room at a time.',
          existingRoomId: user.activeRoomId,
        });
        return;
      } else {
        // Clean up stale data if room doesn't exist
        user.hasActiveRoom = false;
        user.activeRoomId = null;
        await user.save();
      }
    }

    // All checks passed
    res.json({
      success: true,
      canCreate: true,
      message: 'You can create a room',
    });
  } catch (error: any) {
    console.error('Error in checkRoomEligibility:', error);
    res.status(500).json({
      success: false,
      canCreate: false,
      reason: 'server_error',
      message: error.message,
    });
  }
};

/**
 * Create a new room (with validation)
 */
export const createRoom = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    if (!userId) {
      res.status(401).json({
        success: false,
        message: 'Please login to create a room',
      });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({
        success: false,
        message: 'User not found',
      });
      return;
    }

    // Validation 1: User must be verified
    if (user.verificationStatus !== 'verified') {
      res.status(403).json({
        success: false,
        message: 'You must verify your account first before creating a room',
        reason: 'not_verified',
      });
      return;
    }

    // Validation 2: User must be in an approved agency
    if (user.agencyJoinStatus !== 'approved') {
      res.status(403).json({
        success: false,
        message: 'You must join an agency and get approved by the agency owner before creating a room',
        reason: 'agency_not_approved',
      });
      return;
    }

    // Validation 3: User must not have an existing active room
    if (user.hasActiveRoom && user.activeRoomId) {
      const existingRoom = await Room.findOne({
        roomId: user.activeRoomId,
        status: 'active',
      });

      if (existingRoom) {
        res.status(403).json({
          success: false,
          message: 'You already have an active room. You can only create one room at a time.',
          reason: 'already_has_room',
          existingRoomId: user.activeRoomId,
        });
        return;
      } else {
        // Clean up stale data
        user.hasActiveRoom = false;
        user.activeRoomId = null;
      }
    }

    // Generate unique 6-digit room ID
    let roomId: string;
    let attempts = 0;
    const maxAttempts = 10;

    do {
      roomId = (100000 + Math.floor(Math.random() * 900000)).toString();
      const exists = await Room.findOne({ roomId });
      if (!exists) break;
      attempts++;
    } while (attempts < maxAttempts);

    if (attempts === maxAttempts) {
      res.status(500).json({
        success: false,
        message: 'Failed to generate unique room ID. Please try again.',
      });
      return;
    }

    const { title, category, micCount, background, settings, isLocked, lockPassword } = req.body;
    const rawPin = (lockPassword ?? settings?.roomPin ?? '').toString().trim();
    const shouldLock = Boolean(isLocked ?? settings?.isLocked ?? (rawPin.length > 0));
    if ((shouldLock || rawPin) && !isRoomPin(rawPin)) {
      res.status(400).json({ success: false, message: 'Enter a 4-digit room passcode' });
      return;
    }

    const hostInfo = {
      name: user.fullName || user.username,
      username: user.username,
      avatar: user.avatar || '',
      avatarFrame: user.equippedFrame?.image || '',
      gender: user.gender || '',
      displayId: user.userId?.toString() || roomId,
      level: user.level || 1,
    };

    const initialSeats = generateSeats(micCount || 7, { ...hostInfo, _id: userId });

    const newRoom = await Room.create({
      roomId,
      title: title || `${hostInfo.name}'s Party Room 🎉`,
      category: category || 'Party',
      host: userId,
      owner: userId,
      hostInfo,
      micCount: micCount || 7,
      isLocked: shouldLock,
      lockPassword: rawPin ? await hashRoomPin(rawPin) : null,
      seats: initialSeats,
      viewerCount: 1,
      flameScore: 0,
      announcements: 'Welcome everyone! Let\'s chat, make friends and enjoy together! 🎙️✨',
      topFans: [],
      bgMusics: [],
      messages: [],
      background: background || 'assets/images/voice_chat_screen_bg.png',
      image: settings?.cover || user.avatar || hostInfo.avatar,
      settings: settings || {},
      status: 'active',
    });

    // Update user's room status
    user.hasActiveRoom = true;
    user.activeRoomId = roomId;
    await user.save();
    req.app.get('socketService')?.emitHomeFeedChanged('room-list');

    res.status(201).json({
      success: true,
      message: 'Room created successfully',
      data: await roomWithFlameScore(newRoom),
    });
  } catch (error: any) {
    console.error('Error in createRoom:', error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

/**
 * Delete/End a room (Room Owner or Administrator)
 */
export const deleteRoom = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    // Extract user/admin from auth header if req.user is not yet populated
    if (!req.user && req.headers?.authorization) {
      try {
        const rawToken = req.headers.authorization;
        const token = rawToken.startsWith('Bearer ') ? rawToken.slice(7) : rawToken;
        if (token) {
          req.user = verifyAccessToken(token);
        }
      } catch (_) {}
    }

    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const room = await Room.findOne({
      $or: [
        { roomId },
        ...(mongoose.isValidObjectId(roomId) ? [{ _id: roomId }] : []),
      ],
    });

    if (!room) {
      res.status(404).json({
        success: false,
        message: 'Room not found',
      });
      return;
    }

    // Check if requester is Admin, Superadmin, Moderator, or Staff
    let isAdmin =
      req.user?.role === 'admin' ||
      req.user?.role === 'superadmin' ||
      req.user?.role === 'moderator' ||
      req.user?.role === 'staff';

    if (!isAdmin && userId) {
      try {
        const adminDoc = await Admin.findById(userId);
        if (adminDoc && adminDoc.status === 'active') {
          isAdmin = true;
        }
      } catch (_) {}
    }

    // Check if requester is the room owner or host
    const isOwner = room.owner && room.owner.toString() === userId?.toString();
    const isHost = room.host && room.host.toString() === userId?.toString();
    const isHostDisplayId = room.hostInfo?.displayId && String(room.hostInfo.displayId) === String(userId);

    // Only room owner or administrator can delete this room
    if (!isAdmin && !isOwner && !isHost && !isHostDisplayId) {
      res.status(403).json({
        success: false,
        message: 'Only the room owner or administrator can delete this room',
      });
      return;
    }

    // Clear owner's active room status
    if (room.owner) {
      try {
        const owner = await User.findById(room.owner);
        if (owner) {
          owner.hasActiveRoom = false;
          owner.activeRoomId = null;
          await owner.save();
        }
      } catch (err) {
        console.warn('Error clearing owner active room status:', err);
      }
    }

    // If deleted by admin, delete completely from database
    if (isAdmin) {
      await preserveRoomGiftHistory(room);
      await Room.deleteOne({ _id: room._id });
    } else {
      room.status = 'ended';
      // This counter belongs only to the current broadcast, not the next one.
      room.seats.forEach((seat: any) => { seat.beansReceived = 0; });
      room.broadcastBeanEarnings = [];
      await room.save();
    }

    req.app.get('socketService')?.emitHomeFeedChanged('room-list');
    // Real-time broadcast to all viewers and speakers currently in the room
    try {
      const socketSvc = (global as any).socketService;
      if (socketSvc) {
        socketSvc.broadcastToRoom(room.roomId, 'room-terminated-by-admin', {
          roomId: room.roomId,
          reason: isAdmin
            ? 'This room was terminated by administration.'
            : 'This room was closed by the host.',
          closedByAdmin: isAdmin,
          timestamp: new Date(),
        });
        socketSvc.broadcastToRoom(room.roomId, 'stream-ended', {
          roomId: room.roomId,
          timestamp: new Date(),
        });
      }
    } catch (socketErr) {
      console.warn('Error broadcasting room termination socket event:', socketErr);
    }

    res.json({
      success: true,
      message: 'Room deleted successfully',
    });
  } catch (error: any) {
    console.error('Error in deleteRoom:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to delete room',
    });
  }
};

/**
 * Clean up duplicate rooms - Keep only 1 room per user (owner)
 */
export const cleanupDuplicateRooms = async (_req: Request, res: Response): Promise<void> => {
  try {
    // Get all active rooms grouped by owner
    const rooms = await Room.find({ status: 'active' }).sort({ createdAt: -1 });

    const roomsByOwner: { [key: string]: any[] } = {};

    // Group rooms by owner
    rooms.forEach((room) => {
      const ownerId = room.owner?.toString() || 'no-owner';
      if (!roomsByOwner[ownerId]) {
        roomsByOwner[ownerId] = [];
      }
      roomsByOwner[ownerId].push(room);
    });

    let deletedCount = 0;
    const deletedRooms: any[] = [];

    // For each owner, keep only the latest room and delete duplicates
    for (const ownerId in roomsByOwner) {
      const ownerRooms = roomsByOwner[ownerId];
      
      if (ownerRooms.length > 1) {
        // Keep the first one (latest), delete the rest
        for (let i = 1; i < ownerRooms.length; i++) {
          const roomToDelete = ownerRooms[i];
          deletedRooms.push({
            roomId: roomToDelete.roomId,
            ownerId: ownerId,
            ownerName: roomToDelete.hostInfo?.name,
          });

          // Clear owner's room status if this was their active room
          if (ownerId !== 'no-owner') {
            const owner = await User.findById(ownerId);
            if (owner && owner.activeRoomId === roomToDelete.roomId) {
              owner.hasActiveRoom = false;
              owner.activeRoomId = null;
              await owner.save();
            }
          }

          await preserveRoomGiftHistory(roomToDelete);
          await Room.deleteOne({ _id: roomToDelete._id });
          deletedCount++;
        }
      }
    }

    res.json({
      success: true,
      message: `Cleanup complete. Deleted ${deletedCount} duplicate rooms.`,
      deletedRooms,
      deletedCount,
      remainingRooms: await Room.countDocuments({ status: 'active' }),
    });
  } catch (error: any) {
    console.error('Error in cleanupDuplicateRooms:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get or Auto-create room details
 */
export const getRoomDetails = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    res.json({
      success: true,
      data: await roomWithFlameScore(room),
    });
  } catch (error: any) {
    console.error('Error in getRoomDetails:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Room host-gifter leaderboard. It reads the permanent gift-send ledger, so
 * ending and restarting a broadcast never erases the room's rankings.
 */
export const getRoomHostGifterRanking = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const period = String(req.query.period || 'all').toLowerCase();
    if (!['all', 'today', 'week', 'month', 'live'].includes(period)) {
      res.status(400).json({ success: false, message: 'Invalid ranking period' });
      return;
    }
    const room = await Room.findOne({ roomId }).select('roomId host owner isLive startedAt').lean();
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    if (period === 'live') {
      if (!room.isLive || !room.startedAt) {
        res.status(404).json({ success: false, message: 'Live stream not found' });
        return;
      }
      res.set('Cache-Control', 'private, no-store');
      const ranking = await getLiveRoomGifters(roomId, room.startedAt);
      res.json({ success: true, data: { period, ranking } });
      return;
    }

    const start = new Date();
    if (period === 'today') start.setHours(0, 0, 0, 0);
    else if (period === 'week') {
      const daysSinceMonday = (start.getDay() + 6) % 7;
      start.setDate(start.getDate() - daysSinceMonday);
      start.setHours(0, 0, 0, 0);
    } else if (period === 'month') {
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
    }

    const ranking = await getRoomHostGifters(room, period === 'all' ? undefined : start);

    res.json({ success: true, data: { period, ranking } });
  } catch (error: any) {
    console.error('Error getting room host gifter ranking:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to load ranking' });
  }
};

/**
 * Join room as listener / viewer
 */
export const joinRoom = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    const room = await roomAccessQuery(roomId);
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }
    const suppliedGrant = req.get('X-Room-Access');
    const { denial, grant } = await authorizeRoomEntry(
      room, await getRoomIdentity(req), suppliedGrant, req.body?.passcode
    );
    if (denial) {
      const { status, ...body } = denial;
      res.status(status).json({ success: false, ...body });
      return;
    }

    const joined = await Room.findOneAndUpdate({ _id: room._id, status: 'active' }, [
      { $set: { viewers: { $setUnion: [{ $ifNull: ['$viewers', []] }, [String(userId)]] } } },
      { $set: { viewerCount: { $size: '$viewers' } } },
    ], { new: true });
    if (!joined) {
      res.status(404).json({ success: false, message: 'Room has ended' });
      return;
    }

    // [TASK#8] Emit host welcome message on first user join
    const socketService = (global as any).socketService;
    if (socketService && room.viewers.length === 1) {
      // First user in room - send host welcome
      const hostUser = await User.findById(room.owner);
      socketService.emitHostWelcomeMessage(roomId, {
        hostName: hostUser?.fullName || hostUser?.username || room.hostInfo?.name || 'Host',
        hostImage: hostUser?.avatar || room.image,
        message: room.announcements || 'Welcome to the live voice chat party! 🎙️✨',
      });
    }

    res.json({
      success: true,
      message: 'Joined room successfully',
      data: { ...await roomWithFlameScore(joined), roomAccess: grant || suppliedGrant },
    });
  } catch (error: any) {
    console.error('Error in joinRoom:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Leave room
 */
export const leaveRoom = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    let userName = req.user?.fullName || req.user?.username || req.body?.userName;
    let userAvatar = req.user?.avatar || req.body?.userAvatar;

    if (userId && (!userName || !userAvatar)) {
      try {
        const foundUser = await User.findById(userId);
        if (foundUser) {
          if (!userName) userName = foundUser.fullName || foundUser.username;
          if (!userAvatar) userAvatar = foundUser.avatar;
        }
      } catch (_) {}
    }
    userName = userName || 'Guest';

    // Record real on-mic minutes if this user was seated on a mic when leaving the room
    if (userId) {
      try {
        const activeRoom = await Room.findOne({ roomId }).select('seats');
        if (activeRoom && activeRoom.seats) {
          const userSeat = activeRoom.seats.find(
            (s) => !s.isEmpty && s.userId && s.userId.toString() === userId.toString() && s.joinedAt
          );
          if (userSeat?.joinedAt) {
            const mins = Math.round((Date.now() - new Date(userSeat.joinedAt).getTime()) / 60000);
            if (mins >= 1) {
              recordHostWorkMinutes(userId.toString(), 'mic', mins).catch(() => {});
            }
          }
        }
      } catch (_) {}
    }

    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.handleUserLeave(roomId, userId?.toString(), userName, userAvatar);
    } else {
      const room = await Room.findOne({ roomId });
      if (room) {
        if (userId) {
          room.viewers = room.viewers.filter((id) => id !== userId);
        }
        room.viewerCount = Math.max(0, room.viewers.length);
        await room.save();
      }
    }

    res.json({
      success: true,
      message: 'Left room successfully',
    });
  } catch (error: any) {
    console.error('Error in leaveRoom:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

function onlineRoomAdmins(req: Request, room: IRoom) {
  const socketService = req.app.get('socketService') ?? (global as any).socketService;
  const viewers = socketService?.getRoomActiveViewers?.(room.roomId) ?? [];
  const onlineIds = new Set<string>(viewers.map((viewer: { userId: string }) => String(viewer.userId)));
  return (room.roomAdmins ?? []).filter(admin =>
    (onlineIds.has(admin.userId) || (admin.displayId && onlineIds.has(admin.displayId))) &&
    !isRoomOwner(room, { id: admin.userId, displayId: admin.displayId })
  );
}

async function getOwnedVoiceRoom(req: Request) {
  const room = await roomAccessQuery(req.params.roomId);
  if (!room) throw new RoomActionError(404, 'Room not found');
  if (!isRoomOwner(room, await getRoomIdentity(req))) {
    throw new RoomActionError(403, 'Only the host can choose how to exit');
  }
  if (room.isLive) throw new RoomActionError(409, 'Use the live stream controls to end a video broadcast');
  return room;
}

export const getHostExitAdmins = async (req: Request, res: Response): Promise<void> => {
  try {
    const room = await getOwnedVoiceRoom(req);
    if (room.status !== 'active') throw new RoomActionError(404, 'Room has ended');
    res.json({ success: true, data: onlineRoomAdmins(req, room).map(({ userId, name }) => ({ userId, name })) });
  } catch (error) {
    if (error instanceof RoomActionError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error('Error loading room admins for host exit:', error);
    res.status(500).json({ success: false, message: 'Could not load online room admins' });
  }
};

export const exitAsHost = async (req: Request, res: Response): Promise<void> => {
  try {
    const room = await getOwnedVoiceRoom(req);
    const socketService = req.app.get('socketService') ?? (global as any).socketService;
    const { action, adminId } = req.body ?? {};
    const activeRoom = { _id: room._id, status: 'active', isLive: { $ne: true } };

    if (action === 'end') {
      const ended = await Room.findOneAndUpdate(activeRoom, {
        $set: {
          status: 'ended', isLive: false, endedAt: new Date(),
          viewers: [], viewerCount: 0, broadcastBeanEarnings: [],
          speakRequests: [], seatInvitations: [],
          'seats.$[].userId': null, 'seats.$[].avatar': null,
          'seats.$[].avatarFrame': null, 'seats.$[].gender': null,
          'seats.$[].name': 'Empty', 'seats.$[].score': '0',
          'seats.$[].isEmpty': true, 'seats.$[].isMicOn': false,
          'seats.$[].joinedAt': null, 'seats.$[].beansReceived': 0,
        },
        $unset: { delegatedRoomAdminId: 1 },
        $inc: { __v: 1 },
      });
      if (!ended && !await Room.exists({ _id: room._id, status: 'ended' })) {
        throw new RoomActionError(409, 'The room has changed. Try again.');
      }
      if (ended) {
        socketService?.endVoiceRoom(room.roomId);
        await User.updateOne(
          { _id: room.owner, activeRoomId: room.roomId },
          { $set: { hasActiveRoom: false, activeRoomId: null } },
        ).catch(error => console.error('Error clearing the ended room from its owner:', error));
      }
      res.json({ success: true });
      return;
    }

    if (action !== 'handover' || typeof adminId !== 'string') {
      throw new RoomActionError(400, 'Choose how to exit and select a room admin for handover');
    }
    const admin = onlineRoomAdmins(req, room).find(candidate => candidate.userId === adminId);
    if (!admin) throw new RoomActionError(409, 'That admin is no longer in the room. Select an online admin.');
    const eligible = { ...activeRoom, 'roomAdmins.userId': adminId };
    const changed = await Room.findOneAndUpdate(
      { ...eligible, delegatedRoomAdminId: { $ne: adminId } },
      { $set: { delegatedRoomAdminId: adminId } },
    );
    if (!changed && !await Room.exists(eligible)) {
      throw new RoomActionError(409, 'The room or its admins have changed');
    }
    if (changed) {
      socketService?.emitSystemMessage(room.roomId, 'room_admin_handover', {
        adminId,
        text: `${admin.name} is looking after the room while the host is away.`,
      });
    }
    res.json({ success: true });
  } catch (error) {
    if (error instanceof RoomActionError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error('Error processing the host exit:', error);
    res.status(500).json({ success: false, message: 'Could not complete the host exit' });
  }
};

/**
 * Toggle Seat (Sit Down, Leave Seat, Lock Seat, Mute Seat)
 */
export const toggleSeat = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { seatNumber, isMicOn } = req.body;
    let userName = req.body.userName;
    let userAvatar = req.body.userAvatar;
    const action = req.body.action === 'join' ? 'sit' : req.body.action;
    if (!['sit', 'leave', 'lock', 'mute_mic', 'unmute_mic'].includes(action)) {
      res.status(400).json({ success: false, message: 'Unsupported seat action' });
      return;
    }
    const identity = await getRoomIdentity(req);
    const requestUserId = identity.id;
    const room = await Room.findOne({ roomId }).select('+seatInvitations');
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Ensure seats exist
    if (!room.seats || room.seats.length === 0) {
      room.seats = Array.from({ length: 4 }, (_, i) => ({
        seatNumber: i,
        label: i === 0 ? 'Host' : `Seat ${i}`,
        isHost: i === 0,
        userId: i === 0 ? (room.owner?.toString() || null) : null,
        name: i === 0 ? (room.hostInfo?.name || 'Host') : `Seat ${i}`,
        avatar: i === 0 ? room.hostInfo?.avatar : null,
        isEmpty: i !== 0,
        isMicOn: i === 0,
        isLocked: false,
        score: '0',
      }));
    }

    // [TASK#8] ADD OWNERSHIP VALIDATION
    // [TASK#19] Lock/Unlock action needs owner or admin. Sit/Leave/Mute actions need different permissions
    const isOwner = isRoomOwner(room, identity);
    const isHostOrAdmin = canManageRoom(room, identity);
    const rawTargetId = req.body.userId;
    const userId = isHostOrAdmin && rawTargetId && !matchesRoomIdentity(identity, rawTargetId)
      ? String(rawTargetId) : requestUserId;
    const isForSelf = userId === requestUserId;

    // Only owner or admin can lock/unlock seats or modify other users' seats
    // But users can sit on unlocked seats or control their own seat (mute/leave)
    if ((action === 'lock' || action === 'leave') && !isHostOrAdmin) {
      // Check if user is leaving their own seat
      const seatIdx = room.seats.findIndex((s) => s.seatNumber === Number(seatNumber));
      if (seatIdx !== -1) {
        const isSeatOwnedByUser = matchesRoomIdentity(identity, room.seats[seatIdx].userId);
        if (action === 'leave' && !isSeatOwnedByUser) {
          res.status(403).json({ 
            success: false, 
            message: 'You can only leave your own seat',
            code: 'UNAUTHORIZED' 
          });
          return;
        }
      }
      
      if (action === 'lock') {
        res.status(403).json({ 
          success: false, 
          message: 'Only room owner or admin can lock seats',
          code: 'UNAUTHORIZED' 
        });
        return;
      }
    }

    const seatIdx = room.seats.findIndex((s) => s.seatNumber === Number(seatNumber));
    if (seatIdx === -1) {
      res.status(400).json({ success: false, message: 'Invalid seat number' });
      return;
    }
    const hostIdentitySet = new Set(
      [room.owner?.toString(), room.host?.toString(), room.hostInfo?.displayId?.toString()]
        .filter(Boolean)
    );
    const isSeatOccupiedByHost = Boolean(
      room.seats[seatIdx].userId && hostIdentitySet.has(room.seats[seatIdx].userId!.toString())
    );

    if (action === 'sit') {
      // Seat 0 / Host Seat is reserved exclusively for Room Owner/Host and Room Admins
      if ((seatIdx === 0 || room.seats[seatIdx].isHost) && !isHostOrAdmin) {
        res.status(403).json({
          success: false,
          message: '👑 Host seat is reserved for Host and Room Admins',
          code: 'HOST_SEAT_RESERVED',
        });
        return;
      }
      // A room admin must never displace the host. The owner can always take
      // back the Host Seat, even when it is occupied by an admin or locked.
      if (isSeatOccupiedByHost && !isOwner) {
        res.status(403).json({ success: false, message: 'Room admins cannot move the host', code: 'HOST_PROTECTED' });
        return;
      }

      const targetSeat = room.seats[seatIdx];
      const occupyingTarget = isForSelf
        ? matchesRoomIdentity(identity, targetSeat.userId)
        : String(targetSeat.userId) === userId;
      if (!targetSeat.isEmpty && !occupyingTarget && !(isOwner && targetSeat.isHost)) {
        res.status(409).json({ success: false, message: 'This seat is occupied' });
        return;
      }

      const now = new Date();
      const invitation = req.body.acceptInvitation === true && isForSelf && room.seatInvitations.find(
        invite => invite.userId === requestUserId && invite.seatNumber === Number(seatNumber) && invite.expiresAt > now
      );
      if (req.body.acceptInvitation === true && !invitation) {
        res.status(409).json({ success: false, message: 'This seat invitation has expired' });
        return;
      }
      const alreadySeated = room.seats.some(seat => !seat.isEmpty && matchesRoomIdentity(identity, seat.userId));
      const canEnterOpenSeat = !targetSeat.isLocked && (alreadySeated || room.category === 'Live' || room.settings?.freeMic === true);
      if (!isHostOrAdmin && !occupyingTarget && !invitation && !canEnterOpenSeat) {
        res.status(403).json({ success: false, message: 'Room approval is required', code: 'APPROVAL_REQUIRED' });
        return;
      }
      if (invitation) {
        room.seatInvitations = room.seatInvitations.filter(invite =>
          invite.userId !== requestUserId && invite.expiresAt > now);
      }

      const profile = mongoose.Types.ObjectId.isValid(userId)
        ? await User.findById(userId).select('userId fullName username avatar equippedFrame gender').lean()
        : /^\d+$/.test(userId)
          ? await User.findOne({ userId: Number(userId) }).select('userId fullName username avatar equippedFrame gender').lean()
          : null;
      if (!profile) {
        res.status(404).json({ success: false, message: 'Seat user not found' });
        return;
      }
      const targetIdentity = { id: String(profile._id), displayId: profile.userId?.toString() };
      if (room.blacklistedUsers?.some(user => matchesRoomIdentity(targetIdentity, user.userId))) {
        res.status(403).json({ success: false, message: 'This user is banned from the room' });
        return;
      }
      userName = profile.fullName || profile.username;
      userAvatar = profile.avatar;
      for (const seat of room.seats) {
        if (seat.seatNumber === Number(seatNumber) || !matchesRoomIdentity(targetIdentity, seat.userId)) continue;
        seat.isEmpty = true;
        seat.userId = null;
        seat.name = seat.isHost ? 'Host' : String(seat.seatNumber);
        seat.avatar = null;
        seat.avatarFrame = null;
        seat.gender = null;
        seat.score = '0';
        seat.isMicOn = false;
        seat.joinedAt = undefined;
      }
      room.seats[seatIdx].isEmpty = false;
      room.seats[seatIdx].userId = targetIdentity.id;
      room.seats[seatIdx].name = userName || 'You';
      room.seats[seatIdx].avatar = userAvatar || null;
      room.seats[seatIdx].avatarFrame = profile.equippedFrame?.image || null;
      room.seats[seatIdx].gender = profile.gender || null;
      room.seats[seatIdx].isMicOn = isMicOn !== false;
      room.seats[seatIdx].score = room.seats[seatIdx].score || '0';
      room.seats[seatIdx].joinedAt = new Date();
    } else if (action === 'leave') {
      if (isSeatOccupiedByHost && !isOwner) {
        res.status(403).json({ success: false, message: 'Room admins cannot remove the host from a seat', code: 'HOST_PROTECTED' });
        return;
      }
      const removedUserId = room.seats[seatIdx].userId?.toString();
      const seatJoinedAt = room.seats[seatIdx].joinedAt;
      room.seats[seatIdx].isEmpty = true;
      room.seats[seatIdx].userId = null;
      room.seats[seatIdx].name = room.seats[seatIdx].isHost ? 'Host' : `Seat ${room.seats[seatIdx].seatNumber}`;
      room.seats[seatIdx].avatar = null;
      room.seats[seatIdx].avatarFrame = null;
      room.seats[seatIdx].gender = null;
      room.seats[seatIdx].score = '0';
      room.seats[seatIdx].isMicOn = false;
      room.seats[seatIdx].joinedAt = undefined;

      // Record real on-mic work minutes for host/speaker
      if (removedUserId && seatJoinedAt) {
        const minsOnMic = Math.round((Date.now() - new Date(seatJoinedAt).getTime()) / 60000);
        if (minsOnMic >= 1) {
          recordHostWorkMinutes(removedUserId, 'mic', minsOnMic).catch(() => {});
        }
      }

      // Track kicked user for socket broadcast
      (req as any)._removedUserId = removedUserId;
    } else if (action === 'lock') {
      room.seats[seatIdx].isLocked = !room.seats[seatIdx].isLocked;
    } else if (action === 'mute_mic' || action === 'unmute_mic') {
      const isMySeat = matchesRoomIdentity(identity, room.seats[seatIdx].userId);
      if (!isMySeat && !isHostOrAdmin) {
        res.status(403).json({ 
          success: false, 
          message: 'Only room host or admin can mute other speakers',
          code: 'UNAUTHORIZED' 
        });
        return;
      }
      if (isSeatOccupiedByHost && !isOwner) {
        res.status(403).json({ success: false, message: 'Room admins cannot mute the host', code: 'HOST_PROTECTED' });
        return;
      }
      if (typeof isMicOn === 'boolean') {
        room.seats[seatIdx].isMicOn = isMicOn;
      } else if (action === 'unmute_mic') {
        room.seats[seatIdx].isMicOn = true;
      } else {
        room.seats[seatIdx].isMicOn = !room.seats[seatIdx].isMicOn;
      }
    }

    room.increment();
    await room.save();

    // Broadcast seats-updated to all room participants
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'seats-updated', {
        roomId,
        seats: room.seats,
      });

      const removedUserId = (req as any)._removedUserId;
      if (action === 'sit') {
        socketService.emitSystemMessage(roomId, 'seat_event', {
          id: `seat_sit_${seatNumber}_${Date.now()}`,
          userId: userId || requestUserId,
          userName: userName || 'User',
          avatar: userAvatar,
          text: `took Seat #${seatNumber} 🎙️`,
          type: 'seat_event',
          seatNumber: Number(seatNumber),
        });
      } else if (action === 'leave' && removedUserId) {
        socketService.broadcastToRoom(roomId, 'seat-kicked', {
          roomId,
          seatNumber: Number(seatNumber),
          userId: removedUserId,
        });
        socketService.emitSystemMessage(roomId, 'seat_event', {
          id: `seat_kick_${seatNumber}_${Date.now()}`,
          userId: removedUserId,
          userName: 'User',
          text: `was removed from Seat #${seatNumber} by Host 👢`,
          type: 'seat_event',
          seatNumber: Number(seatNumber),
        });
      } else if (action === 'leave') {
        socketService.emitSystemMessage(roomId, 'seat_event', {
          id: `seat_leave_${seatNumber}_${Date.now()}`,
          userId: userId || requestUserId,
          userName: userName || 'User',
          avatar: userAvatar,
          text: `left Seat #${seatNumber} 🪑`,
          type: 'seat_event',
          seatNumber: Number(seatNumber),
        });
      }

      if (action === 'mute_mic' || action === 'unmute_mic') {
        const isMutedNow = !room.seats[seatIdx].isMicOn;
        socketService.broadcastToRoom(roomId, 'seat-mute-toggled', {
          roomId,
          seatNumber: Number(seatNumber),
          userId: room.seats[seatIdx].userId?.toString() || userId,
          isMicOn: room.seats[seatIdx].isMicOn,
        });
        socketService.emitSystemMessage(roomId, 'seat_event', {
          id: `seat_mute_${seatNumber}_${Date.now()}`,
          userId: room.seats[seatIdx].userId?.toString() || userId,
          userName: room.seats[seatIdx].name || 'User',
          text: isMutedNow ? `was muted on Seat #${seatNumber} 🔇` : `was unmuted on Seat #${seatNumber} 🎙️`,
          type: 'seat_event',
          seatNumber: Number(seatNumber),
        });
      }
    }

    // [TASK#10] Emit mute state change for floating widget sync
    if (socketService && action === 'mute_mic') {
      socketService.emitMuteStateChange(roomId, userId || 'unknown', !room.seats[seatIdx].isMicOn);
    }

    res.json({
      success: true,
      message: 'Seat updated successfully',
      data: room.seats,
    });
  } catch (error: any) {
    if (error instanceof mongoose.Error.VersionError) {
      res.status(409).json({ success: false, message: 'Seats changed. Try again.' });
      return;
    }
    console.error('Error in toggleSeat:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Update Room Settings (micCount, isLocked, tools)
 */
export const updateRoomSettings = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { micCount, isLocked, settings, title, announcements, image, autoApproveMicRequests } = req.body;
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const room = await roomAccessQuery(roomId);
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Allow Room Owner OR Room Admin to update room settings
    const isOwner = verifyRoomOwnership(room, userId);
    const isRoomAdmin = room.roomAdmins?.some(
      (a) =>
        a.userId === userId ||
        a.userId === String(userId) ||
        a.displayId === userId ||
        a.displayId === String(userId)
    );
    if (!isOwner && !isRoomAdmin) {
      res.status(403).json({
        success: false,
        message: 'Only room owner or admin can update settings',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    if (micCount && [2, 7, 9, 12, 15, 16, 20, 25].includes(Number(micCount))) {
      const newCount = Number(micCount);
      const oldSeats = Array.isArray(room.seats) ? [...room.seats] : [];
      const newSeats = generateSeats(newCount, room.hostInfo);
      // Preserve seated users and lock states for matching seat numbers
      for (let i = 0; i < newSeats.length; i++) {
        const existing = oldSeats.find((s) => s.seatNumber === newSeats[i].seatNumber);
        if (existing) {
          newSeats[i].isLocked = existing.isLocked;
          if (!existing.isEmpty && existing.userId) {
            newSeats[i].userId = existing.userId;
            newSeats[i].name = existing.name;
            newSeats[i].avatar = existing.avatar;
            newSeats[i].avatarFrame = existing.avatarFrame;
            newSeats[i].gender = existing.gender;
            newSeats[i].isEmpty = false;
            newSeats[i].isMicOn = existing.isMicOn;
            newSeats[i].score = existing.score;
          }
        }
      }
      room.micCount = newCount;
      room.seats = newSeats;
    }

    if (typeof isLocked === 'boolean') {
      const pin = req.body.lockPassword;
      if (isLocked && ((!room.lockPassword && pin == null) || (pin != null && !isRoomPin(pin)))) {
        res.status(400).json({ success: false, message: 'Enter a 4-digit room passcode' });
        return;
      }
      if (isLocked && isRoomPin(pin)) room.lockPassword = await hashRoomPin(pin);
      if (!isLocked) room.lockPassword = null;
      room.isLocked = isLocked;
    }

    if (title) {
      room.title = title;
      if (room.hostInfo) {
        room.hostInfo.name = title;
      }
    }

    if (announcements) {
      room.announcements = announcements;
    }

    if (image) {
      room.image = image;
      if (!room.settings) (room as any).settings = {};
      (room.settings as any).cover = image;
      console.log(`✅ Room image updated: ${image}`);
    }

    if (typeof autoApproveMicRequests === 'boolean') {
      if (!room.settings) (room as any).settings = {};
      (room.settings as any).autoApproveMicRequests = autoApproveMicRequests;
    }

    if (settings) {
      room.settings = {
        ...room.settings,
        ...settings,
      };

      if (typeof settings.autoApproveMicRequests === 'boolean') {
        (room.settings as any).autoApproveMicRequests = settings.autoApproveMicRequests;
      }

      if (typeof settings.freeMic === 'boolean') {
        (room.settings as any).freeMic = settings.freeMic;
        // freeMic == true -> all guest seats unlocked (isLocked = false)
        // freeMic == false -> only empty guest seats locked; occupied seats stay unlocked
        if (room.seats && room.seats.length > 0) {
          room.seats.forEach((seat, idx) => {
            if (idx > 0 && !seat.isHost) {
              if (settings.freeMic) {
                seat.isLocked = false;
              } else {
                const isOccupied = !seat.isEmpty && Boolean(seat.userId);
                seat.isLocked = !isOccupied;
              }
            }
          });
        }
      }

      if (settings.seats && Array.isArray(settings.seats)) {
        settings.seats.forEach((s: any) => {
          const seatObj = room.seats.find((st) => st.seatNumber === s.seatNumber);
          if (seatObj && typeof s.isLocked === 'boolean') {
            seatObj.isLocked = s.isLocked;
          }
        });
      }

      if (settings.background) {
        room.background = settings.background;
      }
      if (settings.cover) {
        room.image = settings.cover;
        (room.settings as any).cover = settings.cover;
        console.log(`✅ Room cover updated via settings: ${settings.cover}`);
      }
    }

    if (req.body.seats && Array.isArray(req.body.seats)) {
      req.body.seats.forEach((s: any) => {
        const seatObj = room.seats.find((st) => st.seatNumber === s.seatNumber);
        if (seatObj && typeof s.isLocked === 'boolean') {
          seatObj.isLocked = s.isLocked;
        }
      });
    }

    if (req.body.background) {
      room.background = req.body.background;
    }

    room.markModified('settings');
    room.markModified('seats');
    room.increment();
    await room.save();

    req.app.get('socketService')?.emitHomeFeedChanged('rooms');
    // Broadcast updated settings and seats to all room participants in real-time
    const socketService = (global as any).socketService;
    if (socketService) {
      if (isLocked === true) {
        await socketService.refreshRoomAdmission(roomId).catch((error: unknown) =>
          console.error('Error refreshing room access:', error));
      }
      socketService.broadcastToRoom(roomId, 'room-settings-updated', {
        roomId,
        settings: room.settings,
        micCount: room.micCount,
        isLocked: room.isLocked,
        title: room.title,
        announcements: room.announcements,
        background: room.background,
        image: room.image,
        cover: (room.settings as any)?.cover || room.image,
      });

      socketService.broadcastToRoom(roomId, 'seats-updated', {
        roomId,
        seats: room.seats,
      });
    }

    res.json({
      success: true,
      message: 'Room settings updated',
      data: await roomWithFlameScore(room),
    });
  } catch (error: any) {
    console.error('Error in updateRoomSettings:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * [TASK#8] Helper: Verify room ownership for authorization checks
 * Uses MongoDB ObjectId.equals() for safe comparison
 */
export const verifyRoomOwnership = (room: IRoom, userId: any): boolean => {
  if (!userId) return false;
  
  const userIdStr = (userId._id || userId).toString?.() || String(userId);
  const ownerIdStr = room.owner ? ((room.owner as any)._id || room.owner).toString?.() : null;
  const hostIdStr = room.host ? ((room.host as any)._id || room.host).toString?.() : null;
  
  if (ownerIdStr && ownerIdStr === userIdStr) return true;
  if (hostIdStr && hostIdStr === userIdStr) return true;
  if (room.hostInfo?.displayId && room.hostInfo.displayId === userIdStr) return true;
  if (room.hostInfo?.username && room.hostInfo.username === userIdStr) return true;
  if (room.hostAgoraUid && room.hostAgoraUid.toString() === userIdStr) return true;
  
  return false;
};

/**
 * Upload room cover image via multipart
 * POST /api/rooms/:roomId/upload-cover-image
 */
export const uploadRoomCoverImage = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file provided' });
      return;
    }

    // Find room
    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Only room owner can upload image
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    if (room.owner?.toString() !== userId?.toString()) {
      res.status(403).json({ success: false, message: 'Only room owner can upload image' });
      return;
    }

    let finalImageUrl = '';

    if (isStorageConfigured()) {
      try {
        const cloudResult = await uploadToStorage(req.file, 'rooms', [], getRequestBaseUrl(req));
        finalImageUrl = cloudResult.secureUrl || cloudResult.optimizedUrl;

        room.image = finalImageUrl;
        await room.save();
        req.app.get('socketService')?.emitHomeFeedChanged('rooms');

        console.log(`☁️ Room ${roomId} cover image uploaded via ${cloudResult.provider}: ${finalImageUrl}`);

        res.json({
          success: true,
          message: `Room cover image uploaded and optimized via ${cloudResult.provider}`,
          data: {
            roomId: room.roomId,
            url: finalImageUrl,
            imageUrl: finalImageUrl,
            thumbnailUrl: cloudResult.thumbnailUrl,
            publicId: cloudResult.publicId,
            imageFilename: req.file.originalname || `room_${Date.now()}`,
            size: cloudResult.bytes,
            provider: cloudResult.provider,
          },
        });
        return;
      } catch (cloudErr: any) {
        console.error('❌ Cloudinary room upload failed:', cloudErr.message);
        res.status(500).json({ success: false, message: `Cloudinary upload failed: ${cloudErr.message}` });
        return;
      }
    }

    // Generate image URL based on filename (local fallback)
    const imageUrl = getImageUrl(req.file.filename);

    // Update room with new image
    room.image = imageUrl;
    await room.save();
    req.app.get('socketService')?.emitHomeFeedChanged('rooms');

    console.log(`✅ Room ${roomId} cover image uploaded locally: ${imageUrl}`);

    res.json({
      success: true,
      message: 'Room cover image uploaded successfully',
      data: {
        roomId: room.roomId,
        url: imageUrl,
        imageUrl,
        imageFilename: req.file.filename,
        size: req.file.size,
        provider: 'local',
      },
    });
  } catch (error: any) {
    console.error('Error uploading room cover image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Send Chat Message
 */
export const sendRoomMessage = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await postRoomMessage(req.params.roomId, await getRoomIdentity(req), req.body);
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof RoomActionError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error('Error in sendRoomMessage:', error);
    res.status(500).json({ success: false, message: 'Could not send the message' });
  }
};

async function saveRoomGiftActivity(
  room: IRoom,
  giftMessage: IRoomMessage,
  fan: ITopFan,
  beanCredits: Map<string, number>,
  session: mongoose.ClientSession,
) {
  for (const [userId, beans] of beanCredits) {
    const earning = room.broadcastBeanEarnings.find((entry) => entry.userId === userId);
    if (earning) {
      earning.beans = (earning.beans ?? 0) + beans;
    } else {
      room.broadcastBeanEarnings.push({ userId, beans });
    }
  }

  // The stored activity score is used to order PK Square rooms.
  room.$inc('flameScore', fan.totalGifts);
  const existingFan = room.topFans.find((entry) => String(entry.userId) === String(fan.userId));
  if (existingFan) {
    existingFan.totalGifts += fan.totalGifts;
    existingFan.score += fan.score;
  } else {
    room.topFans.push(fan);
  }
  room.topFans = room.topFans.sort((a, b) => b.totalGifts - a.totalGifts).slice(0, 5);

  room.messages.push(giftMessage);
  if (room.messages.length > 100) room.messages.shift();
  room.increment();
  return room.save({ session });
}

/**
 * Send a room gift and commit all balance, ledger and room changes together.
 */
export const sendRoomGift = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const senderUserId = String(req.user.id);
    const giftQuantity = Number(req.body.quantity ?? 1);
    const requestId = roomPaymentRequestId(req.body.clientMessageId);
    const giftKey = String(req.body.giftId || req.body.giftName || '').trim();
    const recipientId = String(req.body.recipientId || req.body.receiverId || '').trim();
    const recipientIds = Array.isArray(req.body.recipientIds)
      ? [...new Set<string>(req.body.recipientIds.map(String))].sort() : [];
    const isAllMic = req.body.isAllMic === true || recipientId === 'all';
    if (!giftKey || !Number.isSafeInteger(giftQuantity) || giftQuantity < 1 ||
        giftQuantity > 999 || recipientIds.length > 25) {
      throw new RoomActionError(400, 'Invalid gift or quantity');
    }
    await ensureHostPolicyTiersSeeded().catch((error: any) => {
      if (error?.code !== 11000) throw error;
    });

    const { result, replayed } = await commitRoomPayment(
      ['gift', roomId, senderUserId, requestId],
      [giftKey, giftQuantity, recipientId, recipientIds, isAllMic],
      async session => {
        const room = await Room.findOne({ roomId }).session(session);
        if (!room) throw new RoomActionError(404, 'Room not found');
        const roomHostId = String(room.host || room.owner || '');
        const gift = await Gift.findOne({
          status: 'active',
          ...(req.body.giftId && mongoose.Types.ObjectId.isValid(giftKey) ? { _id: giftKey } : { name: giftKey }),
        }).session(session);
        if (!gift || !Number.isSafeInteger(gift.coinPrice) || gift.coinPrice < 0) {
          throw new RoomActionError(404, 'This gift is unavailable');
        }
        const giftId = String(gift._id);
        const { name: giftName, image, fileType, animationUrl, soundUrl, duration } = gift;
        const icon = gift.icon || '??';
        const stageIds = new Set([
          roomHostId, ...room.seats.filter(seat => !seat.isEmpty && seat.userId).map(seat => String(seat.userId)),
        ].filter(Boolean));
        const targets = isAllMic ? [...stageIds]
          : recipientIds.length ? recipientIds
          : [recipientId || roomHostId].filter(Boolean);
        const resolvedRecipients = new Map<string, { id: string; name: string; userDoc: any }>();
        for (const target of targets) {
          const userDoc = mongoose.Types.ObjectId.isValid(target)
            ? await User.findById(target).session(session)
            : /^\d+$/.test(target) ? await User.findOne({ userId: Number(target) }).session(session) : null;
          const id = String(userDoc?._id ?? '');
          const displayId = String(userDoc?.userId ?? '');
          if (!userDoc || (!stageIds.has(id) && !stageIds.has(displayId))) {
            if (isAllMic) continue;
            throw new RoomActionError(409, 'A selected recipient is no longer on stage');
          }
          resolvedRecipients.set(id, { id, name: userDoc.fullName || userDoc.username, userDoc });
        }
        const recipients = [...resolvedRecipients.values()];
        if (!recipients.length) throw new RoomActionError(409, 'No gift recipients on stage');
        const singleRecipientCoins = gift.coinPrice * giftQuantity;
        const totalCoinsToDeduct = singleRecipientCoins * recipients.length;
        if (!Number.isSafeInteger(totalCoinsToDeduct)) throw new RoomActionError(400, 'Invalid gift total');
        const senderUser = await User.findOneAndUpdate(
          { _id: senderUserId, coins: { $gte: totalCoinsToDeduct } },
          { $inc: { coins: -totalCoinsToDeduct, wealthExp: totalCoinsToDeduct } },
          { new: true, session },
        );
        if (!senderUser) throw new RoomActionError(400, 'Insufficient coins');
        const senderName = senderUser.fullName || senderUser.username;

        const senderCoinsBefore = (senderUser.coins || 0) + totalCoinsToDeduct;
        const wCalc = await calculateLevelFromExp(senderUser.wealthExp || 0, 'wealth');
        if (wCalc.levelNumber !== senderUser.richLevel) {
          await User.findByIdAndUpdate(senderUser._id, { $set: { richLevel: wCalc.levelNumber } }, { session });
          senderUser.richLevel = wCalc.levelNumber;
        }


        // Record Sender Wallet Transaction (Coins Deducted)
        const recipientDisplayNames = recipients.map((r) => r.name).join(', ');
        await new WalletTransaction({
          userId: senderUser._id,
          userName: senderUser.username || senderName || 'You',
          userNumericId: String(senderUser.userId || ''),
          walletType: 'coin',
          transactionType: 'gift_send',
          title: `Sent ${giftQuantity}x ${giftName} to ${recipientDisplayNames}`,
          amount: totalCoinsToDeduct,
          isPositive: false,
          balanceBefore: senderCoinsBefore,
          balanceAfter: senderUser.coins,
          status: 'completed',
          referenceId: roomId,
          metadata: {
            roomId,
            roomHostId,
            giftReceiptTracked: true,
            giftId,
            giftName,
            icon: icon || image,
            quantity: giftQuantity,
            recipients: recipients.map((r) => ({
              id: r.userDoc?._id?.toString() || r.id,
              name: r.name,
            })),
          },
        }).save({ session });

        // 4. Convert live-gift Coins to Beans, then apply the host's active
        // /salary/hosts gift commission tier to the recipient payout.
        const economySetting = await Setting.findOne().select('giftCoinToBeanRate').lean();
        const giftCoinToBeanRate = Math.max(
          0.000001,
          Number(economySetting?.giftCoinToBeanRate ?? 0.6) || 0.6
        );

        let activeHostTiers: any[] = [];
        let activeAgencyTiers: any[] = [];
        let activeBdTiers: any[] = [];
        let activeBdmTiers: any[] = [];
        try {
      
          activeHostTiers = await SalaryTier.find({ targetType: 'host', isActive: true })
            .sort({ order: 1, minIncome7Days: -1, minBeansReceived: -1 })
            .lean();
          activeAgencyTiers = await SalaryTier.find({ targetType: 'agency', isActive: true })
            .sort({ minAgencyMonthlyBeans: -1 })
            .lean();
          activeBdTiers = await SalaryTier.find({ targetType: 'bd', isActive: true })
            .sort({ minBeansReceived: -1, minActiveAgencies: -1 })
            .lean();
          activeBdmTiers = await SalaryTier.find({ targetType: 'bdm', isActive: true })
            .sort({ minBeansReceived: -1, minBDCount: -1 })
            .lean();
        } catch (tierFetchErr) {
          console.error('Error loading salary tiers in sendRoomGift:', tierFetchErr);
        }

        const beanCredits = new Map<string, number>();
        for (const recipient of recipients) {
          let recipientUser = recipient.userDoc;
          if (!recipientUser && recipient.id && mongoose.Types.ObjectId.isValid(recipient.id)) {
            recipientUser = await User.findById(recipient.id).session(session);
          }

          if (recipientUser) {
            // Resolve matching host tier dynamically using last 7 days gift income + registration age
            const recipient7dIncome = await getHostLast7DaysGiftIncome(recipientUser._id).catch(() => 0);
            const hostAgeDays = computeHostRegistrationDays(recipientUser as any);
            const { currentTier: matchedHostTier } = resolveHostSalaryTier({
              tiers: activeHostTiers,
              giftIncome7Days: recipient7dIncome,
              hostAgeDays,
            });

            // Host gift earnings use the active admin-configured salary tier.
            const hostCommissionPercent = Math.max(
              0,
              Math.min(100, Number(matchedHostTier?.giftCommissionPercent ?? 60)),
            );
            const beansToAdd = singleRecipientCoins > 0
              ? Math.floor(singleRecipientCoins * giftCoinToBeanRate * hostCommissionPercent / 100)
              : 0;

            const creditedUser = await User.findByIdAndUpdate(
              recipientUser._id,
              { $inc: { beans: beansToAdd, charmExp: beansToAdd } },
              { new: true, session },
            );
            if (!creditedUser) throw new RoomActionError(409, 'A gift recipient left the room');
            const beansAfter = creditedUser.beans ?? beansToAdd;
            const beansBefore = beansAfter - beansToAdd;
            const charmExp = creditedUser.charmExp ?? beansToAdd;
            const cCalc = await calculateLevelFromExp(charmExp, 'charm');
            await User.updateOne(
              { _id: creditedUser._id, charmExp },
              { $set: { charmLevel: cCalc.levelNumber } },
              { session },
            );


            // Broadcast earnings belong to the recipient, never to a seat. A user
            // can switch seats and carry this total; a new occupant starts with
            // their own total (normally zero).
            const earningUserId = String(recipientUser._id);
            beanCredits.set(earningUserId, (beanCredits.get(earningUserId) ?? 0) + beansToAdd);

            // Record Recipient Wallet Transaction (Beans Credited)
            await new WalletTransaction({
              userId: recipientUser._id,
              userName: recipientUser.username || recipient.name,
              userNumericId: String(recipientUser.userId || ''),
              walletType: 'bean',
              transactionType: 'gift_receive',
              title: `Received ${giftQuantity}x ${giftName} from ${senderName || senderUser?.username || 'A Friend'} (${beansToAdd} Beans at ${giftCoinToBeanRate} Bean/Coin)`,
              amount: beansToAdd,
              isPositive: true,
              balanceBefore: beansBefore,
              balanceAfter: beansAfter,
              status: 'completed',
              referenceId: roomId,
              metadata: {
                roomId,
                roomHostId,
                giftId,
                giftName,
                icon: icon || image,
                quantity: giftQuantity,
                senderId: senderUserId,
                giftSenderId: senderUser._id,
                giftCoins: singleRecipientCoins,
                senderName: senderName || senderUser?.username || 'A Friend',
                commissionPercent: hostCommissionPercent,
                giftCoinToBeanRate,
                beansReceived: beansToAdd,
                tierCode: matchedHostTier?.code || 'ROOKIE',
              },
            }).save({ session });

            // Credit Agency Owner Commission if host belongs to an approved agency
            if (recipientUser.agencyCode && recipientUser.agencyJoinStatus === 'approved') {
              const agencyDoc = await Agency.findOne({ agencyCode: recipientUser.agencyCode }).session(session);
              if (agencyDoc && (agencyDoc.ownerUserId || agencyDoc.ownerId)) {
                const agencyTotalBeans = agencyDoc.totalBeans || 0;
                let matchedAgencyTier = activeAgencyTiers.find((t) => agencyTotalBeans >= (t.minAgencyMonthlyBeans || 0));
                if (!matchedAgencyTier && activeAgencyTiers.length > 0) {
                  matchedAgencyTier = activeAgencyTiers[activeAgencyTiers.length - 1];
                }

                const actualTierRate = matchedAgencyTier?.agencyCommissionPercent ?? 6;
                const globalSupportPolicy = await getGlobalAgencySupportPolicy();
                const supportStatus = resolveAgencySupportStatus(agencyDoc, globalSupportPolicy);
                // Effective rate: higher of active Support Rate (Global/Custom) or Actual Tier Rate
                const agencyCommissionPercent = Math.max(
                  supportStatus.supportCommissionRate,
                  actualTierRate
                );
                const agencyBeansToAdd = Math.round((singleRecipientCoins * agencyCommissionPercent) / 100);

                if (agencyBeansToAdd > 0) {
                  // Find agency owner
                  const ownerUser = await User.findOne({
                    $or: [
                      { _id: agencyDoc.ownerId },
                      { userId: agencyDoc.ownerUserId },
                      { username: agencyDoc.ownerName },
                    ],
                  }).session(session);

                  if (ownerUser) {
                    const ownerBeansBefore = ownerUser.beans || 0;
                    ownerUser.beans = ownerBeansBefore + agencyBeansToAdd;
                    await ownerUser.save({ session });

                    await new WalletTransaction({
                      userId: ownerUser._id,
                      userName: ownerUser.username,
                      userNumericId: String(ownerUser.userId || ''),
                      walletType: 'bean',
                      transactionType: 'earning',
                      title: `Agency Commission from host ${recipientUser.username || recipientUser.fullName} (${agencyCommissionPercent}%)`,
                      amount: agencyBeansToAdd,
                      isPositive: true,
                      balanceBefore: ownerBeansBefore,
                      balanceAfter: ownerUser.beans,
                      status: 'completed',
                      referenceId: roomId,
                      metadata: {
                        roomId,
                        giftId,
                        giftName,
                        hostId: recipientUser._id,
                        hostUsername: recipientUser.username,
                        agencyCode: recipientUser.agencyCode,
                        commissionPercent: agencyCommissionPercent,
                      },
                    }).save({ session });
                  }

                  // Update Agency doc totals
                  agencyDoc.totalBeans = (agencyDoc.totalBeans || 0) + singleRecipientCoins;
                  agencyDoc.monthlyBeans = (agencyDoc.monthlyBeans || 0) + singleRecipientCoins;
                  agencyDoc.totalEarnings = (agencyDoc.totalEarnings || 0) + agencyBeansToAdd;
                  await agencyDoc.save({ session });
                }

                // Credit BD Commission if Agency belongs to an approved BD
                if (agencyDoc.bdJoinStatus === 'approved' && (agencyDoc.bdId || agencyDoc.bdCode)) {
                  const bdQueryOr: any[] = [];
                  if (agencyDoc.bdId) bdQueryOr.push({ _id: agencyDoc.bdId });
                  if (agencyDoc.bdCode) {
                    bdQueryOr.push({ bdId: agencyDoc.bdCode }, { code: agencyDoc.bdCode });
                  }
                  const bdDoc = bdQueryOr.length > 0
                    ? await BD.findOne({ $or: bdQueryOr, status: 'active' }).session(session)
                    : null;

                  if (bdDoc) {
                    let matchedBdTier = activeBdTiers.find(
                      (t) =>
                        (bdDoc.agenciesCount || 0) >= (t.minActiveAgencies || 0) ||
                        (bdDoc.monthlyRevenue || 0) >= (t.minBeansReceived || 0)
                    );
                    if (!matchedBdTier && activeBdTiers.length > 0) {
                      matchedBdTier = activeBdTiers[activeBdTiers.length - 1];
                    }
                    const bdCommissionPercent = Number(
                      matchedBdTier?.giftCommissionPercent ?? bdDoc.commissionRate ?? 3
                    );
                    const bdBeansToAdd = Math.round((singleRecipientCoins * bdCommissionPercent) / 100);

                    if (bdBeansToAdd > 0) {
                      const bdUserOr: any[] = [];
                      if (bdDoc.userId) bdUserOr.push({ _id: bdDoc.userId });
                      if (bdDoc.userNumericId) bdUserOr.push({ userId: bdDoc.userNumericId });
                      const bdUser = bdUserOr.length > 0 ? await User.findOne({ $or: bdUserOr }).session(session) : null;

                      if (bdUser) {
                        const bdBeansBefore = bdUser.beans || 0;
                        bdUser.beans = bdBeansBefore + bdBeansToAdd;
                        await bdUser.save({ session });

                        await new WalletTransaction({
                          userId: bdUser._id,
                          userName: bdUser.username,
                          userNumericId: String(bdUser.userId || ''),
                          walletType: 'bean',
                          transactionType: 'earning',
                          title: `BD Commission from agency ${agencyDoc.agencyName} (${bdCommissionPercent}%)`,
                          amount: bdBeansToAdd,
                          isPositive: true,
                          balanceBefore: bdBeansBefore,
                          balanceAfter: bdUser.beans,
                          status: 'completed',
                          referenceId: roomId,
                          metadata: {
                            roomId,
                            giftId,
                            giftName,
                            hostId: recipientUser._id,
                            hostUsername: recipientUser.username,
                            agencyCode: agencyDoc.agencyCode,
                            agencyName: agencyDoc.agencyName,
                            bdId: bdDoc.bdId,
                            commissionPercent: bdCommissionPercent,
                            role: 'bd',
                          },
                        }).save({ session });
                      }
                    }

                    bdDoc.monthlyRevenue = (bdDoc.monthlyRevenue || 0) + singleRecipientCoins;
                    await bdDoc.save({ session });

                    // Credit BDM Commission if BD belongs to an approved BDM
                    if (bdDoc.bdmJoinStatus === 'approved' && (bdDoc.bdmId || bdDoc.bdmCode)) {
                      const bdmQueryOr: any[] = [];
                      if (bdDoc.bdmId) bdmQueryOr.push({ _id: bdDoc.bdmId });
                      if (bdDoc.bdmCode) {
                        bdmQueryOr.push({ bdmId: bdDoc.bdmCode }, { code: bdDoc.bdmCode });
                      }
                      const bdmDoc = bdmQueryOr.length > 0
                        ? await BDM.findOne({ $or: bdmQueryOr, status: 'active' }).session(session)
                        : null;

                      if (bdmDoc) {
                        let matchedBdmTier = activeBdmTiers.find(
                          (t) =>
                            (bdmDoc.totalBDs || 0) >= (t.minBDCount || 0) ||
                            (bdmDoc.monthlyBeans || 0) >= (t.minBeansReceived || 0)
                        );
                        if (!matchedBdmTier && activeBdmTiers.length > 0) {
                          matchedBdmTier = activeBdmTiers[activeBdmTiers.length - 1];
                        }
                        const bdmCommissionPercent = Number(
                          matchedBdmTier?.giftCommissionPercent ?? bdmDoc.commissionRate ?? 2
                        );
                        const bdmBeansToAdd = Math.round((singleRecipientCoins * bdmCommissionPercent) / 100);

                        if (bdmBeansToAdd > 0) {
                          const bdmUserOr: any[] = [];
                          if (bdmDoc.userId) bdmUserOr.push({ _id: bdmDoc.userId });
                          if (bdmDoc.userNumericId) bdmUserOr.push({ userId: bdmDoc.userNumericId });
                          const bdmUser = bdmUserOr.length > 0 ? await User.findOne({ $or: bdmUserOr }).session(session) : null;

                          if (bdmUser) {
                            const bdmBeansBefore = bdmUser.beans || 0;
                            bdmUser.beans = bdmBeansBefore + bdmBeansToAdd;
                            await bdmUser.save({ session });

                            await new WalletTransaction({
                              userId: bdmUser._id,
                              userName: bdmUser.username,
                              userNumericId: String(bdmUser.userId || ''),
                              walletType: 'bean',
                              transactionType: 'earning',
                              title: `BDM Commission from BD ${bdDoc.name} (${bdmCommissionPercent}%)`,
                              amount: bdmBeansToAdd,
                              isPositive: true,
                              balanceBefore: bdmBeansBefore,
                              balanceAfter: bdmUser.beans,
                              status: 'completed',
                              referenceId: roomId,
                              metadata: {
                                roomId,
                                giftId,
                                giftName,
                                hostId: recipientUser._id,
                                hostUsername: recipientUser.username,
                                agencyCode: agencyDoc.agencyCode,
                                bdId: bdDoc.bdId,
                                bdmId: bdmDoc.bdmId,
                                commissionPercent: bdmCommissionPercent,
                                role: 'bdm',
                              },
                            }).save({ session });
                          }
                        }

                        bdmDoc.monthlyBeans = (bdmDoc.monthlyBeans || 0) + singleRecipientCoins;
                        bdmDoc.totalRevenue = (bdmDoc.totalRevenue || 0) + singleRecipientCoins;
                        await bdmDoc.save({ session });
                      }

                    }
                  }

                }
              }

            }
          }
        }

        const targetDisplayStr = isAllMic ? 'All on Mic'
          : recipients.length === 1 ? recipients[0].name : recipients.length + ' Members';
        const date = new Date();
        const iconText = !icon.startsWith('http') ? icon + ' ' : '';
        const quantityText = giftQuantity > 1 ? ' (x' + giftQuantity + ')' : '';
        const giftMessage: IRoomMessage = {
          id: requestId, user: senderName, userId: senderUserId, avatar: senderUser.avatar,
          avatarFrame: senderUser.equippedFrame?.image,
          specialBadgeUrl: senderUser.equippedSpecialBadge?.image ?? null,
          country: senderUser.country ?? null,
          gender: senderUser.gender ?? null,
          isVerified: senderUser.isVerifiedHost === true,
          isHost: String(senderUser._id) === roomHostId || senderUser.isHost === true,
          isAgencyOwner: senderUser.isAgencyOwner === true,
          isCoinSeller: senderUser.isCoinSeller === true,
          isBDM: senderUser.isBDM === true,
          isBD: senderUser.isBD === true,
          badge: 'Gifter', badgeType: 'diamond', time: date.toISOString(), createdAt: date,
          text: 'sent ' + iconText + giftName + quantityText + ' (' + totalCoinsToDeduct +
            ' Coins) to ' + targetDisplayStr + '!',
          type: 'gift', messageType: 'public', giftImage: image || (icon.startsWith('http') ? icon : ''),
          giftName, giftCoins: totalCoinsToDeduct, giftQuantity,
        };
        const updatedRoom = await saveRoomGiftActivity(room, giftMessage, {
          userId: senderUserId, name: senderName, avatar: senderUser.avatar,
          totalGifts: totalCoinsToDeduct, score: totalCoinsToDeduct,
        }, beanCredits, session);
        const flameScore = await getRoomHostLifetimeBeans(updatedRoom, session);
        const allRecipientIds = new Set(recipients.flatMap(r => [r.id, String(r.userDoc.userId)]));
        const broadcastBeanEarnings = updatedRoom.broadcastBeanEarnings.map(entry => ({
          userId: String(entry.userId), beans: Number(entry.beans || 0),
        }));
        const earningsByUserId = new Map(broadcastBeanEarnings.map(entry => [entry.userId, entry.beans]));
        const perSeatBeans: Record<string, number> = {};
        const targetSeatIndices: number[] = [];
        for (const seat of updatedRoom.seats) {
          const userId = String(seat.userId || '');
          if (!seat.isEmpty && userId) {
            perSeatBeans[seat.seatNumber] = earningsByUserId.get(userId) || 0;
            if (allRecipientIds.has(userId)) targetSeatIndices.push(seat.seatNumber);
          }
        }
        if (!targetSeatIndices.length && allRecipientIds.has(roomHostId)) targetSeatIndices.push(0);
        const stats = {
          flameScore, topFans: updatedRoom.topFans,
          beansReceived: [...beanCredits.values()].reduce((total, beans) => total + beans, 0),
          perSeatBeans, broadcastBeanEarnings, giftCoinToBeanRate,
        };
        return {
          event: {
            id: requestId, clientMessageId: requestId, senderName, senderAvatar: senderUser.avatar,
            avatarFrame: giftMessage.avatarFrame, specialBadgeUrl: giftMessage.specialBadgeUrl,
            country: giftMessage.country, gender: giftMessage.gender,
            isVerified: giftMessage.isVerified, isHost: giftMessage.isHost,
            isAgencyOwner: giftMessage.isAgencyOwner, isCoinSeller: giftMessage.isCoinSeller,
            isBDM: giftMessage.isBDM, isBD: giftMessage.isBD,
            senderId: senderUserId, recipientName: targetDisplayStr,
            recipientId: recipients.length === 1 ? recipients[0].id : null,
            recipientIds: [...allRecipientIds], targetSeatIndices, isAllMic, giftName, icon,
            image: image || icon, fileType, animationUrl, soundUrl, duration,
            coins: totalCoinsToDeduct, quantity: giftQuantity, message: giftMessage.text,
            pkHostCoins: recipients.some(recipient => recipient.id === roomHostId) ? singleRecipientCoins : 0,
            ...stats,
          },
          data: {
            message: giftMessage, remainingCoins: senderUser.coins, senderCoins: senderUser.coins,
            recipients: recipients.map(({ id, name }) => ({ id, name })), ...stats,
          },
        };
      }
    );
    if (!replayed) {
      (global as any).socketService?.emitGiftSent(roomId, result.event);
      req.app.get('socketService')?.emitHomeCountersChanged(senderUserId);
    }
    res.json({ success: true, data: result.data });
  } catch (error) {
    sendRoomPaymentError(res, error);
  }
};

/**
 * Request to speak
 */
export const requestToSpeak = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const identity = await getRoomIdentity(req);
    const profile = await User.findById(identity.id).select('fullName username avatar').lean();
    const avatar = profile?.avatar;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Ensure seats exist
    if (!room.seats || room.seats.length === 0) {
      room.seats = Array.from({ length: 4 }, (_, i) => ({
        seatNumber: i,
        label: i === 0 ? 'Host' : `Seat ${i}`,
        isHost: i === 0,
        userId: i === 0 ? (room.owner?.toString() || null) : null,
        name: i === 0 ? (room.hostInfo?.name || 'Host') : `Seat ${i}`,
        avatar: i === 0 ? room.hostInfo?.avatar : null,
        isEmpty: i !== 0,
        isMicOn: i === 0,
        isLocked: false,
        score: '0',
      }));
    }

    const uId = identity.id;
    const uName = profile?.fullName || profile?.username || 'Guest';
    const existingSeat = room.seats.find(seat => !seat.isEmpty && matchesRoomIdentity(identity, seat.userId));
    if (existingSeat) {
      res.json({ success: true, approved: true, seatNumber: existingSeat.seatNumber });
      return;
    }
    room.speakRequests = room.speakRequests.filter(request =>
      Date.now() - request.requestedAt.getTime() < 60_000);

    // Check if user is blacklisted
    if (room.blacklistedUsers?.some((u) => matchesRoomIdentity(identity, u.userId))) {
      res.status(403).json({
        success: false,
        message: '🚫 You are blacklisted from this room',
        code: 'BLACKLISTED',
      });
      return;
    }

    // Check if whitelist is enabled and user is not whitelisted
    if (room.whitelistedUsers && room.whitelistedUsers.length > 0) {
      const isWhitelisted = room.whitelistedUsers.some((u) => matchesRoomIdentity(identity, u.userId));
      if (!isWhitelisted) {
        res.status(403).json({
          success: false,
          message: '🔐 Only whitelisted users can request mic in this room',
          code: 'NOT_WHITELISTED',
        });
        return;
      }
    }

    // Upsert user in pending requests
    if (!room.speakRequests) room.speakRequests = [];
    const existingReqIdx = room.speakRequests.findIndex((r) => String(r.userId) === String(uId));
    const requestedSeatNum = req.body.seatNumber ? Number(req.body.seatNumber) : undefined;
    if (existingReqIdx >= 0) {
      room.speakRequests[existingReqIdx].requestedAt = new Date();
      room.speakRequests[existingReqIdx].name = uName;
      if (requestedSeatNum) {
        room.speakRequests[existingReqIdx].seatNumber = requestedSeatNum;
      }
      if (avatar || req.user?.avatar) {
        room.speakRequests[existingReqIdx].avatar = avatar || req.user?.avatar;
      }
    } else {
      room.speakRequests.push({
        userId: String(uId),
        name: uName,
        avatar: avatar || req.user?.avatar,
        seatNumber: requestedSeatNum,
        requestedAt: new Date(),
      });
    }
    // Check if auto-approve is enabled (default false: requires streamer approval)
    const autoApproveEnabled = room.settings?.autoApproveMicRequests === true;

    if (autoApproveEnabled) {
      // Prioritize requested seatNumber if empty, otherwise find next available guest seat
      let assignedSeat = req.body.seatNumber ? Number(req.body.seatNumber) : 0;
      if (assignedSeat > 0) {
        const targetSeat = room.seats.find((s) => s.seatNumber === assignedSeat && s.isEmpty && !s.isHost);
        if (!targetSeat) {
          assignedSeat = 0;
        }
      }
      if (assignedSeat === 0) {
        for (let i = 1; i < (room.seats?.length || 7); i++) {
          const seat = room.seats.find((s) => s.seatNumber === i);
          if (seat && seat.isEmpty && !seat.isHost) {
            assignedSeat = i;
            break;
          }
        }
      }

      if (assignedSeat > 0) {
        // Auto-approve and assign to seat
        const seat = room.seats.find((s) => s.seatNumber === assignedSeat);
        if (seat) {
          let frameImg: string | null = null;
          let uGender: string | null = null;
          try {
            const isObjId = /^[a-f\d]{24}$/i.test(String(uId));
            const uDoc = isObjId
              ? await User.findById(uId).select('equippedFrame gender').lean()
              : await User.findOne({ userId: String(uId) }).select('equippedFrame gender').lean();
            if (uDoc) {
              frameImg = (uDoc as any).equippedFrame?.image || null;
              uGender = (uDoc as any).gender || null;
            }
          } catch (_) {}
          seat.userId = String(uId);
          seat.name = uName;
          seat.avatar = avatar || req.user?.avatar;
          seat.avatarFrame = frameImg;
          seat.gender = uGender;
          seat.isEmpty = false;
          seat.isMicOn = true;
          seat.isLocked = false;
          seat.joinedAt = new Date();
        }

        // Remove from speak requests
        room.speakRequests = room.speakRequests.filter((r) => String(r.userId) !== String(uId));
        room.increment();
        await room.save();

        // Emit WebSocket event for approval
        const socketService = (global as any).socketService;
        if (socketService) {
          socketService.emitMicApproved(roomId, String(uId), {
            userId: String(uId),
            name: uName,
            seatNumber: assignedSeat,
            message: 'Auto-approved! You can now speak.',
          });
          socketService.broadcastToRoom(roomId, 'seats-updated', {
            roomId,
            seats: room.seats,
          });
        }

        // Send FCM notification for approval safely
        try {
          const FCMService = (await import('../services/fcmService')).FCMService;
          FCMService.sendMicApprovedNotification(
            String(uId),
            assignedSeat,
            roomId
          );
        } catch (fcmErr) {
          console.warn('⚠️ FCM notification skipped:', fcmErr);
        }

        res.json({
          success: true,
          message: '✅ Auto-approved! You can now speak.',
          approved: true,
          seatNumber: assignedSeat,
        });
        return;
      }
    }

    room.increment();
    await room.save();

    // If not auto-approved, broadcast mic-request to room and owner
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.emitMicRequest(roomId, room.owner?.toString(), {
        userId: String(uId),
        name: uName,
        avatar: avatar || req.user?.avatar,
        seatNumber: req.body.seatNumber ?? null,
      });
      socketService.broadcastToRoom(roomId, 'mic-requests-updated', {
        roomId,
        requests: room.speakRequests,
      });
    }

    // Send FCM notification to owner safely
    try {
      const FCMService = (await import('../services/fcmService')).FCMService;
      FCMService.sendMicRequestNotification(
        room.owner?.toString(),
        uName,
        roomId
      );
    } catch (fcmErr) {
      console.warn('⚠️ FCM notification skipped:', fcmErr);
    }

    res.json({
      success: true,
      message: 'Request to speak submitted ✋',
      speakRequestsCount: room.speakRequests.length,
    });
  } catch (error: any) {
    console.error('Error in requestToSpeak:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Helper to format listeners count
const formatListenersCount = (count: number): string => {
  if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
  if (count >= 1000) return `${(count / 1000).toFixed(1)}K`;
  return `${count}`;
};

/**
 * Cleanup: Remove duplicate rooms (keep only 1 per owner) on startup
 */
const cleanupDuplicateRoomsOnStartup = async (): Promise<void> => {
  try {
    const rooms = await Room.find({ status: 'active' }).sort({ createdAt: -1 });

    const roomsByOwner: { [key: string]: any[] } = {};
    rooms.forEach((room) => {
      const ownerId = room.owner?.toString() || 'no-owner';
      if (!roomsByOwner[ownerId]) {
        roomsByOwner[ownerId] = [];
      }
      roomsByOwner[ownerId].push(room);
    });

    let deletedCount = 0;
    for (const ownerId in roomsByOwner) {
      const ownerRooms = roomsByOwner[ownerId];
      if (ownerRooms.length > 1) {
        for (let i = 1; i < ownerRooms.length; i++) {
          const roomToDelete = ownerRooms[i];
          
          // Clear owner's room status
          if (ownerId !== 'no-owner') {
            const owner = await User.findById(ownerId);
            if (owner && owner.activeRoomId === roomToDelete.roomId) {
              owner.hasActiveRoom = false;
              owner.activeRoomId = null;
              await owner.save();
            }
          }

          await preserveRoomGiftHistory(roomToDelete);
          await Room.deleteOne({ _id: roomToDelete._id });
          deletedCount++;
        }
      }
    }

    if (deletedCount > 0) {
      console.log(`[Cleanup] Removed ${deletedCount} duplicate rooms on startup`);
    }
  } catch (error) {
    console.error('[Cleanup Error]', error);
  }
};

// Seed initial realistic voice party rooms if database is empty
const seedInitialVoiceRoomsIfNeeded = async (): Promise<void> => {
  // First, cleanup duplicates
  await cleanupDuplicateRoomsOnStartup();
  const count = await Room.countDocuments();
  if (count === 0) {
    const seedData = [
      {
        roomId: '8801901',
        title: 'Bangla Late Night Adda ☕🎸',
        category: 'Music',
        tag: 'Music',
        country: 'Bangladesh',
        hostInfo: {
          name: 'Aarav & Friends',
          username: 'aarav_music',
          avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=300&auto=format&fit=crop&q=80',
          displayId: '110001',
          level: 6,
        },
        micCount: 9,
        viewerCount: 1800,
        flameScore: 35000,
        image: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80',
        seats: [
          { seatNumber: 0, label: 'Host', isHost: true, name: 'Aarav', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 1, label: '1', isHost: false, name: 'Tania', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 2, label: '2', isHost: false, name: 'Rafi', avatar: 'https://images.unsplash.com/photo-1544717305-2782549b5136?w=100&auto=format&fit=crop&q=80', isMicOn: false, isLocked: false, isEmpty: false },
          { seatNumber: 3, label: '3', isHost: false, name: 'Nila', avatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 4, label: '4', isHost: false, name: 'Sohan', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&auto=format&fit=crop&q=80', isMicOn: false, isLocked: false, isEmpty: false },
          { seatNumber: 5, label: '5', isHost: false, name: 'Priya', avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 6, label: '6', isHost: false, name: 'Hasan', avatar: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 7, label: '7', isHost: false, name: 'Fahim', avatar: 'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 8, label: '8', isHost: false, name: '8', avatar: null, isMicOn: false, isLocked: false, isEmpty: true },
        ],
        status: 'active',
        isFeatured: true,
      },
      {
        roomId: '8801902',
        title: 'Soulmate Matching & Fun 💕',
        category: 'Dating',
        tag: 'Dating',
        country: 'Bangladesh',
        hostInfo: {
          name: 'Mahira Queen',
          username: 'mahira_queen',
          avatar: 'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=300&auto=format&fit=crop&q=80',
          displayId: '110002',
          level: 8,
        },
        micCount: 9,
        viewerCount: 2600,
        flameScore: 58000,
        image: 'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=600&auto=format&fit=crop&q=80',
        seats: [
          { seatNumber: 0, label: 'Host', isHost: true, name: 'Mahira', avatar: 'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 1, label: '1', isHost: false, name: 'Zayan', avatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 2, label: '2', isHost: false, name: 'Ritu', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 3, label: '3', isHost: false, name: 'Siam', avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 4, label: '4', isHost: false, name: 'Sadia', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 5, label: '5', isHost: false, name: 'Arman', avatar: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 6, label: '6', isHost: false, name: 'Lamia', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 7, label: '7', isHost: false, name: 'Kabir', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 8, label: '8', isHost: false, name: 'Kavya', avatar: 'https://images.unsplash.com/photo-1544717305-2782549b5136?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
        ],
        status: 'active',
        isFeatured: true,
      },
      {
        roomId: '8801903',
        title: 'Gossip & Friendship Adda 🌟',
        category: 'Chat',
        tag: 'Chat',
        country: 'Bangladesh',
        hostInfo: {
          name: 'Siddiq Official',
          username: 'siddiq_live',
          avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=300&auto=format&fit=crop&q=80',
          displayId: '110003',
          level: 4,
        },
        micCount: 9,
        viewerCount: 950,
        flameScore: 21000,
        image: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&auto=format&fit=crop&q=80',
        seats: [
          { seatNumber: 0, label: 'Host', isHost: true, name: 'Siddiq', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 1, label: '1', isHost: false, name: 'Anika', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 2, label: '2', isHost: false, name: 'Bilal', avatar: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 3, label: '3', isHost: false, name: '3', avatar: null, isMicOn: false, isLocked: false, isEmpty: true },
          { seatNumber: 4, label: '4', isHost: false, name: '4', avatar: null, isMicOn: false, isLocked: false, isEmpty: true },
          { seatNumber: 5, label: '5', isHost: false, name: '5', avatar: null, isMicOn: false, isLocked: false, isEmpty: true },
          { seatNumber: 6, label: '6', isHost: false, name: '6', avatar: null, isMicOn: false, isLocked: false, isEmpty: true },
          { seatNumber: 7, label: '7', isHost: false, name: '7', avatar: null, isMicOn: false, isLocked: false, isEmpty: true },
          { seatNumber: 8, label: '8', isHost: false, name: '8', avatar: null, isMicOn: false, isLocked: false, isEmpty: true },
        ],
        status: 'active',
        isFeatured: false,
      },
      {
        roomId: '8801904',
        title: 'Acoustic Guitar & Vocals 🎤✨',
        category: 'Singing',
        tag: 'Singing',
        country: 'Bangladesh',
        hostInfo: {
          name: 'Ananya Roy',
          username: 'ananya_singer',
          avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300&auto=format&fit=crop&q=80',
          displayId: '110004',
          level: 7,
        },
        micCount: 9,
        viewerCount: 3200,
        flameScore: 64000,
        image: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&auto=format&fit=crop&q=80',
        seats: [
          { seatNumber: 0, label: 'Host', isHost: true, name: 'Ananya', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 1, label: '1', isHost: false, name: 'Joy', avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 2, label: '2', isHost: false, name: 'Sumon', avatar: 'https://images.unsplash.com/photo-1544717305-2782549b5136?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 3, label: '3', isHost: false, name: 'Oishi', avatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
        ],
        status: 'active',
        isFeatured: true,
      },
      {
        roomId: '8801905',
        title: 'Pubg & FreeFire Squad Voice 🎮🔥',
        category: 'Gaming',
        tag: 'Gaming',
        country: 'Bangladesh',
        hostInfo: {
          name: 'Farhan & Squad',
          username: 'farhan_gaming',
          avatar: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=300&auto=format&fit=crop&q=80',
          displayId: '110005',
          level: 5,
        },
        micCount: 9,
        viewerCount: 1400,
        flameScore: 28000,
        image: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=600&auto=format&fit=crop&q=80',
        seats: [
          { seatNumber: 0, label: 'Host', isHost: true, name: 'Farhan', avatar: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 1, label: '1', isHost: false, name: 'Shohag', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 2, label: '2', isHost: false, name: 'Tamim', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
        ],
        status: 'active',
        isFeatured: false,
      },
      {
        roomId: '8801906',
        title: 'Shayari & Sweet Talk 🌸📖',
        category: 'Chat',
        tag: 'Chat',
        country: 'India',
        hostInfo: {
          name: 'Neha Angel',
          username: 'neha_angel',
          avatar: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=300&auto=format&fit=crop&q=80',
          displayId: '110006',
          level: 6,
        },
        micCount: 9,
        viewerCount: 870,
        flameScore: 19500,
        image: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=600&auto=format&fit=crop&q=80',
        seats: [
          { seatNumber: 0, label: 'Host', isHost: true, name: 'Neha', avatar: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 1, label: '1', isHost: false, name: 'Deepak', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 2, label: '2', isHost: false, name: 'Pooja', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
        ],
        status: 'active',
        isFeatured: false,
      },
      {
        roomId: '8801907',
        title: 'Club Party Remix Beats 🎧🔥',
        category: 'Music',
        tag: 'Music',
        country: 'Bangladesh',
        hostInfo: {
          name: 'Rockstar DJ',
          username: 'rockstar_dj',
          avatar: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=300&auto=format&fit=crop&q=80',
          displayId: '110007',
          level: 10,
        },
        micCount: 9,
        viewerCount: 4100,
        flameScore: 92000,
        image: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=600&auto=format&fit=crop&q=80',
        seats: [
          { seatNumber: 0, label: 'Host', isHost: true, name: 'DJ Rocky', avatar: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 1, label: '1', isHost: false, name: 'Nabil', avatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 2, label: '2', isHost: false, name: 'Alim', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 3, label: '3', isHost: false, name: 'Megha', avatar: 'https://images.unsplash.com/photo-1544717305-2782549b5136?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
        ],
        status: 'active',
        isFeatured: true,
      },
      {
        roomId: '8801908',
        title: 'Truth or Dare & Confessions 💖🤫',
        category: 'Dating',
        tag: 'Dating',
        country: 'Pakistan',
        hostInfo: {
          name: 'Zara Khan',
          username: 'zara_khan',
          avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=300&auto=format&fit=crop&q=80',
          displayId: '110008',
          level: 6,
        },
        micCount: 9,
        viewerCount: 1900,
        flameScore: 41000,
        image: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=600&auto=format&fit=crop&q=80',
        seats: [
          { seatNumber: 0, label: 'Host', isHost: true, name: 'Zara', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 1, label: '1', isHost: false, name: 'Hamza', avatar: 'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
          { seatNumber: 2, label: '2', isHost: false, name: 'Areeba', avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=100&auto=format&fit=crop&q=80', isMicOn: true, isLocked: false, isEmpty: false },
        ],
        status: 'active',
        isFeatured: false,
      },
    ];

    let hostUser = await User.findOne({});
    const defaultHostId = hostUser ? hostUser._id : new mongoose.Types.ObjectId();

    for (const s of seedData) {
      try {
        await Room.create({
          ...s,
          host: defaultHostId,
        });
      } catch (_) {}
    }
  }
};

/**
 * Get available countries from active rooms
 */
export const getAvailableCountries = async (req: Request, res: Response): Promise<void> => {
  try {
    if (req.query.homeFeed !== 'true') await seedInitialVoiceRoomsIfNeeded();

    // Get distinct countries from active rooms
    const countries = await Room.distinct('country', { status: 'active' });

    // Filter out null/empty values and sort alphabetically
    const validCountries = countries
      .filter((c) => c && c.trim().length > 0)
      .sort((a, b) => a.localeCompare(b));

    // Add country flags mapping
    const countryData = validCountries.map((country) => {
      let flag = '🌐';
      const c = country.toLowerCase();

      if (c.includes('bangladesh') || c === 'bd') flag = '🇧🇩';
      else if (c.includes('india') || c === 'in') flag = '🇮🇳';
      else if (c.includes('pakistan') || c === 'pk') flag = '🇵🇰';
      else if (c.includes('philippines') || c === 'ph') flag = '🇵🇭';
      else if (c.includes('nepal') || c === 'np') flag = '🇳🇵';
      else if (c.includes('nigeria') || c === 'ng') flag = '🇳🇬';
      else if (c.includes('egypt') || c === 'eg') flag = '🇪🇬';
      else if (c.includes('saudi') || c === 'sa') flag = '🇸🇦';
      else if (c.includes('brazil') || c === 'br') flag = '🇧🇷';
      else if (c.includes('vietnam') || c === 'vn') flag = '🇻🇳';
      else if (c.includes('indonesia') || c === 'id') flag = '🇮🇩';
      else if (c.includes('malaysia') || c === 'my') flag = '🇲🇾';
      else if (c.includes('thailand') || c === 'th') flag = '🇹🇭';
      else if (c.includes('turkey') || c === 'tr') flag = '🇹🇷';
      else if (c.includes('uae') || c.includes('emirates')) flag = '🇦🇪';

      return {
        name: country,
        flag: flag,
        isText: false,
      };
    });

    // Add "All" option at the beginning
    const result = [
      {
        name: 'All',
        flag: 'All',
        isText: true,
      },
      ...countryData,
    ];

    res.json({
      success: true,
      data: result,
      count: result.length,
    });
  } catch (error: any) {
    console.error('Error in getAvailableCountries:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get active room list (with Country, Category, Tag and Search filters)
 * Returns only 1 room per owner (user) - the latest one
 */
export const getRoomList = async (req: Request, res: Response): Promise<void> => {
  try {
    const homeFeed = req.query.homeFeed === 'true';
    if (!homeFeed) await seedInitialVoiceRoomsIfNeeded();

    const { country, category, tag, search, status, isFeatured, followingUserId, followingOnly } = req.query;
    if (homeFeed) res.set('Cache-Control', 'no-store');

    const filter: any = {};

    if (status && status !== 'all') {
      filter.status = status;
    } else if (!status) {
      filter.status = 'active';
    }

    const escRegex = (v: unknown) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const andClauses: any[] = [];

    if (country && country !== 'All') {
      filter.country = new RegExp(`^${escRegex(country)}$`, 'i');
    }

    if (category && category !== 'all' && category !== 'All') {
      filter.category = new RegExp(`^${escRegex(category)}$`, 'i');
      if (String(category).toLowerCase() === 'live') {
        andClauses.push(liveDiscoveryFilter(await getRoomIdentity(req)));
        res.set('Cache-Control', 'private, no-store');
      }
    } else {
      filter.category = { $ne: 'Live' };
    }

    if (tag && tag !== 'all' && tag !== 'All') {
      andClauses.push({
        $or: [
          { tag: new RegExp(`^${escRegex(tag)}$`, 'i') },
          { category: new RegExp(`^${escRegex(tag)}$`, 'i') },
        ],
      });
    }

    if (isFeatured === 'true' || (isFeatured as any) === true) {
      filter.isFeatured = true;
    }

    if (search) {
      const searchRegex = new RegExp(escRegex(search), 'i');
      andClauses.push({
        $or: [
          { title: searchRegex },
          { 'hostInfo.name': searchRegex },
          { 'hostInfo.username': searchRegex },
          { category: searchRegex },
          { tag: searchRegex },
          { roomId: searchRegex },
        ],
      });
    }

    if (andClauses.length > 0) {
      filter.$and = andClauses;
    }

    if (followingUserId || followingOnly) {
      const targetUserId = (followingUserId as string) || (req as any).user?.id || (req as any).user?._id;
      if (targetUserId) {
        const u = await User.findOne({
          $or: [
            mongoose.Types.ObjectId.isValid(targetUserId) ? { _id: targetUserId } : null,
            { userId: !isNaN(Number(targetUserId)) ? Number(targetUserId) : -1 },
            { username: targetUserId },
          ].filter(Boolean) as any[],
        });
        if (u && u.followingList && u.followingList.length > 0) {
          const followedUsers = await User.find({
            $or: [
              { _id: { $in: u.followingList.filter((id: string) => mongoose.Types.ObjectId.isValid(id)) } },
              { userId: { $in: u.followingList.map((id: string) => Number(id)).filter((n: number) => !isNaN(n)) } },
              { username: { $in: u.followingList } },
            ],
          }).select('_id userId username');

          const followedIds = Array.from(new Set([
            ...u.followingList,
            ...followedUsers.map((fu: any) => fu._id.toString()),
            ...followedUsers.map((fu: any) => fu.userId?.toString()).filter(Boolean),
            ...followedUsers.map((fu: any) => fu.username?.toString()).filter(Boolean),
          ]));

          filter.$or = [
            { host: { $in: followedIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } },
            { owner: { $in: followedIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } },
            { 'hostInfo.userId': { $in: followedIds } },
            { 'hostInfo.username': { $in: followedIds } },
            { 'hostInfo.name': { $in: followedIds } },
          ];
        } else {
          // If the user doesn't follow anyone, filter returns empty list
          filter._id = new mongoose.Types.ObjectId();
        }
      }
    }

    // Get all rooms first, populating host and owner user profiles for live avatar
    const roomQuery = Room.find(filter)
      .populate('host', 'fullName username avatar image userId')
      .populate('owner', 'fullName username avatar image userId')
      .sort({ createdAt: -1 });
    if (homeFeed) {
      roomQuery.select('roomId host owner hostInfo title tag category country viewerCount micCount seats.isEmpty seats.avatar seats.isHost settings.cover image isLocked isFeatured status createdAt');
    }
    const allRooms = await roomQuery;

    // Keep only latest room per owner
    const seenOwners = new Set<string>();
    const uniqueRooms = allRooms.filter((room) => {
      const ownerId = room.owner?.toString() || 'no-owner';
      if (seenOwners.has(ownerId)) {
        return false; // Skip duplicate owner
      }
      seenOwners.add(ownerId);
      return true;
    });

    // Limit to 50 results
    let rooms = uniqueRooms.slice(0, 50);
    if (homeFeed) {
      const featuredOwners = new Set<string>();
      const featured = allRooms.filter((room) => {
        const ownerId = room.owner?.toString() || 'no-owner';
        if (!room.isFeatured || featuredOwners.has(ownerId)) return false;
        featuredOwners.add(ownerId);
        return true;
      }).slice(0, 50);
      const featuredIds = new Set(featured.map((room) => room.roomId));
      rooms = [...featured, ...rooms.filter((room) => !featuredIds.has(room.roomId))];
    }
    const hostBeanTotals = await getRoomHostLifetimeBeanTotals(
      rooms.map((room) => room.toObject({ depopulate: true })),
    );

    const formattedRooms = rooms.map((r) => {
      const occupiedSeats = r.seats.filter((s) => !s.isEmpty || s.avatar != null || s.isHost).length;
      const totalSeats = r.micCount || 9;
      const seatAvatars = r.seats
        .filter((s) => s.avatar && s.avatar.trim().length > 0)
        .map((s) => s.avatar as string);

      // Extract real host user profile avatar
      const hostUser = (r.host as any) || (r.owner as any);
      const hostProfileAvatar =
        hostUser?.avatar ||
        hostUser?.image ||
        r.hostInfo?.avatar ||
        '';

      const hostDisplayName =
        hostUser?.fullName ||
        r.hostInfo?.name ||
        hostUser?.username ||
        r.hostInfo?.username ||
        'WinLive Host';

      const rawHostId =
        hostUser?._id?.toString() ||
        r.host?._id?.toString() ||
        r.host?.toString() ||
        r.owner?._id?.toString() ||
        r.owner?.toString() ||
        r.hostInfo?.displayId?.toString();

      const hostNumericUserId = hostUser?.userId || (r.hostInfo?.displayId ? Number(r.hostInfo.displayId) : undefined);

      // Check if host has explicitly set a custom room cover image
      const hasCustomCover = Boolean(
        (r.settings?.cover && r.settings.cover.trim().length > 0) ||
        (r.image && r.image.trim().length > 0 && !r.image.includes('unsplash.com'))
      );
      const customCover = (r.settings?.cover && r.settings.cover.trim().length > 0)
        ? r.settings.cover.trim()
        : ((r.image && r.image.trim().length > 0 && !r.image.includes('unsplash.com')) ? r.image.trim() : '');

      // If host set a custom room cover image, use it. Otherwise, by default use the host's profile avatar!
      const finalCoverImage = (hasCustomCover && customCover.length > 0)
        ? customCover
        : (hostProfileAvatar || '');

      return {
        id: r._id,
        roomId: r.roomId,
        hostId: rawHostId,
        owner: r.owner?._id?.toString() || r.owner?.toString() || rawHostId,
        userId: hostNumericUserId || rawHostId,
        name: hostDisplayName,
        hostName: hostDisplayName,
        username: hostUser?.username || r.hostInfo?.username || 'host',
        avatar: hostProfileAvatar,
        hostAvatar: hostProfileAvatar,
        hostInfo: {
          id: rawHostId,
          userId: hostNumericUserId,
          name: hostDisplayName,
          username: hostUser?.username || r.hostInfo?.username || 'host',
          avatar: hostProfileAvatar,
          level: hostUser?.level || r.hostInfo?.level || 1,
          country: r.country || 'Bangladesh',
        },
        title: r.title || `${hostDisplayName}'s Party Room 🎉`,
        tag: r.tag || r.category || 'Party',
        category: r.category || 'Party',
        country: r.country || 'Bangladesh',
        listeners: formatListenersCount(homeFeed ? r.viewerCount ?? 0 : r.viewerCount || 1),
        viewerCount: homeFeed ? r.viewerCount ?? 0 : r.viewerCount || 1,
        seats: `${occupiedSeats}/${totalSeats}`,
        occupiedSeats,
        seatCount: totalSeats,
        seatAvatars: seatAvatars.length > 0 ? seatAvatars : [hostProfileAvatar],
        // If custom cover exists, use it; otherwise by default host's profile image
        image: finalCoverImage,
        cover: customCover || hostProfileAvatar,
        customCover: hasCustomCover ? customCover : null,
        flameScore: hostBeanTotals.get(rawHostId || '') ?? 0,
        isLocked: r.isLocked || false,
        isFeatured: r.isFeatured || false,
        status: r.status || 'active',
        createdAt: r.createdAt,
      };
    });

    res.json({
      success: true,
      data: formattedRooms,
      count: formattedRooms.length,
    });
  } catch (error: any) {
    console.error('Error in getRoomList:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Admin: Create Voice Party Room
 */
/**
 * Join Private / Active Room by 6-digit Room Code (+ optional passcode)
 */
export const joinRoomByCode = async (req: any, res: Response): Promise<void> => {
  try {
    const rawCode = (req.body?.code ?? req.body?.roomId ?? '').toString().trim();
    const rawPasscode = (req.body?.passcode ?? req.body?.password ?? '').toString().trim();

    if (!rawCode) {
      res.status(400).json({ success: false, message: 'Room code is required' });
      return;
    }

    const room = await roomAccessQuery(rawCode);
    if (!room) {
      res.status(404).json({
        success: false,
        message: 'No active room found with this code',
      });
      return;
    }

    const { denial, grant } = await authorizeRoomEntry(room, await getRoomIdentity(req), undefined, rawPasscode);
    if (denial) {
      const { status, ...body } = denial;
      res.status(status).json({ success: false, ...body });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Room found',
      data: { ...await roomWithFlameScore(room), roomAccess: grant },
    });
  } catch (error: any) {
    console.error('Error in joinRoomByCode:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to join room' });
  }
};

export const createRoomAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, username, title, category, tag, country, micCount, image, isFeatured, flameScore, viewerCount } = req.body;

    const roomId = req.body.roomId || `${Math.floor(1000000 + Math.random() * 9000000)}`;

    let hostUser = await User.findOne({});
    const defaultHostId = hostUser ? hostUser._id : new mongoose.Types.ObjectId();

    const hostInfo = {
      name: name || 'WinLive Host',
      username: username || 'host',
      avatar: image || '',
      displayId: roomId,
      level: 5,
    };

    const countMics = Number(micCount) || 9;
    const initialSeats = generateSeats(countMics, { ...hostInfo, _id: defaultHostId });

    const newRoom = await Room.create({
      roomId,
      title: title || `${hostInfo.name}'s Party Room 🎉`,
      category: category || 'Party',
      tag: tag || category || 'Party',
      country: country || 'Bangladesh',
      host: defaultHostId,
      hostInfo,
      micCount: countMics,
      image: image || hostInfo.avatar,
      isFeatured: isFeatured === true || isFeatured === 'true',
      flameScore: Number(flameScore) || 15000,
      viewerCount: Number(viewerCount) || 1200,
      seats: initialSeats,
      status: 'active',
    });
    req.app.get('socketService')?.emitHomeFeedChanged('room-list');

    res.status(201).json({
      success: true,
      message: 'Room created successfully 🎉',
      data: await roomWithFlameScore(newRoom),
    });
  } catch (error: any) {
    console.error('Error in createRoomAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Admin: Update Voice Party Room
 */
export const updateRoomAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const updateData: any = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // If trying to set isFeatured to true, check the limit
    if (updateData.isFeatured === true || updateData.isFeatured === 'true') {
      // Count current featured rooms (excluding this one)
      const featuredCount = await Room.countDocuments({
        isFeatured: true,
        status: 'active',
        roomId: { $ne: roomId },
      });

      if (featuredCount >= 4) {
        res.status(400).json({
          success: false,
          message: 'Maximum 4 rooms can be featured at a time. Please unfeature another room first.',
        });
        return;
      }

      updateData.isFeatured = true;
    } else if (updateData.isFeatured === false || updateData.isFeatured === 'false') {
      updateData.isFeatured = false;
    }

    // Update host info if name or other fields change
    if (updateData.name && room.hostInfo) {
      room.hostInfo.name = updateData.name;
    }

    // Update other fields
    if (updateData.title) room.title = updateData.title;
    if (updateData.category) {
      room.category = updateData.category;
      room.tag = updateData.tag || updateData.category;
    }
    if (updateData.country) room.country = updateData.country;
    if (updateData.image) {
      room.image = updateData.image;
      if (room.hostInfo) {
        room.hostInfo.avatar = updateData.image;
      }
    }
    if (updateData.status) room.status = updateData.status;
    if (updateData.flameScore !== undefined) room.flameScore = Number(updateData.flameScore);
    if (updateData.viewerCount !== undefined) room.viewerCount = Number(updateData.viewerCount);
    if (updateData.isFeatured !== undefined) room.isFeatured = updateData.isFeatured;

    // Ensure owner is preserved (required field)
    if (!room.owner) {
      const defaultHost = await User.findOne({ isHost: true }) || await User.findOne({});
      if (defaultHost) {
        room.owner = defaultHost._id;
      } else {
        room.owner = new mongoose.Types.ObjectId();
      }
    }

    await room.save();
    req.app.get('socketService')?.emitHomeFeedChanged('room-list');

    res.json({
      success: true,
      message: 'Room updated successfully',
      data: await roomWithFlameScore(room),
    });
  } catch (error: any) {
    console.error('Error in updateRoomAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Admin: Delete Voice Party Room
 */
export const deleteRoomAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    const room = await Room.findOne({ $or: [{ roomId }, { _id: mongoose.isValidObjectId(roomId) ? roomId : null }] });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // If room has an owner, clear their hasActiveRoom status
    if (room.owner) {
      const owner = await User.findById(room.owner);
      if (owner) {
        owner.hasActiveRoom = false;
        owner.activeRoomId = null;
        await owner.save();
      }
    }

    await preserveRoomGiftHistory(room);
    await Room.deleteOne({ _id: room._id });
    req.app.get('socketService')?.emitHomeFeedChanged('room-list');

    res.json({
      success: true,
      message: 'Room deleted successfully',
    });
  } catch (error: any) {
    console.error('Error in deleteRoomAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get Room Background Music Playlist
 */
export const getRoomMusic = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    res.json({
      success: true,
      data: room.bgMusics || [],
    });
  } catch (error: any) {
    console.error('Error in getRoomMusic:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Upload / Save Music to Room Playlist
 */
export const uploadRoomMusic = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { title, artist, url, duration, fileName, size } = req.body;

    if (!title) {
      res.status(400).json({ success: false, message: 'Music title is required' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }
    if (!canManageRoom(room, await getRoomIdentity(req))) {
      res.status(403).json({ success: false, message: 'Only the room host or admin can edit the playlist' });
      return;
    }

    const newMusic = {
      id: `music-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      title: title.trim(),
      artist: artist ? artist.trim() : 'Local Music',
      url: url || '',
      duration: Number(duration) || 0,
      fileName: fileName || `${title}.mp3`,
      size: Number(size) || 0,
      uploadedBy: (req as any).user?.id || 'host',
      uploadedAt: new Date(),
    };

    if (!room.bgMusics) {
      room.bgMusics = [];
    }

    room.bgMusics.push(newMusic);
    await room.save();

    res.json({
      success: true,
      message: 'Music uploaded and saved successfully 🎵',
      data: newMusic,
      playlist: room.bgMusics,
    });
  } catch (error: any) {
    console.error('Error in uploadRoomMusic:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Delete Music from Room Playlist
 */
export const deleteRoomMusic = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId, musicId } = req.params;
    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }
    if (!canManageRoom(room, await getRoomIdentity(req))) {
      res.status(403).json({ success: false, message: 'Only the room host or admin can edit the playlist' });
      return;
    }

    if (room.bgMusics) {
      room.bgMusics = room.bgMusics.filter((m: any) => m.id !== musicId);
      await room.save();
    }

    res.json({
      success: true,
      message: 'Music removed from playlist',
      playlist: room.bgMusics || [],
    });
  } catch (error: any) {
    console.error('Error in deleteRoomMusic:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};



/**
 * Approve Mic Request - Owner approves user to join seat
 * POST /api/rooms/:roomId/mic-requests/approve
 */
export const approveMicRequest = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { userId, seatNumber } = req.body;
    const ownerId = req.user?.id || req.user?._id;
    const isAdminUser = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    if (!ownerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    if (!userId) {
      res.status(400).json({ success: false, message: 'userId is required' });
      return;
    }

    // Find room
    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Ensure seats array exists
    if (!room.seats || room.seats.length === 0) {
      room.seats = Array.from({ length: 4 }, (_, i) => ({
        seatNumber: i,
        label: i === 0 ? 'Host' : `Seat ${i}`,
        isHost: i === 0,
        userId: i === 0 ? (room.owner?.toString() || null) : null,
        name: i === 0 ? (room.hostInfo?.name || 'Host') : `Seat ${i}`,
        avatar: i === 0 ? room.hostInfo?.avatar : null,
        isEmpty: i !== 0,
        isMicOn: i === 0,
        isLocked: false,
        score: '0',
      }));
    }

    // Verify owner / room admin / platform admin strictly (removed `|| true` bypass)
    const isOwner =
      isAdminUser ||
      verifyRoomOwnership(room, ownerId) ||
      room.owner?.toString() === String(ownerId) ||
      room.host?.toString() === String(ownerId);
    const isRoomAdmin = room.roomAdmins?.some(
      (a) => a.userId === String(ownerId) || a.displayId === String(ownerId)
    );

    if (!isOwner && !isRoomAdmin) {
      res.status(403).json({ success: false, message: 'Only room host or admin can approve mic requests' });
      return;
    }

    // Find target seat (default to requested seat, or first empty non-host seat)
    const reqInfo = (room.speakRequests || []).find((r) => String(r.userId) === String(userId));
    if (!reqInfo || Date.now() - reqInfo.requestedAt.getTime() >= 60_000) {
      res.status(409).json({ success: false, message: 'This mic request has expired or was cancelled' });
      return;
    }
    if (room.blacklistedUsers?.some(user => String(user.userId) === String(userId))) {
      res.status(403).json({ success: false, message: 'This user is banned from the room' });
      return;
    }
    const targetSeat = Number(seatNumber) || Number((reqInfo as any)?.seatNumber) || 1;
    let seatIdx = room.seats.findIndex((s) => s.seatNumber === targetSeat && !s.isHost);
    if (seatIdx === -1 || !room.seats[seatIdx].isEmpty) {
      seatIdx = room.seats.findIndex((s) => s.isEmpty && !s.isHost);
    }

    if (seatIdx === -1) {
      res.status(409).json({ success: false, message: 'No mic seats are available' });
      return;
    }

    let uName = reqInfo.name;
    let uAvatar = reqInfo?.avatar;

    if (!uName) {
      try {
        const { User } = await import('../models/User');
        const userDoc = await User.findById(userId);
        if (userDoc) {
          uName = userDoc.fullName || userDoc.username;
          uAvatar = userDoc.avatar;
        }
      } catch (_) {}
    }

    let uFrame: string | null = null;
    let uGender: string | null = null;
    if (userId) {
      try {
        const isObjId = /^[a-f\d]{24}$/i.test(String(userId));
        const uDoc = isObjId
          ? await User.findById(userId).select('fullName username avatar equippedFrame gender').lean()
          : await User.findOne({ userId: String(userId) }).select('fullName username avatar equippedFrame gender').lean();
        if (uDoc) {
          uName = uName || (uDoc as any).fullName || (uDoc as any).username;
          uAvatar = uAvatar || (uDoc as any).avatar;
          uFrame = (uDoc as any).equippedFrame?.image || null;
          uGender = (uDoc as any).gender || null;
        }
      } catch (_) {}
    }

    const assignedSeat = seatIdx !== -1 ? room.seats[seatIdx].seatNumber : targetSeat;

    if (seatIdx !== -1) {
      room.seats[seatIdx].isEmpty = false;
      room.seats[seatIdx].userId = String(userId);
      room.seats[seatIdx].name = uName || 'Guest';
      room.seats[seatIdx].avatar = uAvatar || null;
      room.seats[seatIdx].avatarFrame = uFrame;
      room.seats[seatIdx].gender = uGender;
      room.seats[seatIdx].isMicOn = true;
      room.seats[seatIdx].isLocked = false;
      room.seats[seatIdx].joinedAt = new Date();
    }

    // Remove from speak requests
    room.speakRequests = (room.speakRequests || []).filter((r) => String(r.userId) !== String(userId));
    room.increment();
    await room.save();

    // Emit WebSocket event to user and room
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.emitMicApproved(roomId, String(userId), {
        userId: String(userId),
        name: uName || 'Guest',
        seatNumber: assignedSeat,
      });
      socketService.broadcastToRoom(roomId, 'seats-updated', {
        roomId,
        seats: room.seats,
      });
      socketService.broadcastToRoom(roomId, 'mic-requests-updated', {
        roomId,
        requests: room.speakRequests,
      });
    }

    // Send FCM notification to user safely
    try {
      const FCMService = (await import('../services/fcmService')).FCMService;
      FCMService.sendMicApprovedNotification(String(userId), assignedSeat, roomId);
    } catch (fcmErr) {
      console.warn('⚠️ FCM notification skipped:', fcmErr);
    }

    res.json({
      success: true,
      message: `Mic request approved for user ${userId}`,
      seatNumber: assignedSeat,
      userId: String(userId),
      seats: room.seats,
    });
  } catch (error: any) {
    console.error('Error in approveMicRequest:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Reject Mic Request - Owner rejects user's mic request
 * POST /api/rooms/:roomId/mic-requests/reject
 */
export const rejectMicRequest = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { userId, reason } = req.body;
    const ownerId = req.user?.id || req.user?._id;
    const isAdminUser = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    if (!ownerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    // Find room
    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Verify owner / room admin strictly (removed `|| true` bypass)
    const isOwner =
      isAdminUser ||
      verifyRoomOwnership(room, ownerId) ||
      room.owner?.toString() === String(ownerId) ||
      room.host?.toString() === String(ownerId);
    const isRoomAdmin = room.roomAdmins?.some(
      (a) => a.userId === String(ownerId) || a.displayId === String(ownerId)
    );
    if (!isOwner && !isRoomAdmin) {
      res.status(403).json({ success: false, message: 'Only room owner or admin can reject mic requests' });
      return;
    }

    // Remove from speak requests
    room.speakRequests = (room.speakRequests || []).filter((r) => String(r.userId) !== String(userId));
    await room.save();

    // Emit WebSocket event to user
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.emitMicRejected(roomId, String(userId), reason);
      socketService.broadcastToRoom(roomId, 'mic-requests-updated', {
        roomId,
        requests: room.speakRequests,
      });
    }

    // Send FCM notification to user safely
    try {
      const FCMService = (await import('../services/fcmService')).FCMService;
      FCMService.sendMicRejectedNotification(userId, reason, roomId);
    } catch (fcmErr) {
      console.warn('⚠️ FCM notification skipped:', fcmErr);
    }

    res.json({
      success: true,
      message: `Mic request rejected for user ${userId}`,
    });
  } catch (error: any) {
    console.error('Error in rejectMicRequest:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get all pending mic requests for a room
 * GET /api/rooms/:roomId/mic-requests
 */
export const cancelMicRequest = async (req: any, res: Response): Promise<void> => {
  const { roomId } = req.params;
  const userId = String(req.user.id);
  try {
    const room = await Room.findOneAndUpdate({ roomId, 'speakRequests.userId': userId }, {
      $pull: { speakRequests: { userId } },
      $inc: { __v: 1 },
    }, { new: true });
    if (room) {
      (global as any).socketService?.broadcastToRoom(roomId, 'mic-requests-updated', {
        roomId, requests: room.speakRequests,
      });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Error cancelling mic request:', error);
    res.status(500).json({ success: false, message: 'Could not cancel mic request' });
  }
};

export const getMicRequests = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    res.json({
      success: true,
      data: room.speakRequests || [],
      count: (room.speakRequests || []).length,
    });
  } catch (error: any) {
    console.error('Error in getMicRequests:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get whitelist for a room
 * GET /api/rooms/:roomId/whitelist
 */
export const getWhitelist = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    res.json({
      success: true,
      data: room.whitelistedUsers || [],
      count: (room.whitelistedUsers || []).length,
    });
  } catch (error: any) {
    console.error('Error in getWhitelist:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Add user to whitelist
 * POST /api/rooms/:roomId/whitelist/add
 */
export const addToWhitelist = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { userId, name, avatar } = req.body;
    const ownerId = req.user?.id;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Verify owner
    const isOwner = room.owner?.toString() === ownerId || room.host?.toString() === ownerId;
    if (!isOwner) {
      res.status(403).json({ success: false, message: 'Only room owner can manage whitelist' });
      return;
    }

    // Check if already whitelisted
    if (room.whitelistedUsers?.some((u) => u.userId === userId)) {
      res.status(400).json({ success: false, message: 'User already whitelisted' });
      return;
    }

    // Add to whitelist
    if (!room.whitelistedUsers) {
      room.whitelistedUsers = [];
    }
    room.whitelistedUsers.push({
      userId,
      name: name || `User_${userId}`,
      avatar: avatar || '',
      addedAt: new Date(),
    });
    await room.save();

    res.json({
      success: true,
      message: `User ${userId} added to whitelist`,
      data: room.whitelistedUsers,
    });
  } catch (error: any) {
    console.error('Error in addToWhitelist:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Remove user from whitelist
 * POST /api/rooms/:roomId/whitelist/remove
 */
export const removeFromWhitelist = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { userId } = req.body;
    const ownerId = req.user?.id;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Verify owner
    const isOwner = room.owner?.toString() === ownerId || room.host?.toString() === ownerId;
    if (!isOwner) {
      res.status(403).json({ success: false, message: 'Only room owner can manage whitelist' });
      return;
    }

    // Remove from whitelist
    room.whitelistedUsers = (room.whitelistedUsers || []).filter((u) => u.userId !== userId);
    await room.save();

    res.json({
      success: true,
      message: `User ${userId} removed from whitelist`,
      data: room.whitelistedUsers,
    });
  } catch (error: any) {
    console.error('Error in removeFromWhitelist:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get blacklist for a room
 * GET /api/rooms/:roomId/blacklist
 */
export const getBlacklist = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    res.json({
      success: true,
      data: room.blacklistedUsers || [],
      count: (room.blacklistedUsers || []).length,
    });
  } catch (error: any) {
    console.error('Error in getBlacklist:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Add user to blacklist
 * POST /api/rooms/:roomId/blacklist/add
 */
export const addToBlacklist = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { userId, name, avatar, reason } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Verify owner or room admin strictly from JWT
    const callerId = req.user?.id || req.user?._id;
    if (!callerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    const isOwner = verifyRoomOwnership(room, callerId) || room.owner?.toString() === callerId || room.host?.toString() === callerId || room.hostInfo?.displayId === callerId;
    const isRoomAdmin = room.roomAdmins?.some((a) => a.userId === callerId || a.userId === String(callerId));
    if (!isOwner && !isRoomAdmin) {
      res.status(403).json({ success: false, message: 'Only room owner or admin can manage blacklist' });
      return;
    }

    // Cannot ban the room owner
    if (room.owner?.toString() === userId || room.host?.toString() === userId || room.hostInfo?.displayId === userId) {
      res.status(400).json({ success: false, message: 'Cannot ban the room owner' });
      return;
    }

    // Check if already blacklisted
    if (room.blacklistedUsers?.some((u) => u.userId === userId)) {
      res.status(400).json({ success: false, message: 'User already blacklisted' });
      return;
    }

    // Add to blacklist
    if (!room.blacklistedUsers) {
      room.blacklistedUsers = [];
    }
    room.blacklistedUsers.push({
      userId,
      name: name || `User_${userId}`,
      avatar: avatar || '',
      reason: reason || '',
      addedAt: new Date(),
    });

    // Also remove from speak requests if exists
    room.speakRequests = room.speakRequests.filter((r) => r.userId !== userId);

    // If user is currently on a seat, kick them
    const seatWithUser = room.seats.find((s) => s.userId === userId);
    if (seatWithUser) {
      seatWithUser.userId = null;
      seatWithUser.name = 'Empty';
      seatWithUser.avatar = null;
      seatWithUser.isEmpty = true;
      seatWithUser.isMicOn = false;
    }

    await room.save();

    // Emit WebSocket event to user being kicked
    const socketService = (global as any).socketService;
    if (socketService) {
      await socketService.refreshRoomAdmission(roomId).catch((error: unknown) =>
        console.error('Error refreshing room access:', error));
    }

    res.json({
      success: true,
      message: `User ${userId} added to blacklist`,
      data: room.blacklistedUsers,
    });
  } catch (error: any) {
    console.error('Error in addToBlacklist:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Remove user from blacklist
 * POST /api/rooms/:roomId/blacklist/remove
 */
export const removeFromBlacklist = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { userId } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Verify owner or room admin strictly from JWT
    const callerId = req.user?.id || req.user?._id;
    if (!callerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    const isOwner = verifyRoomOwnership(room, callerId) || room.owner?.toString() === callerId || room.host?.toString() === callerId || room.hostInfo?.displayId === callerId;
    const isRoomAdmin = room.roomAdmins?.some((a) => a.userId === callerId || a.userId === String(callerId));
    if (!isOwner && !isRoomAdmin) {
      res.status(403).json({ success: false, message: 'Only room owner or admin can manage blacklist' });
      return;
    }

    // Cannot ban the room owner
    if (room.owner?.toString() === userId || room.host?.toString() === userId || room.hostInfo?.displayId === userId) {
      res.status(400).json({ success: false, message: 'Cannot ban the room owner' });
      return;
    }

    // Remove from blacklist
    room.blacklistedUsers = (room.blacklistedUsers || []).filter((u) => u.userId !== userId);
    await room.save();

    res.json({
      success: true,
      message: `User ${userId} removed from blacklist`,
      data: room.blacklistedUsers,
    });
  } catch (error: any) {
    console.error('Error in removeFromBlacklist:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Set user as room admin (Owner only)
 * POST /api/rooms/:roomId/admins/add
 */
export const addRoomAdmin = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { targetUserId, name, avatar } = req.body;
    const callerId = req.user?.id || req.user?._id;
    if (!callerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    const isOwner = verifyRoomOwnership(room, callerId) || room.owner?.toString() === callerId || room.host?.toString() === callerId || room.hostInfo?.displayId === callerId;
    if (!isOwner) {
      res.status(403).json({ success: false, message: 'Only room owner can set room admins' });
      return;
    }

    if (!room.roomAdmins) {
      room.roomAdmins = [];
    }

    if (room.roomAdmins.length >= 2) {
      res.status(400).json({ success: false, message: 'Admin limit reached! Maximum 2 admins allowed.' });
      return;
    }

    // Look up user info from DB if possible
    let resolvedUserId = String(targetUserId);
    let resolvedDisplayId: string | undefined;
    let adminName = name;
    let adminAvatar = avatar;
    let adminFrame: string | undefined;
    let adminGender: string | undefined;
    try {
      const cleanQuery = String(targetUserId).trim();
      const numericId = Number(cleanQuery);
      const u = await User.findOne({
        $or: [
          ...(mongoose.Types.ObjectId.isValid(cleanQuery) ? [{ _id: cleanQuery }] : []),
          ...(!isNaN(numericId) && cleanQuery !== '' ? [{ userId: numericId }] : []),
          { username: { $regex: new RegExp(`^${cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
        ],
      }).select('fullName username avatar equippedFrame gender userId');
      if (u) {
        resolvedUserId = String(u._id);
        resolvedDisplayId = u.userId ? String(u.userId) : undefined;
        adminName = u.fullName || u.username || name;
        adminAvatar = u.avatar || avatar;
        adminFrame = u.equippedFrame?.image || undefined;
        adminGender = u.gender || undefined;
      }
    } catch (_) {}

    if (room.roomAdmins.some((a) => a.userId === resolvedUserId || a.userId === String(targetUserId) || (resolvedDisplayId && a.displayId === resolvedDisplayId))) {
      res.status(400).json({ success: false, message: 'User is already a room admin' });
      return;
    }

    room.roomAdmins.push({
      userId: resolvedUserId,
      displayId: resolvedDisplayId,
      name: adminName || `Admin_${targetUserId}`,
      avatar: adminAvatar || undefined,
      avatarFrame: adminFrame,
      gender: adminGender,
      addedAt: new Date(),
    });

    await room.save();

    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'room-admins-updated', {
        roomId,
        admins: room.roomAdmins,
      });
    }

    res.json({
      success: true,
      message: 'Room admin assigned successfully',
      data: room.roomAdmins,
    });
  } catch (error: any) {
    console.error('Error in addRoomAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Remove room admin (Owner only)
 * POST /api/rooms/:roomId/admins/remove
 */
export const removeRoomAdmin = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { targetUserId } = req.body;
    const callerId = req.user?.id || req.user?._id;
    if (!callerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    const isOwner = verifyRoomOwnership(room, callerId) || room.owner?.toString() === callerId || room.host?.toString() === callerId || room.hostInfo?.displayId === callerId;
    if (!isOwner) {
      res.status(403).json({ success: false, message: 'Only room owner can remove room admins' });
      return;
    }

    room.roomAdmins = (room.roomAdmins || []).filter(
      (a) => a.userId !== String(targetUserId) && a.displayId !== String(targetUserId)
    );
    if (!room.roomAdmins.some(admin => admin.userId === room.delegatedRoomAdminId)) {
      room.delegatedRoomAdminId = undefined;
    }
    await room.save();

    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'room-admins-updated', {
        roomId,
        admins: room.roomAdmins,
      });
    }

    res.json({
      success: true,
      message: 'Room admin removed successfully',
      data: room.roomAdmins,
    });
  } catch (error: any) {
    console.error('Error in removeRoomAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get room admins
 * GET /api/rooms/:roomId/admins
 */
export const getRoomAdmins = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const room = await Room.findOne({ roomId }).select('roomAdmins owner host');
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }
    res.json({
      success: true,
      data: room.roomAdmins || [],
    });
  } catch (error: any) {
    console.error('Error in getRoomAdmins:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Kick user out of room (Owner or Room Admin)
 * POST /api/rooms/:roomId/kick
 */
export const kickUserFromRoom = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { targetUserId, reason } = req.body;
    const callerId = req.user?.id || req.user?._id;
    if (!callerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    const isOwner = verifyRoomOwnership(room, callerId) || room.owner?.toString() === callerId || room.host?.toString() === callerId || room.hostInfo?.displayId === callerId;
    const isRoomAdmin = room.roomAdmins?.some(
      (a) =>
        a.userId === callerId ||
        a.userId === String(callerId) ||
        a.displayId === callerId ||
        a.displayId === String(callerId)
    );
    if (!isOwner && !isRoomAdmin) {
      res.status(403).json({ success: false, message: 'Only room owner or admin can kick users' });
      return;
    }

    // Resolve target user so we match both Mongo _id and numeric userId
    const rawTargetId = String(targetUserId || '').trim();
    const cleanTargetId = rawTargetId.replace(/^user_/, '');
    let targetUserDoc: any = null;
    if (mongoose.Types.ObjectId.isValid(cleanTargetId)) {
      targetUserDoc = await User.findById(cleanTargetId).select('_id userId username').lean();
    }
    if (!targetUserDoc && /^\d+$/.test(cleanTargetId)) {
      targetUserDoc = await User.findOne({ userId: Number(cleanTargetId) }).select('_id userId username').lean();
    }
    if (!targetUserDoc && cleanTargetId) {
      targetUserDoc = await User.findOne({ username: cleanTargetId }).select('_id userId username').lean();
    }

    const targetIdSet = new Set<string>(
      [
        rawTargetId,
        cleanTargetId,
        targetUserDoc?._id?.toString(),
        targetUserDoc?.userId?.toString(),
      ].filter((v): v is string => Boolean(v))
    );

    // Cannot kick the owner
    if (
      targetIdSet.has(room.owner?.toString() || '') ||
      targetIdSet.has(room.host?.toString() || '') ||
      targetIdSet.has(room.hostInfo?.displayId || '')
    ) {
      res.status(400).json({ success: false, message: 'Cannot kick the room owner' });
      return;
    }

    // Remove from viewers
    room.viewers = (room.viewers || []).filter((v) => !targetIdSet.has(String(v)));
    room.viewerCount = Math.max(room.viewers.length, 1);

    // If on a seat, free the seat
    let seatFreed = false;
    if (room.seats) {
      room.seats.forEach((seat) => {
        if (seat.userId && targetIdSet.has(String(seat.userId))) {
          seat.userId = null;
          seat.name = 'Empty';
          seat.avatar = null;
          seat.isEmpty = true;
          seat.isMicOn = false;
          seatFreed = true;
        }
      });
    }

    await room.save();

    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.emitUserKicked(
        roomId,
        rawTargetId,
        reason || 'Kicked from room by admin',
        Array.from(targetIdSet)
      );
      socketService.broadcastToRoom(roomId, 'user-left', {
        roomId,
        userId: rawTargetId,
        viewerCount: room.viewerCount,
      });
      if (seatFreed) {
        socketService.broadcastToRoom(roomId, 'seats-updated', {
          roomId,
          seats: room.seats,
        });
      }
    }

    res.json({
      success: true,
      message: `User ${targetUserId} kicked from room`,
    });
  } catch (error: any) {
    console.error('Error in kickUserFromRoom:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Report a user in room
 * POST /api/rooms/:roomId/report
 */
export const reportUserInRoom = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const reporterId = req.user.id;
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    if (!reason || reason.length > 120 || description.length > 1000) {
      res.status(400).json({ success: false, message: 'Enter a reason and up to 1,000 characters of detail' });
      return;
    }
    const room = await Room.findOne({ roomId }).select('title image').lean();
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }
    const targetId = String(req.body.reportedUserId || '').trim();
    const target = targetId ? (
      mongoose.Types.ObjectId.isValid(targetId)
        ? await User.findById(targetId).select('fullName username avatar').lean()
        : /^\d+$/.test(targetId) ? await User.findOne({ userId: Number(targetId) }).select('fullName username avatar').lean() : null
    ) : null;
    if (targetId && !target) {
      res.status(404).json({ success: false, message: 'Reported user not found' });
      return;
    }
    const reporter = await User.findById(reporterId).select('fullName username').lean();
    const report = await Report.create({
      reportType: target ? 'user' : 'room',
      reportedId: String(target?._id ?? room._id),
      reportedName: target?.fullName || target?.username || room.title,
      reportedAvatar: target?.avatar || room.image,
      reportedContent: room.title,
      reporterId,
      reporterName: reporter?.fullName || reporter?.username,
      reason,
      description,
    });
    res.status(201).json({ success: true, data: { reportId: String(report._id) } });
  } catch (error) {
    console.error('Error saving room report:', error);
    res.status(500).json({ success: false, message: 'Could not submit the report' });
  }
};

/**
 * Get room viewers, speakers, and admin details
 */
export const getRoomViewers = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const room = await Room.findOne({ roomId });

    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // 1. Gather all viewer IDs from room.viewers, live active socket viewers, seated users and host
    const rawViewerIds = [...(room.viewers || [])];

    const socketService = (global as any).socketService;
    if (socketService) {
      const liveSocketViewers = socketService.getRoomActiveViewers(roomId) || [];
      liveSocketViewers.forEach((v: any) => {
        const vId = v.userId ? String(v.userId) : null;
        if (vId && !rawViewerIds.includes(vId)) {
          rawViewerIds.push(vId);
        }
      });
    }

    if (room.seats) {
      room.seats.forEach((seat) => {
        if (seat.userId && !seat.isEmpty) {
          const sId = seat.userId.toString();
          if (!rawViewerIds.includes(sId)) {
            rawViewerIds.push(sId);
          }
        }
      });
    }
    // Note: Do NOT forcibly push room.owner here. Host will only be in rawViewerIds if active in viewers or seated.

    // 2. Fetch users from DB for objectIds or numeric userIds (including roomAdmins)
    const adminUserIds = (room.roomAdmins || []).map((a) => a.userId).filter(Boolean);
    const allQueryIds = Array.from(new Set([...rawViewerIds, ...adminUserIds]));
    const objectIds = allQueryIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    const numericUserIds = allQueryIds.map((id) => Number(id)).filter((id) => !isNaN(id) && id > 0);

    const users = await User.find({
      $or: [
        { _id: { $in: objectIds } },
        { userId: { $in: numericUserIds } },
      ],
    }).select('_id userId username fullName avatar level gender country vipStatus verificationStatus isVerifiedHost equippedFrame equippedSpecialBadge');

    const userMap = new Map<string, any>();
    users.forEach((u) => {
      userMap.set(u._id.toString(), u);
      if (u.userId) {
        userMap.set(u.userId.toString(), u);
      }
    });

    // 3. Build formatted online viewers list
    const viewersList: any[] = [];
    const seenIds = new Set<string>();

    // Helper to get seat info
    const getSeatForUser = (uid: string) => {
      if (!room.seats) return null;
      return room.seats.find((s) => s.userId && s.userId.toString() === uid && !s.isEmpty);
    };

    // First add owner/host if available
    let hostUser: any = null;
    if (room.owner) {
      hostUser = userMap.get(room.owner.toString()) || (await User.findById(room.owner).select('_id userId username fullName avatar level gender country vipStatus verificationStatus equippedFrame equippedSpecialBadge'));
    }

    rawViewerIds.forEach((rawId, index) => {
      if (seenIds.has(rawId)) return;
      seenIds.add(rawId);

      const dbUser = userMap.get(rawId);
      const isHost = (room.owner && room.owner.toString() === rawId) || (room.host && room.host.toString() === rawId) || (hostUser && hostUser.userId && hostUser.userId.toString() === rawId);
      const isRoomAdmin = !!(room.roomAdmins && room.roomAdmins.some((a) => a.userId === rawId || (dbUser && (a.userId === dbUser._id.toString() || a.userId === String(dbUser.userId)))));
      const isBanned = !!room.blacklistedUsers?.some(b =>
        b.userId === rawId ||
        (dbUser && (b.userId === String(dbUser._id) || b.userId === String(dbUser.userId))));
      const seat = getSeatForUser(rawId);

      if (dbUser) {
        viewersList.push({
          _id: dbUser._id,
          userId: dbUser.userId || dbUser._id,
          id: dbUser._id,
          username: dbUser.username,
          fullName: dbUser.fullName || dbUser.username,
          name: dbUser.fullName || dbUser.username,
          avatar: dbUser.avatar || (isHost ? room.hostInfo?.avatar : null),
          frameUrl: dbUser.equippedFrame?.image || null,
          equippedFrame: dbUser.equippedFrame || null,
          specialBadgeUrl: dbUser.equippedSpecialBadge?.image || null,
          equippedSpecialBadge: dbUser.equippedSpecialBadge || null,
          level: dbUser.level || 1,
          gender: dbUser.gender || 'Female',
          country: dbUser.country || 'Global',
          vipStatus: dbUser.vipStatus || 'none',
          isVip: dbUser.vipStatus && dbUser.vipStatus !== 'none',
          isHost: !!isHost,
          isRoomAdmin: isRoomAdmin,
          isBanned: isBanned,
          isSpeaker: !!seat,
          seatNumber: seat ? seat.seatNumber : null,
          isVerified: dbUser.verificationStatus === 'verified' || dbUser.isVerifiedHost === true,
        });
      } else {
        // Guest user fallback
        viewersList.push({
          _id: rawId,
          userId: rawId,
          id: rawId,
          username: rawId.startsWith('guest_') ? `Guest ${index + 1}` : `User ${rawId.slice(-4)}`,
          fullName: rawId.startsWith('guest_') ? `Guest ${index + 1}` : `User ${rawId.slice(-4)}`,
          name: rawId.startsWith('guest_') ? `Guest ${index + 1}` : `User ${rawId.slice(-4)}`,
          avatar: null,
          level: 1,
          gender: 'Male',
          country: 'Global',
          vipStatus: 'none',
          isVip: false,
          isHost: !!isHost,
          isRoomAdmin: isRoomAdmin,
          isBanned: isBanned,
          isSpeaker: !!seat,
          seatNumber: seat ? seat.seatNumber : null,
          isVerified: false,
        });
      }
    });

    // 4. Build speakers list (Only users who are actually sitting in a seat right now; exclude empty seats even for host)
    const speakersList: any[] = [];
    if (room.seats) {
      room.seats.forEach((seat) => {
        if (!seat.isEmpty && seat.userId && seat.userId.toString().trim().length > 0 && seat.userId.toString() !== 'seat_0') {
          const sUid = seat.userId ? seat.userId.toString() : '';
          const dbUser = sUid ? userMap.get(sUid) : null;
          const isRoomAdmin = !!(room.roomAdmins && room.roomAdmins.some((a) => a.userId === sUid || (dbUser && (a.userId === dbUser._id.toString() || a.userId === String(dbUser.userId)))));
          const isBanned = !!(room.blacklistedUsers && room.blacklistedUsers.some((b) => b.userId === sUid));
          speakersList.push({
            _id: dbUser ? dbUser._id : (sUid || `seat_${seat.seatNumber}`),
            userId: dbUser ? (dbUser.userId || dbUser._id) : (sUid || `seat_${seat.seatNumber}`),
            id: dbUser ? dbUser._id : sUid,
            name: seat.name || (dbUser ? (dbUser.fullName || dbUser.username) : 'Speaker'),
            username: dbUser ? dbUser.username : (seat.name || 'Speaker'),
            fullName: dbUser ? (dbUser.fullName || dbUser.username) : (seat.name || 'Speaker'),
            avatar: seat.avatar || (dbUser ? (dbUser.avatar || dbUser.image) : null) || null,
            frameUrl: dbUser?.equippedFrame?.image || null,
            equippedFrame: dbUser?.equippedFrame || null,
            specialBadgeUrl: dbUser?.equippedSpecialBadge?.image || null,
            equippedSpecialBadge: dbUser?.equippedSpecialBadge || null,
            level: dbUser ? (dbUser.level || 1) : 12,
            gender: dbUser ? (dbUser.gender || 'Female') : 'Female',
            country: dbUser ? (dbUser.country || 'Global') : 'Global',
            vipStatus: dbUser ? dbUser.vipStatus : (seat.isHost ? 'gold' : 'none'),
            isHost: seat.isHost || false,
            isRoomAdmin: isRoomAdmin,
            isBanned: isBanned,
            seatNumber: seat.seatNumber,
            isMicOn: seat.isMicOn || false,
            isVerified: dbUser ? (dbUser.verificationStatus === 'verified') : true,
            isVip: seat.isHost || (dbUser && dbUser.vipStatus && dbUser.vipStatus !== 'none'),
          });
        }
      });
    }

    // 5. Build Room Admins List
    const populatedRoomAdmins: any[] = [];
    if (room.roomAdmins && room.roomAdmins.length > 0) {
      room.roomAdmins.forEach((adminEntry) => {
        const uId = adminEntry.userId;
        const dbUser = userMap.get(uId);
        populatedRoomAdmins.push({
          _id: dbUser ? dbUser._id : uId,
          userId: dbUser ? (dbUser.userId || dbUser._id) : uId,
          id: dbUser ? dbUser._id : uId,
          name: dbUser ? (dbUser.fullName || dbUser.username) : adminEntry.name,
          username: dbUser ? dbUser.username : adminEntry.name,
          fullName: dbUser ? (dbUser.fullName || dbUser.username) : adminEntry.name,
          avatar: dbUser?.avatar || adminEntry.avatar || null,
          level: dbUser ? (dbUser.level || 1) : 1,
          gender: dbUser ? (dbUser.gender || 'Female') : 'Female',
          country: dbUser ? (dbUser.country || 'Global') : 'Global',
          vipStatus: dbUser ? dbUser.vipStatus : 'none',
          isVerified: dbUser ? (dbUser.verificationStatus === 'verified' || dbUser.isVerifiedHost === true) : false,
          isRoomAdmin: true,
          addedAt: adminEntry.addedAt,
        });
      });
    }

    // 6. Admin data
    const adminData = {
      _id: hostUser ? hostUser._id : (room.owner || room.host),
      userId: hostUser ? (hostUser.userId || hostUser._id) : (room.hostInfo?.displayId || room.owner),
      id: hostUser ? hostUser._id : room.owner,
      name: hostUser ? (hostUser.fullName || hostUser.username) : (room.hostInfo?.name || 'Room Admin'),
      username: hostUser ? hostUser.username : (room.hostInfo?.username || 'admin'),
      avatar: hostUser?.avatar || room.hostInfo?.avatar || room.image,
      level: hostUser?.level || room.hostInfo?.level || 1,
      gender: hostUser?.gender || 'Female',
      country: hostUser?.country || 'Global',
      vipStatus: hostUser?.vipStatus || 'gold',
      flameScore: await getRoomHostLifetimeBeans(room),
      viewerCount: Math.max(room.viewerCount || 0, viewersList.length),
      seatsCount: room.seats ? room.seats.length : 8,
      admins: populatedRoomAdmins,
    };

    res.json({
      success: true,
      data: {
        totalCount: Math.max(room.viewerCount || 0, viewersList.length),
        viewers: viewersList,
        speakers: speakersList,
        admin: adminData,
        admins: populatedRoomAdmins,
      },
    });
  } catch (error: any) {
    console.error('Error in getRoomViewers:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Send / Drop a Lucky Red Packet (Coin Treasure Box) into a room
 */
export const sendRedPacket = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const userId = String(req.user.id);
    const coins = Number(req.body.totalCoins);
    const count = Number(req.body.totalPackets);
    const blessing = typeof req.body.blessing === 'string' ? req.body.blessing.trim() : '';
    const delaySeconds = req.body.delaySeconds ?? 0;
    const requestId = roomPaymentRequestId(req.body.requestId);
    if (!Number.isSafeInteger(coins) || !Number.isSafeInteger(count) || count < 1 || coins < count) {
      throw new RoomActionError(400, 'Each packet needs at least one coin');
    }
    if ([...blessing].length > 50 || ![0, 30, 60, 120].includes(delaySeconds)) {
      throw new RoomActionError(400, 'Choose a valid delay and a blessing of up to 50 characters');
    }

    const { result, replayed } = await commitRoomPayment(
      ['pocket-drop', roomId, userId, requestId],
      blessing || delaySeconds ? [coins, count, blessing, delaySeconds] : [coins, count],
      async session => {
        const settings = await Setting.findOne()
          .select('luckyPocketMinCoins luckyPocketMinPeople').session(session).lean();
        const minimumCoins = settings?.luckyPocketMinCoins ?? 5000;
        const minimumPeople = settings?.luckyPocketMinPeople ?? 1;
        if (coins < minimumCoins) {
          throw new RoomActionError(400, `Lucky Pocket needs at least ${minimumCoins.toLocaleString('en-US')} coins`);
        }
        if (count < minimumPeople) {
          throw new RoomActionError(400, `Lucky Pocket needs at least ${minimumPeople} people`);
        }
        const room = await Room.findOne({ roomId }).session(session);
        if (!room) throw new RoomActionError(404, 'Room not found');
        const sender = await User.findOneAndUpdate(
          { _id: userId, coins: { $gte: coins } },
          { $inc: { coins: -coins } },
          { new: true, session },
        );
        if (!sender) throw new RoomActionError(400, 'Insufficient coins in wallet');

        const now = new Date();
        const claimableAt = new Date(now.getTime() + delaySeconds * 1000);
        const packet = {
          id: randomUUID(),
          senderId: userId,
          senderName: sender.fullName || sender.username,
          senderAvatar: sender.avatar,
          totalCoins: coins,
          remainingCoins: coins,
          totalPackets: count,
          remainingPackets: count,
          claimedUsers: [],
          ...(blessing ? { blessing } : {}),
          ...(delaySeconds ? { claimableAt } : {}),
          expiresAt: new Date(claimableAt.getTime() + 5 * 60_000),
          createdAt: now,
        };
        room.redPackets ??= [];
        room.redPackets.push(packet);
        await room.save({ session });
        await new WalletTransaction({
          userId: sender._id, userName: sender.username, userNumericId: String(sender.userId),
          walletType: 'coin', transactionType: 'red_packet_send', title: 'Dropped a Lucky Pocket',
          amount: coins, isPositive: false, balanceBefore: sender.coins + coins,
          balanceAfter: sender.coins, status: 'completed', referenceId: packet.id,
          metadata: { roomId },
        }).save({ session });
        return {
          packet,
          senderCoins: sender.coins,
          isLocked: Boolean(room.isLocked),
          roomTitle: room.title,
          hostName: room.hostInfo?.name || packet.senderName,
          hostAvatar: room.hostInfo?.avatar || packet.senderAvatar,
          roomCategory: room.category,
        };
      }
    );
    if (!replayed) {
      const socketService = (global as any).socketService;
      const payload = {
        packet: {
          ...result.packet,
          originRoomId: roomId,
          roomTitle: result.roomTitle,
          hostName: result.hostName,
          hostAvatar: result.hostAvatar,
          roomCategory: result.roomCategory,
        },
        roomId,
        originRoomId: roomId,
        roomTitle: result.roomTitle,
        hostName: result.hostName,
        hostAvatar: result.hostAvatar,
        roomCategory: result.roomCategory,
        timestamp: new Date(),
      };
      if (result.isLocked) {
        socketService?.broadcastToRoom(roomId, 'red-packet-dropped', payload);
      } else {
        socketService?.getIO()?.emit('red-packet-dropped', payload);
      }
    }
    res.json({
      success: true,
      data: {
        ...result.packet,
        originRoomId: roomId,
        roomTitle: result.roomTitle,
        hostName: result.hostName,
        senderCoins: result.senderCoins,
      },
    });
  } catch (error) {
    sendRoomPaymentError(res, error);
  }
};

export const getActiveGlobalRedPackets = async (_req: Request, res: Response): Promise<void> => {
  try {
    const now = new Date();
    const rooms = await Room.find({
      status: 'active',
      isLocked: { $ne: true },
      redPackets: {
        $elemMatch: {
          remainingPackets: { $gt: 0 },
          expiresAt: { $gt: now },
        },
      },
    })
      .select('roomId title category hostInfo redPackets')
      .lean();

    const packets: any[] = [];
    for (const room of rooms) {
      for (const p of room.redPackets ?? []) {
        if ((p.remainingPackets ?? 0) > 0 && p.expiresAt && new Date(p.expiresAt) > now) {
          packets.push({
            id: p.id,
            originRoomId: room.roomId,
            roomId: room.roomId,
            roomTitle: room.title,
            hostName: room.hostInfo?.name || p.senderName,
            hostAvatar: room.hostInfo?.avatar || p.senderAvatar,
            roomCategory: room.category,
            senderId: p.senderId,
            senderName: p.senderName,
            senderAvatar: p.senderAvatar,
            totalCoins: p.totalCoins,
            totalPackets: p.totalPackets,
            remainingPackets: p.remainingPackets,
            blessing: p.blessing,
            claimableAt: p.claimableAt,
            expiresAt: p.expiresAt,
            createdAt: p.createdAt,
          });
        }
      }
    }
    packets.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ success: true, data: packets });
  } catch (error: any) {
    console.error('Error fetching active global red packets:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const claimRedPacket = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId, packetId } = req.params;
    const userId = String(req.user.id);
    const { result, replayed } = await commitRoomPayment(
      ['pocket-claim', roomId, packetId, userId], null, async session => {
        const room = await Room.findOne({ roomId }).session(session);
        const packet = room?.redPackets?.find(item => item.id === packetId);
        if (!room || !packet) throw new RoomActionError(404, 'Lucky Pocket not found');

        // Older packets have claim records but no payment receipt.
        const prior = packet.claimedUsers.find(claim => claim.userId === userId);
        if (prior) {
          const user = await User.findById(userId).select('coins').session(session).lean();
          return {
            coinsWon: prior.coins, newCoinsBalance: user?.coins,
            remainingPackets: packet.remainingPackets, remainingCoins: packet.remainingCoins,
            userName: prior.userName, alreadyClaimed: true,
          };
        }
        if (!packet.expiresAt || packet.expiresAt <= new Date()) {
          throw new RoomActionError(410, 'Lucky Pocket has expired');
        }
        if (packet.claimableAt && packet.claimableAt > new Date()) {
          throw new RoomActionError(409, 'This Lucky Pocket is not open yet');
        }
        if (packet.remainingPackets <= 0 || packet.remainingCoins < packet.remainingPackets) {
          throw new RoomActionError(409, 'No Lucky Pocket shares are available');
        }
        const maxShare = Math.min(
          packet.remainingCoins - packet.remainingPackets + 1,
          Math.floor(packet.remainingCoins / packet.remainingPackets * 2),
        );
        const coinsWon = packet.remainingPackets === 1
          ? packet.remainingCoins
          : Math.floor(Math.random() * maxShare) + 1;
        const claimant = await User.findByIdAndUpdate(
          userId, { $inc: { coins: coinsWon } }, { new: true, session },
        );
        if (!claimant) throw new RoomActionError(404, 'Claimant account not found');

        const userName = claimant.fullName || claimant.username;
        packet.remainingCoins -= coinsWon;
        packet.remainingPackets--;
        packet.claimedUsers.push({
          userId, userName, avatar: claimant.avatar, coins: coinsWon, claimedAt: new Date(),
        });
        await room.save({ session });
        await new WalletTransaction({
          userId: claimant._id, userName: claimant.username, userNumericId: String(claimant.userId),
          walletType: 'coin', transactionType: 'red_packet_claim', title: 'Claimed a Lucky Pocket',
          amount: coinsWon, isPositive: true, balanceBefore: claimant.coins - coinsWon,
          balanceAfter: claimant.coins, status: 'completed', referenceId: packetId,
          metadata: { roomId },
        }).save({ session });
        return {
          coinsWon, newCoinsBalance: claimant.coins, userName,
          remainingPackets: packet.remainingPackets, remainingCoins: packet.remainingCoins,
          alreadyClaimed: false, isLocked: Boolean(room.isLocked),
        };
      }
    );
    if (!replayed && !result.alreadyClaimed) {
      const socketService = (global as any).socketService;
      const claimPayload = {
        roomId, originRoomId: roomId, packetId, userId, userName: result.userName,
        coinsWon: result.coinsWon, remainingPackets: result.remainingPackets, timestamp: new Date(),
      };
      if (result.isLocked) {
        socketService?.broadcastToRoom(roomId, 'red-packet-claimed', claimPayload);
      } else {
        socketService?.getIO()?.emit('red-packet-claimed', claimPayload);
      }
    }
    const { userName: _userName, isLocked: _isLocked, ...data } = result;
    res.json({ success: true, data: { ...data, originRoomId: roomId, alreadyClaimed: replayed || result.alreadyClaimed } });
  } catch (error) {
    sendRoomPaymentError(res, error);
  }
};

function sendRoomPaymentError(res: Response, error: unknown) {
  if (error instanceof RoomActionError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  console.error('Room payment failed:', error);
  res.status(500).json({ success: false, message: 'Could not complete the room payment' });
}

/**
 * Clear all chat messages in a room (Owner or Room Admin)
 * POST /api/rooms/:roomId/clear-chat
 */
export const clearRoomChat = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const callerId = req.user?.id || req.user?._id;
    if (!callerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    const isOwner = verifyRoomOwnership(room, callerId);
    const isRoomAdmin = room.roomAdmins?.some(
      (a) =>
        a.userId === callerId ||
        a.userId === String(callerId) ||
        a.displayId === callerId ||
        a.displayId === String(callerId)
    );
    if (!isOwner && !isRoomAdmin) {
      res.status(403).json({ success: false, message: 'Only room owner or admin can clear chat' });
      return;
    }

    const clearedAt = new Date();
    room.messages = [];
    room.chatClearedAt = clearedAt;
    await room.save();

    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'chat-cleared', {
        roomId,
        clearedBy: callerId,
        timestamp: clearedAt.toISOString(),
        clearedAt: clearedAt.toISOString(),
      });
    }

    res.json({ success: true, message: 'Room chat cleared', clearedAt: clearedAt.toISOString() });
  } catch (error: any) {
    console.error('Error in clearRoomChat:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};


import { Request, Response } from 'express';
import { Room, IRoom, ISeat, IRoomMessage } from '../models/Room';
import { User } from '../models/User';
import { Admin } from '../models/Admin';
import { WalletTransaction } from '../models/WalletTransaction';
import { Gift } from '../models/Gift';
import { SalaryTier } from '../models/SalaryTier';
import { Agency } from '../models/Agency';
import { BD } from '../models/BD';
import { BDM } from '../models/BDM';
import { verifyAccessToken } from '../utils/jwt';
import { calculateLevelFromExp } from '../utils/levelHelper';
import mongoose from 'mongoose';
import { isCloudinaryConfigured, uploadToCloudinary } from '../config/cloudinary';
import { getImageUrl } from '../middleware/uploadMiddleware';
import { recordHostWorkMinutes } from '../utils/hostWorkTracker';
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

// Helper to get or auto-create room safely
const getOrCreateRoom = async (roomId: string, userFallback?: any): Promise<IRoom> => {
  let room = await Room.findOne({ roomId });

  if (!room) {
    let hostUser = await User.findOne({ isHost: true });
    if (!hostUser) {
      hostUser = await User.findOne({});
    }

    const hostId = hostUser ? hostUser._id : new mongoose.Types.ObjectId();
    const hostInfo = {
      name: userFallback?.name || userFallback?.userName || hostUser?.fullName || hostUser?.username || 'Host',
      username: userFallback?.username || hostUser?.username || 'host_live',
      avatar: userFallback?.avatar || userFallback?.userAvatar || hostUser?.avatar || '',
      avatarFrame: userFallback?.avatarFrame || userFallback?.equippedFrame?.image || hostUser?.equippedFrame?.image || '',
      gender: userFallback?.gender || hostUser?.gender || '',
      displayId: userFallback?.displayId || hostUser?.userId?.toString() || roomId,
      level: hostUser?.level || 1,
    };

    const initialSeats = generateSeats(7, { ...hostInfo, _id: hostId });

    try {
      room = await Room.create({
        roomId: roomId || '99955378',
        title: `${hostInfo.name}'s Party Room 🎉`,
        category: 'Party',
        host: hostId,
        owner: hostId,
        hostInfo,
        micCount: 7,
        isLocked: false,
        seats: initialSeats,
        viewerCount: 1,
        flameScore: 0,
        announcements: 'Welcome everyone! Let\'s chat, make friends and enjoy together! 🎙️✨',
        topFans: [],
        bgMusics: [],
        messages: [],
      });
    } catch (createErr: any) {
      if (createErr.code === 11000 || createErr.name === 'MongoServerError' || createErr.message?.includes('duplicate key')) {
        room = await Room.findOne({ roomId });
      } else {
        throw createErr;
      }
    }
  }

  if (!room) {
    room = await Room.findOne({ roomId });
  }

  if (!room) {
    throw new Error(`Could not create or find room with ID ${roomId}`);
  }

  // Clean any legacy empty seats
  let updated = false;
  if (room.seats && room.seats.length > 0) {
    room.seats = room.seats.map((seat) => {
      if (!seat.userId && !seat.isEmpty) {
        updated = true;
        return {
          ...seat,
          name: seat.isHost ? 'Host' : `${seat.seatNumber}`,
          avatar: null,
          score: '0',
          isMicOn: false,
          isLocked: seat.isLocked || false,
          isEmpty: true,
          userId: null,
        };
      }
      return seat;
    });
  }

  if (room.topFans && room.topFans.some((f) => f.userId === 'fan1' || f.userId === 'fan2' || f.userId === 'fan3')) {
    room.topFans = room.topFans.filter((f) => f.userId !== 'fan1' && f.userId !== 'fan2' && f.userId !== 'fan3');
    updated = true;
  }

  if (room.messages && room.messages.length > 0) {
    const prevCount = room.messages.length;
    // Remove dummy messages
    const filtered = room.messages.filter((m) => 
      m.id !== 'msg-1' && 
      m.id !== 'msg-2' && 
      m.id !== 'msg-3' &&
      !m.text?.includes('Welcome to the live voice chat room!') &&
      !m.text?.includes('Welcome to my live voice chat room!')
    );

    // Deduplicate system messages (e.g. repeated joined the room / left the room for same user)
    const cleanedMessages: IRoomMessage[] = [];
    for (const m of filtered) {
      const text = m.text || '';
      const isSystem = m.messageType === 'system' || m.type === 'system' || m.type === 'join' || m.type === 'leave' || text.includes('joined the room') || text.includes('left the room');
      const isGift = m.type === 'gift' || text.includes('sent ');
      const type = m.type || (isSystem ? (text.includes('left') ? 'leave' : 'join') : isGift ? 'gift' : 'public');
      const messageType = isSystem ? 'system' : 'public';

      const normalizedMsg: IRoomMessage = {
        ...m,
        type,
        messageType,
      };

      if (isSystem) {
        const alreadyExists = cleanedMessages.some((prev) => {
          if (m.id && prev.id && m.id === prev.id) return true;
          const prevIsSystem = prev.messageType === 'system' || prev.type === 'system' || prev.type === 'join' || prev.type === 'leave';
          if (!prevIsSystem) return false;
          const sameUser = (m.userId && prev.userId && m.userId === prev.userId) || (m.user && prev.user && m.user === prev.user);
          const sameType = (type === prev.type);
          if (sameUser && sameType) {
            const timeDiff = Math.abs(new Date(m.createdAt || Date.now()).getTime() - new Date(prev.createdAt || Date.now()).getTime());
            return timeDiff < 6000; // Deduplicate identical system action within 6 seconds
          }
          return false;
        });
        if (!alreadyExists) {
          cleanedMessages.push(normalizedMsg);
        }
      } else {
        const isDuplicateMsg = cleanedMessages.some((prev) => m.id && prev.id && m.id === prev.id);
        if (!isDuplicateMsg) {
          cleanedMessages.push(normalizedMsg);
        }
      }
    }

    room.messages = cleanedMessages;
    if (room.messages.length !== prevCount) {
      updated = true;
    }
  }

  // Always synchronize fresh host user profile avatar and name from User document
  const hostUserId = room.owner || room.host;
  if (hostUserId) {
    try {
      const liveHostUser = await User.findById(hostUserId).select('fullName username avatar equippedFrame gender level country isHost');
      if (liveHostUser) {
        if (!room.hostInfo) (room as any).hostInfo = {};
        const freshAvatar = liveHostUser.avatar || '';
        const freshAvatarFrame = liveHostUser.equippedFrame?.image || '';
        const freshName = liveHostUser.fullName || liveHostUser.username || room.hostInfo.name || 'Host';
        const freshGender = liveHostUser.gender || '';

        if (freshAvatar && room.hostInfo.avatar !== freshAvatar) {
          room.hostInfo.avatar = freshAvatar;
          updated = true;
        }
        if (room.hostInfo.avatarFrame !== freshAvatarFrame) {
          room.hostInfo.avatarFrame = freshAvatarFrame;
          updated = true;
        }
        if (freshName && room.hostInfo.name !== freshName) {
          room.hostInfo.name = freshName;
          updated = true;
        }
        if (freshGender && room.hostInfo.gender !== freshGender) {
          room.hostInfo.gender = freshGender;
          updated = true;
        }

        // Also sync seat 0 if it represents the host and is not empty
        if (room.seats && room.seats.length > 0 && room.seats[0].isHost) {
          if (freshAvatar && room.seats[0].avatar !== freshAvatar && !room.seats[0].isEmpty) {
            room.seats[0].avatar = freshAvatar;
            updated = true;
          }
          if (room.seats[0].avatarFrame !== freshAvatarFrame && !room.seats[0].isEmpty) {
            room.seats[0].avatarFrame = freshAvatarFrame;
            updated = true;
          }
          if (freshGender && room.seats[0].gender !== freshGender && !room.seats[0].isEmpty) {
            room.seats[0].gender = freshGender;
            updated = true;
          }
          if (freshName && room.seats[0].name !== freshName) {
            room.seats[0].name = freshName;
            updated = true;
          }
        }
      }
    } catch (userFetchErr) {
      console.warn('⚠️ Could not refresh host user profile in getOrCreateRoom:', userFetchErr);
    }
  }

  if (updated) {
    await room.save();
  }

  return room;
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
      lockPassword: rawPin.length > 0 ? rawPin : null,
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

    res.status(201).json({
      success: true,
      message: 'Room created successfully',
      data: newRoom,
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
      await Room.deleteOne({ _id: room._id });
    } else {
      room.status = 'ended';
      await room.save();
    }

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
    const room = await getOrCreateRoom(roomId);

    res.json({
      success: true,
      data: room,
    });
  } catch (error: any) {
    console.error('Error in getRoomDetails:', error);
    res.status(500).json({ success: false, message: error.message });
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
    const userName = req.user?.fullName || req.user?.username || req.body?.userName || 'Guest';
    const userAvatar = req.user?.avatar || req.body?.userAvatar;

    const room = await getOrCreateRoom(roomId, { userName, userAvatar, userId });

    const isAlreadyViewer = userId && room.viewers.includes(userId);
    if (userId && !isAlreadyViewer) {
      room.viewers.push(userId);
    }
    room.viewerCount = Math.max(room.viewers.length, 1);

    await room.save();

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
      data: room,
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

/**
 * Toggle Seat (Sit Down, Leave Seat, Lock Seat, Mute Seat)
 */
export const toggleSeat = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { seatNumber, action, userId, userName, userAvatar, userAvatarFrame, userGender, isMicOn } = req.body;
    const requestUserId = req.user?.id || req.body.requestUserId;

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

    // [TASK#8] ADD OWNERSHIP VALIDATION
    // [TASK#19] Lock/Unlock action needs owner or admin. Sit/Leave/Mute actions need different permissions
    const isOwner = verifyRoomOwnership(room, requestUserId);
    const isRoomAdmin = !!(room.roomAdmins && room.roomAdmins.some((a) => a.userId === requestUserId?.toString() || (userId && a.userId === userId.toString())));
    const isHostOrAdmin = isOwner || isRoomAdmin;
    
    // Only owner or admin can lock/unlock seats or modify other users' seats
    // But users can sit on unlocked seats or control their own seat (mute/leave)
    if ((action === 'lock' || action === 'leave') && !isHostOrAdmin) {
      // Check if user is leaving their own seat
      const seatIdx = room.seats.findIndex((s) => s.seatNumber === Number(seatNumber));
      if (seatIdx !== -1) {
        const isSeatOwnedByUser = 
          (requestUserId && room.seats[seatIdx].userId?.toString() === requestUserId?.toString()) ||
          (userId && room.seats[seatIdx].userId?.toString() === userId?.toString()) ||
          !room.seats[seatIdx].userId;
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

      // If sitting someone else, verify requester is host or admin
      if (userId && requestUserId && userId.toString() !== requestUserId.toString() && !isHostOrAdmin) {
        res.status(403).json({
          success: false,
          message: 'Only room host or admin can move other users to a seat',
          code: 'UNAUTHORIZED',
        });
        return;
      }

      // Check if user is host or if room allows auto-approval or if freeMic is enabled or seat is unlocked
      const isHostOrOwner = isOwner || verifyRoomOwnership(room, userId || requestUserId);
      const isFreeMic = (room.settings as any)?.freeMic === true;
      const isSeatLocked = room.seats[seatIdx].isLocked === true;
      const autoApprove = room.settings?.autoApproveMicRequests === true;

      // If mic is locked mode and seat is locked and user is not host and autoApprove is false:
      if (!isHostOrOwner && !autoApprove && !isFreeMic && isSeatLocked) {
        res.status(403).json({
          success: false,
          message: 'Streamer approval is required to take a seat. Please send a speak request.',
          code: 'APPROVAL_REQUIRED',
        });
        return;
      }

      // If user is already on another seat, clear that old seat first
      if (userId || userName) {
        room.seats = room.seats.map((s) => {
          if (s.seatNumber !== Number(seatNumber) && ((userId && s.userId?.toString() === userId.toString()) || (!s.isEmpty && s.name === userName))) {
            return {
              ...s,
              isEmpty: true,
              userId: null,
              name: s.isHost ? 'Host' : `${s.seatNumber}`,
              avatar: null,
              avatarFrame: null,
              gender: null,
              score: '0',
              isMicOn: false,
            };
          }
          return s;
        });
      }

      room.seats[seatIdx].isEmpty = false;
      room.seats[seatIdx].userId = userId || null;
      room.seats[seatIdx].name = userName || 'You';
      room.seats[seatIdx].avatar = userAvatar || null;
      room.seats[seatIdx].avatarFrame = userAvatarFrame || req.user?.equippedFrame?.image || null;
      room.seats[seatIdx].gender = userGender || req.user?.gender || null;
      room.seats[seatIdx].isMicOn = isMicOn !== undefined ? isMicOn : true;
      room.seats[seatIdx].score = room.seats[seatIdx].score || '0';
      room.seats[seatIdx].joinedAt = new Date();
    } else if (action === 'leave') {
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
      const isMySeat = (requestUserId && room.seats[seatIdx].userId?.toString() === requestUserId?.toString()) ||
                       (userId && room.seats[seatIdx].userId?.toString() === userId?.toString());
      if (!isMySeat && !isHostOrAdmin) {
        res.status(403).json({ 
          success: false, 
          message: 'Only room host or admin can mute other speakers',
          code: 'UNAUTHORIZED' 
        });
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

    const room = await Room.findOne({ roomId });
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
    await room.save();

    // Broadcast updated settings and seats to all room participants in real-time
    const socketService = (global as any).socketService;
    if (socketService) {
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
      data: room,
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

    if (isCloudinaryConfigured()) {
      try {
        const cloudResult = await uploadToCloudinary(req.file, 'rooms');
        finalImageUrl = cloudResult.secureUrl || cloudResult.optimizedUrl;

        room.image = finalImageUrl;
        await room.save();

        console.log(`☁️ Room ${roomId} cover image uploaded via Cloudinary: ${finalImageUrl}`);

        res.json({
          success: true,
          message: 'Room cover image uploaded and optimized via Cloudinary',
          data: {
            roomId: room.roomId,
            url: finalImageUrl,
            imageUrl: finalImageUrl,
            thumbnailUrl: cloudResult.thumbnailUrl,
            publicId: cloudResult.publicId,
            imageFilename: req.file.originalname || `room_${Date.now()}`,
            size: cloudResult.bytes,
            provider: 'cloudinary',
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
export const sendRoomMessage = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { text, badge, badgeType, user, userId, avatar, id } = req.body;

    if (!text || !text.trim()) {
      res.status(400).json({ success: false, message: 'Message text is required' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    const msgId = id || `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const newMsg: IRoomMessage = {
      id: msgId,
      user: user || req.user?.fullName || req.user?.username || 'You',
      userId: userId || req.user?.id,
      avatar: avatar || req.user?.avatar,
      badge: badge || null,
      badgeType: badgeType || 'star',
      time: nowIso,
      text: text.trim(),
      type: 'public',
      messageType: 'public',
      createdAt: nowDate,
    };

    room.messages.push(newMsg);
    if (room.messages.length > 100) {
      room.messages.shift();
    }

    await room.save();

    // Broadcast message via socket to all room participants
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'chat-message', {
        id: newMsg.id,
        roomId,
        userId: newMsg.userId,
        userName: newMsg.user,
        user: newMsg.user,
        avatar: newMsg.avatar,
        badge: newMsg.badge,
        badgeType: newMsg.badgeType,
        userType: req.body.userType || newMsg.badge,
        userRole: req.body.userRole || newMsg.badge,
        isVerified: req.body.isVerified === true,
        message: newMsg.text,
        text: newMsg.text,
        type: 'public',
        messageType: 'public',
        time: nowIso,
        timestamp: nowIso,
      });
      console.log(`💬 [Room ${roomId}] REST broadcast message from ${newMsg.user}: ${newMsg.text}`);
    }

    res.json({
      success: true,
      message: 'Message sent',
      data: newMsg,
    });
  } catch (error: any) {
    console.error('Error in sendRoomMessage:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Send Virtual Gift in Room
 * Deducts Coins from Sender, Credits 100% Beans to Host/Recipient Wallet,
 * Records Wallet Transactions, Updates Room Flame Score & Top Fans,
 * and Broadcasts WebSocket Event.
 */
export const sendRoomGift = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const {
      giftId,
      giftName: rawGiftName,
      icon: rawIcon,
      image: rawImage,
      coins: rawCoins,
      quantity = 1,
      senderId,
      senderName,
      senderAvatar,
      recipientId,
      recipientName,
      recipientIds,
      isAllMic = false,
    } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // 1. Resolve Gift info & unit coin price
    let giftName = rawGiftName || 'Gift';
    let icon = rawIcon || '🎁';
    let image = rawImage || '';
    let fileType = (req.body.fileType || 'image').toString();
    let animationUrl = (req.body.animationUrl || '').toString();
    let soundUrl = (req.body.soundUrl || '').toString();
    let duration = Math.max(1, Math.min(300, Number(req.body.duration) || 5));
    let unitCoins = Number(rawCoins) || 10;
    const giftQuantity = Math.max(1, Number(quantity) || 1);

    if (giftId && mongoose.Types.ObjectId.isValid(giftId)) {
      const giftDoc = await Gift.findById(giftId);
      if (giftDoc) {
        giftName = giftDoc.name || giftName;
        unitCoins = giftDoc.coinPrice >= 0 ? giftDoc.coinPrice : unitCoins;
        image = giftDoc.image || giftDoc.icon || image;
        icon = giftDoc.icon || icon;
        fileType = giftDoc.fileType || fileType;
        animationUrl = giftDoc.animationUrl || animationUrl;
        soundUrl = giftDoc.soundUrl || soundUrl;
        duration = Math.max(1, Math.min(300, Number(giftDoc.duration) || duration));
      }
    }

    const singleRecipientCoins = unitCoins * giftQuantity;

    // 2. Resolve Target Recipients (Host or Specific Seated User or All Mic or Multiple Selected Users)
    let recipients: { id: string; name: string; userDoc?: any }[] = [];

    if (isAllMic || recipientId === 'all') {
      // Find all seated members in room
      const occupiedSeats = (room.seats || []).filter(
        (s) => !s.isEmpty && s.userId && s.userId.toString() !== senderId?.toString()
      );
      if (occupiedSeats.length > 0) {
        for (const seat of occupiedSeats) {
          if (!seat.userId) continue;
          let userDoc = null;
          if (mongoose.Types.ObjectId.isValid(seat.userId)) {
            userDoc = await User.findById(seat.userId);
          }
          recipients.push({
            id: seat.userId.toString(),
            name: seat.name || userDoc?.username || 'Member',
            userDoc,
          });
        }
      }
      // Also ensure host is included if not in occupied seats and not sender
      const hostId = (room.host || room.owner)?.toString();
      if (hostId && hostId !== senderId?.toString() && !recipients.some((r) => r.id === hostId)) {
        let hostDoc = null;
        if (mongoose.Types.ObjectId.isValid(hostId)) {
          hostDoc = await User.findById(hostId);
        }
        recipients.push({
          id: hostId,
          name: room.hostInfo?.name || hostDoc?.username || 'Host',
          userDoc: hostDoc,
        });
      }
      if (recipients.length === 0) {
        const hostId = (room.host || room.owner || 'host').toString();
        let hostDoc = null;
        if (mongoose.Types.ObjectId.isValid(hostId)) {
          hostDoc = await User.findById(hostId);
        }
        recipients.push({
          id: hostId,
          name: room.hostInfo?.name || hostDoc?.username || 'Host',
          userDoc: hostDoc,
        });
      }
    } else if (recipientIds && Array.isArray(recipientIds) && recipientIds.length > 0) {
      // Multiple specific selected recipients!
      for (const rId of recipientIds) {
        if (!rId) continue;
        const rIdStr = rId.toString();
        if (rIdStr === senderId?.toString()) continue; // Do not send to self
        let userDoc = null;
        if (mongoose.Types.ObjectId.isValid(rIdStr)) {
          userDoc = await User.findById(rIdStr);
        } else {
          userDoc = await User.findOne({ userId: rIdStr }) || await User.findOne({ username: rIdStr });
        }
        let rName = userDoc?.username || userDoc?.fullName || 'User';
        if (rIdStr === (room.host || room.owner)?.toString()) {
          rName = room.hostInfo?.name || rName;
        } else {
          const seat = (room.seats || []).find((s) => s.userId?.toString() === rIdStr);
          if (seat && seat.name) rName = seat.name;
        }
        if (!recipients.some((r) => r.id === rIdStr)) {
          recipients.push({
            id: rIdStr,
            name: rName,
            userDoc,
          });
        }
      }
      if (recipients.length === 0) {
        const targetId = (room.host || room.owner || 'host').toString();
        let targetDoc = null;
        if (mongoose.Types.ObjectId.isValid(targetId)) {
          targetDoc = await User.findById(targetId);
        }
        recipients.push({
          id: targetId,
          name: room.hostInfo?.name || targetDoc?.username || 'Host',
          userDoc: targetDoc,
        });
      }
    } else {
      // Single recipient (specified user or default to room host)
      const targetId = recipientId || room.host || room.owner;
      let targetDoc = null;
      if (targetId && mongoose.Types.ObjectId.isValid(targetId)) {
        targetDoc = await User.findById(targetId);
      }
      recipients.push({
        id: targetId ? targetId.toString() : 'host',
        name: recipientName || targetDoc?.username || targetDoc?.fullName || room.hostInfo?.name || 'Host',
        userDoc: targetDoc,
      });
    }

    const totalCoinsToDeduct = singleRecipientCoins * recipients.length;

    // 3. Sender user check & ATOMIC coin deduction (strictly authenticated token identity; never credit gifts if sender unresolved)
    const senderUserId = req.user?.id || req.user?._id;
    if (!senderUserId) {
      res.status(401).json({ success: false, message: 'Authentication required to send gifts' });
      return;
    }

    let senderLookup = null;
    if (mongoose.Types.ObjectId.isValid(senderUserId)) {
      senderLookup = await User.findById(senderUserId);
    } else {
      senderLookup = await User.findOne({ userId: senderUserId }) || await User.findOne({ username: senderUserId });
    }

    if (!senderLookup) {
      res.status(404).json({ success: false, message: 'Sender account not found' });
      return;
    }

    const senderUser = await User.findOneAndUpdate(
      { _id: senderLookup._id, coins: { $gte: totalCoinsToDeduct } },
      { $inc: { coins: -totalCoinsToDeduct, wealthExp: totalCoinsToDeduct } },
      { new: true }
    );

    if (!senderUser) {
      res.status(400).json({
        success: false,
        message: `Insufficient coins. You have ${senderLookup.coins || 0} coins, but need ${totalCoinsToDeduct} coins!`,
      });
      return;
    }

    const senderCoinsBefore = (senderUser.coins || 0) + totalCoinsToDeduct;
    try {
      const wCalc = await calculateLevelFromExp(senderUser.wealthExp || 0, 'wealth');
      if (wCalc.levelNumber !== senderUser.richLevel) {
        await User.findByIdAndUpdate(senderUser._id, { $set: { richLevel: wCalc.levelNumber } });
        senderUser.richLevel = wCalc.levelNumber;
      }
    } catch (_) {}

    // Record Sender Wallet Transaction (Coins Deducted)
    const recipientDisplayNames = recipients.map((r) => r.name).join(', ');
    await WalletTransaction.create({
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
        giftId,
        giftName,
        icon: icon || image,
        quantity: giftQuantity,
        recipients: recipients.map((r) => ({ id: r.id, name: r.name })),
      },
    }).catch((err) => console.error('Error logging sender wallet tx:', err));

    // 4. Credit BEANS to each recipient's wallet according to Dynamic SalaryTier Commission %
    let activeHostTiers: any[] = [];
    let activeAgencyTiers: any[] = [];
    let activeBdTiers: any[] = [];
    let activeBdmTiers: any[] = [];
    try {
      await ensureHostPolicyTiersSeeded();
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

    for (const recipient of recipients) {
      let recipientUser = recipient.userDoc;
      if (!recipientUser && recipient.id && mongoose.Types.ObjectId.isValid(recipient.id)) {
        recipientUser = await User.findById(recipient.id);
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

        // Host receives gift commission % from Admin-configured tier (default 60%)
        const hostCommissionPercent = matchedHostTier?.giftCommissionPercent ?? 60;
        const beansToAdd = Math.max(1, Math.round((singleRecipientCoins * hostCommissionPercent) / 100));

        const beansBefore = recipientUser.beans || 0;
        recipientUser.beans = beansBefore + beansToAdd;
        recipientUser.charmExp = (recipientUser.charmExp || 0) + beansToAdd;
        try {
          const cCalc = await calculateLevelFromExp(recipientUser.charmExp, 'charm');
          recipientUser.charmLevel = cCalc.levelNumber;
        } catch (_) {}
        await recipientUser.save();

        // Record Recipient Wallet Transaction (Beans Credited)
        await WalletTransaction.create({
          userId: recipientUser._id,
          userName: recipientUser.username || recipient.name,
          userNumericId: String(recipientUser.userId || ''),
          walletType: 'bean',
          transactionType: 'gift_receive',
          title: `Received ${giftQuantity}x ${giftName} from ${senderName || senderUser?.username || 'A Friend'} (${hostCommissionPercent}% host share)`,
          amount: beansToAdd,
          isPositive: true,
          balanceBefore: beansBefore,
          balanceAfter: recipientUser.beans,
          status: 'completed',
          referenceId: roomId,
          metadata: {
            roomId,
            giftId,
            giftName,
            icon: icon || image,
            quantity: giftQuantity,
            senderId: senderUserId,
            senderName: senderName || senderUser?.username || 'A Friend',
            commissionPercent: hostCommissionPercent,
            tierCode: matchedHostTier?.code || 'ROOKIE',
          },
        }).catch((err) => console.error('Error logging recipient wallet tx:', err));

        // Credit Agency Owner Commission if host belongs to an approved agency
        if (recipientUser.agencyCode && recipientUser.agencyJoinStatus === 'approved') {
          try {
            const agencyDoc = await Agency.findOne({ agencyCode: recipientUser.agencyCode });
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
                });

                if (ownerUser) {
                  const ownerBeansBefore = ownerUser.beans || 0;
                  ownerUser.beans = ownerBeansBefore + agencyBeansToAdd;
                  await ownerUser.save();

                  await WalletTransaction.create({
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
                  }).catch((err) => console.error('Error logging agency commission tx:', err));
                }

                // Update Agency doc totals
                agencyDoc.totalBeans = (agencyDoc.totalBeans || 0) + singleRecipientCoins;
                agencyDoc.monthlyBeans = (agencyDoc.monthlyBeans || 0) + singleRecipientCoins;
                agencyDoc.totalEarnings = (agencyDoc.totalEarnings || 0) + agencyBeansToAdd;
                await agencyDoc.save().catch(() => {});
              }

              // Credit BD Commission if Agency belongs to an approved BD
              if (agencyDoc.bdJoinStatus === 'approved' && (agencyDoc.bdId || agencyDoc.bdCode)) {
                try {
                  const bdQueryOr: any[] = [];
                  if (agencyDoc.bdId) bdQueryOr.push({ _id: agencyDoc.bdId });
                  if (agencyDoc.bdCode) {
                    bdQueryOr.push({ bdId: agencyDoc.bdCode }, { code: agencyDoc.bdCode });
                  }
                  const bdDoc = bdQueryOr.length > 0
                    ? await BD.findOne({ $or: bdQueryOr, status: 'active' })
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
                      const bdUser = bdUserOr.length > 0 ? await User.findOne({ $or: bdUserOr }) : null;

                      if (bdUser) {
                        const bdBeansBefore = bdUser.beans || 0;
                        bdUser.beans = bdBeansBefore + bdBeansToAdd;
                        await bdUser.save();

                        await WalletTransaction.create({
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
                        }).catch((err) => console.error('Error logging BD commission tx:', err));
                      }
                    }

                    bdDoc.monthlyRevenue = (bdDoc.monthlyRevenue || 0) + singleRecipientCoins;
                    await bdDoc.save().catch(() => {});

                    // Credit BDM Commission if BD belongs to an approved BDM
                    if (bdDoc.bdmJoinStatus === 'approved' && (bdDoc.bdmId || bdDoc.bdmCode)) {
                      try {
                        const bdmQueryOr: any[] = [];
                        if (bdDoc.bdmId) bdmQueryOr.push({ _id: bdDoc.bdmId });
                        if (bdDoc.bdmCode) {
                          bdmQueryOr.push({ bdmId: bdDoc.bdmCode }, { code: bdDoc.bdmCode });
                        }
                        const bdmDoc = bdmQueryOr.length > 0
                          ? await BDM.findOne({ $or: bdmQueryOr, status: 'active' })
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
                            const bdmUser = bdmUserOr.length > 0 ? await User.findOne({ $or: bdmUserOr }) : null;

                            if (bdmUser) {
                              const bdmBeansBefore = bdmUser.beans || 0;
                              bdmUser.beans = bdmBeansBefore + bdmBeansToAdd;
                              await bdmUser.save();

                              await WalletTransaction.create({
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
                              }).catch((err) => console.error('Error logging BDM commission tx:', err));
                            }
                          }

                          bdmDoc.monthlyBeans = (bdmDoc.monthlyBeans || 0) + singleRecipientCoins;
                          bdmDoc.totalRevenue = (bdmDoc.totalRevenue || 0) + singleRecipientCoins;
                          await bdmDoc.save().catch(() => {});
                        }
                      } catch (bdmErr) {
                        console.error('Error processing BDM gift commission:', bdmErr);
                      }
                    }
                  }
                } catch (bdErr) {
                  console.error('Error processing BD gift commission:', bdErr);
                }
              }
            }
          } catch (agencyErr) {
            console.error('Error processing agency gift commission:', agencyErr);
          }
        }
      }
    }

    // 5. Update room flame score
    room.flameScore = (room.flameScore || 0) + totalCoinsToDeduct;

    // 6. Update Top Fans
    const sName = senderName || senderUser?.fullName || senderUser?.username || 'You';
    const sAvatar = senderAvatar || senderUser?.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80';
    const sId = senderUserId || 'you';

    const existingFanIdx = room.topFans.findIndex((f) => f.userId.toString() === sId.toString());
    if (existingFanIdx !== -1) {
      room.topFans[existingFanIdx].totalGifts += totalCoinsToDeduct;
      room.topFans[existingFanIdx].score += totalCoinsToDeduct;
    } else {
      room.topFans.push({
        userId: sId,
        name: sName,
        avatar: sAvatar,
        totalGifts: totalCoinsToDeduct,
        score: totalCoinsToDeduct,
      });
    }

    // Sort top fans descending
    room.topFans.sort((a, b) => b.totalGifts - a.totalGifts);
    if (room.topFans.length > 5) {
      room.topFans = room.topFans.slice(0, 5);
    }

    // 7. Create celebratory gift chat message
    const targetDisplayStr = (isAllMic || recipientId === 'all')
      ? 'All on Mic'
      : (req.body.recipientName && req.body.recipientName.trim().length > 0)
        ? req.body.recipientName
        : recipients.length === 1
          ? recipients[0].name
          : `${recipients.length} Members`;

    const giftImageResolved = image || (icon && icon.startsWith('http') ? icon : '');
    const giftIconPrefix = (!icon || icon.startsWith('http')) ? '' : `${icon} `;

    const effectiveGiftId = req.body.clientMessageId || `gift-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    const nowGiftDate = new Date();
    const giftMessage: IRoomMessage = {
      id: effectiveGiftId,
      user: sName,
      userId: sId.toString(),
      avatar: sAvatar,
      badge: 'Gifter',
      badgeType: 'diamond',
      time: nowGiftDate.toISOString(),
      text: `sent ${giftIconPrefix}${giftName}${giftQuantity > 1 ? ` (x${giftQuantity})` : ''} (${totalCoinsToDeduct} Coins) to ${targetDisplayStr}! 🎉`,
      type: 'gift',
      messageType: 'public',
      giftImage: giftImageResolved,
      giftName: giftName,
      giftCoins: totalCoinsToDeduct,
      giftQuantity: giftQuantity,
      createdAt: nowGiftDate,
    };

    room.messages.push(giftMessage);
    if (room.messages.length > 100) {
      room.messages.shift();
    }

    await room.save();

    // 8. Emit gift sent event via WebSocket to all room participants
    const allRecipientIds = Array.from(
      new Set(
        [
          ...(Array.isArray(recipientIds) ? recipientIds : []),
          ...recipients.map((r) => r.id),
          ...recipients.map((r) => r.userDoc?.userId?.toString()),
        ]
          .map((v) => (v ?? '').toString().trim())
          .filter(Boolean)
      )
    );

    const seatIndexSet = new Set<number>();
    if (Array.isArray(req.body.targetSeatIndices)) {
      for (const idx of req.body.targetSeatIndices) {
        const parsed = Number(idx);
        if (Number.isInteger(parsed) && parsed >= 0) {
          seatIndexSet.add(parsed);
        }
      }
    }
    if (seatIndexSet.size === 0) {
      const hostIdStr = (room.host || room.owner)?.toString() || '';
      const hostDisplayIdStr = room.hostInfo?.displayId?.toString() || '';
      if (isAllMic || recipientId === 'all') {
        (room.seats || []).forEach((s, idx) => {
          if (!s.isEmpty && s.userId) {
            seatIndexSet.add(typeof s.seatNumber === 'number' ? s.seatNumber : idx);
          }
        });
      } else {
        for (const rId of allRecipientIds) {
          if ((hostIdStr && rId === hostIdStr) || (hostDisplayIdStr && rId === hostDisplayIdStr)) {
            seatIndexSet.add(0);
          }
          (room.seats || []).forEach((s, idx) => {
            if (s.userId && s.userId.toString() === rId) {
              seatIndexSet.add(typeof s.seatNumber === 'number' ? s.seatNumber : idx);
            }
          });
        }
      }
    }

    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.emitGiftSent(roomId, {
        id: effectiveGiftId,
        clientMessageId: req.body.clientMessageId,
        senderName: sName,
        senderAvatar: sAvatar,
        senderId: sId.toString(),
        recipientName: targetDisplayStr,
        recipientId: recipientId || (recipients.length === 1 ? recipients[0].id : null),
        recipientIds: allRecipientIds,
        targetSeatIndices: Array.from(seatIndexSet),
        isAllMic: Boolean(isAllMic || recipientId === 'all'),
        giftName,
        icon,
        image: image || icon,
        fileType,
        animationUrl,
        soundUrl,
        duration,
        coins: totalCoinsToDeduct,
        quantity: giftQuantity,
        flameScore: room.flameScore,
        topFans: room.topFans,
        message: giftMessage.text,
      });
    }

    res.json({
      success: true,
      message: `Gift sent successfully! 🎁 (${totalCoinsToDeduct} coins deducted, ${totalCoinsToDeduct} beans credited)`,
      data: {
        message: giftMessage,
        flameScore: room.flameScore,
        remainingCoins: senderUser ? senderUser.coins : 0,
        topFans: room.topFans,
        recipients: recipients.map((r) => ({ id: r.id, name: r.name })),
      },
    });
  } catch (error: any) {
    console.error('Error in sendRoomGift:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Request to speak
 */
export const requestToSpeak = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { userId, name, avatar } = req.body;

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

    const uId = userId || req.user?.id || 'anon';
    const uName = name || req.user?.fullName || req.user?.username || 'Guest';

    // Check if user is blacklisted
    if (room.blacklistedUsers?.some((u) => u.userId === uId)) {
      res.status(403).json({
        success: false,
        message: '🚫 You are blacklisted from this room',
        code: 'BLACKLISTED',
      });
      return;
    }

    // Check if whitelist is enabled and user is not whitelisted
    if (room.whitelistedUsers && room.whitelistedUsers.length > 0) {
      const isWhitelisted = room.whitelistedUsers.some((u) => u.userId === uId);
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
    await room.save();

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
          seat.userId = String(uId);
          seat.name = uName;
          seat.avatar = avatar || req.user?.avatar;
          seat.isEmpty = false;
          seat.isMicOn = true;
          seat.isLocked = false;
          seat.joinedAt = new Date();
        }

        // Remove from speak requests
        room.speakRequests = room.speakRequests.filter((r) => String(r.userId) !== String(uId));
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
export const getAvailableCountries = async (_req: Request, res: Response): Promise<void> => {
  try {
    await seedInitialVoiceRoomsIfNeeded();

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
    await seedInitialVoiceRoomsIfNeeded();

    const { country, category, tag, search, status, isFeatured, followingUserId, followingOnly } = req.query;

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
    const allRooms = await Room.find(filter)
      .populate('host', 'fullName username avatar image userId')
      .populate('owner', 'fullName username avatar image userId')
      .sort({ createdAt: -1 });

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
    const rooms = uniqueRooms.slice(0, 50);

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
        listeners: formatListenersCount(r.viewerCount || 1),
        viewerCount: r.viewerCount || 1,
        seats: `${occupiedSeats}/${totalSeats}`,
        occupiedSeats,
        seatCount: totalSeats,
        seatAvatars: seatAvatars.length > 0 ? seatAvatars : [hostProfileAvatar],
        // If custom cover exists, use it; otherwise by default host's profile image
        image: finalCoverImage,
        cover: customCover || hostProfileAvatar,
        customCover: hasCustomCover ? customCover : null,
        flameScore: r.flameScore || 0,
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
    const userId = req.user?.id || req.user?._id;
    const rawCode = (req.body?.code ?? req.body?.roomId ?? '').toString().trim();
    const rawPasscode = (req.body?.passcode ?? req.body?.password ?? '').toString().trim();

    if (!rawCode) {
      res.status(400).json({ success: false, message: 'Room code is required' });
      return;
    }

    const room = await Room.findOne({ roomId: rawCode, status: 'active' });
    if (!room) {
      res.status(404).json({
        success: false,
        message: 'No active room found with this code',
      });
      return;
    }

    const isHost = userId && (String(room.host) === String(userId) || String(room.owner) === String(userId));
    if (!isHost && room.isLocked && room.lockPassword && room.lockPassword.trim().length > 0) {
      if (!rawPasscode) {
        res.status(403).json({
          success: false,
          requiresPasscode: true,
          message: 'This private room requires a 4-digit passcode',
        });
        return;
      }
      if (rawPasscode !== room.lockPassword.trim()) {
        res.status(403).json({
          success: false,
          requiresPasscode: true,
          message: 'Incorrect room passcode',
        });
        return;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Room found',
      data: room,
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

    res.status(201).json({
      success: true,
      message: 'Room created successfully 🎉',
      data: newRoom,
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

    res.json({
      success: true,
      message: 'Room updated successfully',
      data: room,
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

    await Room.deleteOne({ _id: room._id });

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
    const room = await getOrCreateRoom(roomId);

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

    const room = await getOrCreateRoom(roomId);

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
    const room = await getOrCreateRoom(roomId);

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
    const targetSeat = Number(seatNumber) || Number((reqInfo as any)?.seatNumber) || 1;
    let seatIdx = room.seats.findIndex((s) => s.seatNumber === targetSeat && !s.isHost);
    if (seatIdx === -1 || !room.seats[seatIdx].isEmpty) {
      seatIdx = room.seats.findIndex((s) => s.isEmpty && !s.isHost);
    }

    let uName = reqInfo?.name;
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

    const assignedSeat = seatIdx !== -1 ? room.seats[seatIdx].seatNumber : targetSeat;

    if (seatIdx !== -1) {
      room.seats[seatIdx].isEmpty = false;
      room.seats[seatIdx].userId = String(userId);
      room.seats[seatIdx].name = uName || 'Guest';
      room.seats[seatIdx].avatar = uAvatar || null;
      room.seats[seatIdx].isMicOn = true;
      room.seats[seatIdx].isLocked = false;
      room.seats[seatIdx].joinedAt = new Date();
    }

    // Remove from speak requests
    room.speakRequests = (room.speakRequests || []).filter((r) => String(r.userId) !== String(userId));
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
      socketService.emitUserKicked(roomId, userId, reason || 'Blacklisted from room');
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
    const { reportedUserId, reason, description } = req.body;
    const reporterId = req.user?.id || req.body.reporterId || 'anonymous';

    console.log(`🚩 [REPORT] Room ${roomId}: User ${reporterId} reported ${reportedUserId} for "${reason}". Details: ${description}`);

    res.json({
      success: true,
      message: 'Report submitted successfully. Our safety team will review it.',
    });
  } catch (error: any) {
    console.error('Error in reportUserInRoom:', error);
    res.status(500).json({ success: false, message: error.message });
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
      const isBanned = !!(room.blacklistedUsers && room.blacklistedUsers.some((b) => b.userId === rawId));
      const seat = getSeatForUser(rawId);

      if (dbUser) {
        viewersList.push({
          _id: dbUser._id,
          userId: dbUser.userId || dbUser._id,
          id: dbUser._id,
          username: dbUser.username,
          fullName: dbUser.fullName || dbUser.username,
          name: dbUser.fullName || dbUser.username,
          avatar: dbUser.avatar || room.hostInfo?.avatar,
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
      flameScore: room.flameScore || 0,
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
    const { totalCoins, totalPackets, senderName, senderAvatar } = req.body;
    const authUserId = req.user?.id || req.user?._id;
    if (!authUserId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const coins = Number(totalCoins);
    const count = Number(totalPackets);

    if (isNaN(coins) || coins <= 0 || isNaN(count) || count <= 0) {
      res.status(400).json({ success: false, message: 'Invalid coins or packet count' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Require resolved authenticated user and atomically deduct coins
    const senderDoc = await User.findById(authUserId);
    if (!senderDoc) {
      res.status(404).json({ success: false, message: 'Sender account not found' });
      return;
    }

    const user = await User.findOneAndUpdate(
      { _id: senderDoc._id, coins: { $gte: coins } },
      { $inc: { coins: -coins } },
      { new: true }
    );
    if (!user) {
      res.status(400).json({ success: false, message: 'Insufficient coins in wallet' });
      return;
    }
    const senderId = String(user._id);

    const packetId = `rp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const newPacket = {
      id: packetId,
      senderId: senderId || user?._id?.toString() || 'user',
      senderName: senderName || user?.fullName || user?.username || 'VIP User',
      senderAvatar: senderAvatar || user?.avatar || null,
      totalCoins: coins,
      remainingCoins: coins,
      totalPackets: count,
      remainingPackets: count,
      claimedUsers: [],
      expiresAt: new Date(Date.now() + 5 * 60 * 1000), // 5 minutes
      createdAt: new Date(),
    };

    if (!room.redPackets) room.redPackets = [];
    room.redPackets.push(newPacket as any);
    await room.save();

    // Broadcast red packet dropped event to all viewers in room
    try {
      const socketSvc = (global as any).socketService;
      if (socketSvc) {
        socketSvc.broadcastToRoom(roomId, 'red-packet-dropped', {
          packet: newPacket,
          roomId,
          timestamp: new Date(),
        });
      }
    } catch (_) {}

    res.json({
      success: true,
      message: 'Lucky Red Packet dropped successfully! 🧧🎉',
      data: newPacket,
    });
  } catch (error: any) {
    console.error('Error in sendRedPacket:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to drop Red Packet' });
  }
};

/**
 * Claim coins from a Lucky Red Packet
 */
export const claimRedPacket = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId, packetId } = req.params;
    const { userName, userAvatar } = req.body;
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room || !room.redPackets) {
      res.status(404).json({ success: false, message: 'Room or Red Packet not found' });
      return;
    }

    const packet = room.redPackets.find((p: any) => p.id === packetId);
    if (!packet) {
      res.status(404).json({ success: false, message: 'Red Packet not found' });
      return;
    }

    if (packet.remainingPackets <= 0 || packet.remainingCoins <= 0) {
      res.status(400).json({ success: false, message: 'All Red Packets have been claimed!' });
      return;
    }

    // Check if user already claimed
    const alreadyClaimed = packet.claimedUsers.some((c: any) => String(c.userId) === String(userId));
    if (alreadyClaimed) {
      res.status(400).json({ success: false, message: 'You have already claimed this Red Packet!' });
      return;
    }

    // Calculate random share
    let coinsWon = 1;
    if (packet.remainingPackets === 1) {
      coinsWon = packet.remainingCoins;
    } else {
      const maxShare = Math.floor((packet.remainingCoins / packet.remainingPackets) * 2);
      coinsWon = Math.max(1, Math.floor(Math.random() * maxShare) + 1);
      coinsWon = Math.min(coinsWon, packet.remainingCoins - (packet.remainingPackets - 1));
    }

    packet.remainingCoins = Math.max(0, packet.remainingCoins - coinsWon);
    packet.remainingPackets = Math.max(0, packet.remainingPackets - 1);
    packet.claimedUsers.push({
      userId: String(userId),
      userName: userName || 'Lucky User',
      avatar: userAvatar || null,
      coins: coinsWon,
      claimedAt: new Date(),
    });

    await room.save();

    // Atomically credit coins to claimant user wallet
    const updatedClaimant = await User.findByIdAndUpdate(
      userId,
      { $inc: { coins: coinsWon } },
      { new: true }
    );

    // Broadcast claim event
    try {
      const socketSvc = (global as any).socketService;
      if (socketSvc) {
        socketSvc.broadcastToRoom(roomId, 'red-packet-claimed', {
          packetId,
          userId,
          userName,
          coinsWon,
          remainingPackets: packet.remainingPackets,
          timestamp: new Date(),
        });
      }
    } catch (_) {}

    res.json({
      success: true,
      message: `Congratulations! You received ${coinsWon} coins! 🪙🎉`,
      data: {
        coinsWon,
        newCoinsBalance: updatedClaimant?.coins,
        remainingPackets: packet.remainingPackets,
        remainingCoins: packet.remainingCoins,
      },
    });
  } catch (error: any) {
    console.error('Error in claimRedPacket:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to claim Red Packet' });
  }
};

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

    room.messages = [];
    await room.save();

    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'chat-cleared', {
        roomId,
        clearedBy: callerId,
        timestamp: new Date(),
      });
    }

    res.json({ success: true, message: 'Room chat cleared' });
  } catch (error: any) {
    console.error('Error in clearRoomChat:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};


import { Request, Response } from 'express';
import { Room, IRoom, ISeat, IRoomMessage } from '../models/Room';
import { User } from '../models/User';
import { Agency } from '../models/Agency';
import mongoose from 'mongoose';

// Helper to check if a user is an approved agency host or agency owner
export const isUserAgencyHost = async (user: any): Promise<boolean> => {
  if (!user) return false;
  if (user.agencyCode && user.agencyJoinStatus === 'approved') return true;
  if (user.isVerifiedHost === true) return true;
  const isOwner = await Agency.exists({
    $or: [
      { ownerId: user._id, status: 'approved' },
      ...(user.userId ? [{ ownerUserId: String(user.userId), status: 'approved' }] : []),
    ],
  });
  return !!isOwner;
};

// Helper to generate clean, dynamic seats array
export const generateSeats = (count: number, _hostInfo?: any): ISeat[] => {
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

// Helper to get or auto-create room safely (ONE ROOM PER AGENCY HOST)
const getOrCreateRoom = async (roomId: string, userFallback?: any): Promise<IRoom> => {
  let room = await Room.findOne({ roomId });

  if (!room) {
    // Identify host user
    let targetUserId = userFallback?.userId;
    let hostUser: any = null;

    if (targetUserId) {
      if (mongoose.Types.ObjectId.isValid(targetUserId)) {
        hostUser = await User.findById(targetUserId);
      }
      if (!hostUser && !isNaN(Number(targetUserId))) {
        hostUser = await User.findOne({ userId: Number(targetUserId) });
      }
      if (!hostUser) {
        hostUser = await User.findOne({ username: targetUserId });
      }
    }

    if (!hostUser && roomId) {
      const cleanId = roomId.replace(/^room_/, '');
      if (mongoose.Types.ObjectId.isValid(cleanId)) {
        hostUser = await User.findById(cleanId);
      }
      if (!hostUser && !isNaN(Number(cleanId))) {
        hostUser = await User.findOne({ userId: Number(cleanId) });
      }
      if (!hostUser) {
        hostUser = await User.findOne({ username: cleanId });
      }
    }

    if (hostUser) {
      const hasAgencyAccess = await isUserAgencyHost(hostUser);
      if (!hasAgencyAccess) {
        throw new Error('Only registered Agency Hosts can have their own Voice Chat Room. Please join an Agency first.');
      }

      // Check if this host ALREADY has an existing room (One user = One room)
      const existingHostRoom = await Room.findOne({ host: hostUser._id });
      if (existingHostRoom) {
        return existingHostRoom;
      }
    } else {
      hostUser = await User.findOne({ isVerifiedHost: true }) || await User.findOne({});
    }

    const hostId = hostUser ? hostUser._id : new mongoose.Types.ObjectId();
    const hostInfo = {
      name: userFallback?.name || userFallback?.userName || hostUser?.fullName || hostUser?.username || 'Host',
      username: userFallback?.username || hostUser?.username || 'host_live',
      avatar: userFallback?.avatar || userFallback?.userAvatar || hostUser?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300&auto=format&fit=crop&q=80',
      displayId: userFallback?.displayId || hostUser?.userId?.toString() || roomId,
      level: hostUser?.level || 1,
    };

    const initialSeats = generateSeats(7, { ...hostInfo, _id: hostId });

    try {
      room = await Room.create({
        roomId: roomId || `room_${hostUser?.userId || hostId}`,
        title: `${hostInfo.name}'s Voice Chat Room 🎙️`,
        host: hostId,
        hostInfo,
        micCount: 7,
        isLocked: false,
        seats: initialSeats,
        viewerCount: 1,
        flameScore: 0,
        announcements: 'Welcome everyone! Let\'s chat, make friends and enjoy together! 🎙️✨',
        topFans: [],
        bgMusics: [],
        messages: [
          {
            id: `msg-${Date.now()}`,
            user: hostInfo.name,
            avatar: hostInfo.avatar,
            badge: 'Host',
            badgeType: 'host',
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            text: 'Welcome to my official live voice chat room! 🎙️🔥',
            createdAt: new Date(),
          },
        ],
      });
    } catch (createErr: any) {
      if (createErr.code === 11000 || createErr.name === 'MongoServerError' || createErr.message?.includes('duplicate key')) {
        room = (await Room.findOne({ roomId })) || (await Room.findOne({ host: hostId }));
      } else {
        throw createErr;
      }
    }
  }

  if (!room) {
    room = await Room.findOne({ roomId });
  }

  if (!room) {
    throw new Error(`Voice chat room not found for ID ${roomId}`);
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

  if (room.messages && room.messages.some((m) => m.id === 'msg-1' || m.id === 'msg-2' || m.id === 'msg-3')) {
    room.messages = room.messages.filter((m) => m.id !== 'msg-1' && m.id !== 'msg-2' && m.id !== 'msg-3');
    updated = true;
  }

  if (updated) {
    await room.save();
  }

  return room;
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
    const userId = req.user?.id || req.body?.userId;
    const userName = req.user?.fullName || req.user?.username || req.body?.userName || 'Guest';
    const userAvatar = req.user?.avatar || req.body?.userAvatar;

    const room = await getOrCreateRoom(roomId, { userName, userAvatar, userId });

    if (userId && !room.viewers.includes(userId)) {
      room.viewers.push(userId);
    }
    room.viewerCount = Math.max(room.viewers.length, 1);

    // Add join message
    const joinMsg: IRoomMessage = {
      id: `join-${Date.now()}`,
      user: userName,
      userId: userId?.toString(),
      avatar: userAvatar,
      badge: null,
      badgeType: 'star',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text: 'joined the room 🎉',
      createdAt: new Date(),
    };

    room.messages.push(joinMsg);
    if (room.messages.length > 100) {
      room.messages.shift();
    }

    await room.save();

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
    const userId = req.user?.id || req.body.userId;

    const room = await Room.findOne({ roomId });
    if (room && userId) {
      room.viewers = room.viewers.filter((id) => id !== userId);
      room.viewerCount = Math.max(1, room.viewers.length);

      // Free seat if user was seated
      room.seats = room.seats.map((seat) => {
        if (seat.userId?.toString() === userId.toString()) {
          return {
            ...seat,
            userId: null,
            name: 'Request',
            avatar: null,
            score: null,
            isMicOn: false,
            isEmpty: true,
            joinedAt: undefined,
          };
        }
        return seat;
      });

      await room.save();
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
    const { seatNumber, action, userId, userName, userAvatar, isMicOn } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    const seatIdx = room.seats.findIndex((s) => s.seatNumber === Number(seatNumber));
    if (seatIdx === -1) {
      res.status(400).json({ success: false, message: 'Invalid seat number' });
      return;
    }

    if (action === 'sit') {
      if (room.seats[seatIdx].isLocked) {
        res.status(400).json({ success: false, message: 'This seat is locked' });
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
      room.seats[seatIdx].isMicOn = isMicOn !== undefined ? isMicOn : true;
      room.seats[seatIdx].score = room.seats[seatIdx].score || '0';
      room.seats[seatIdx].joinedAt = new Date();
    } else if (action === 'leave') {
      room.seats[seatIdx].isEmpty = true;
      room.seats[seatIdx].userId = null;
      room.seats[seatIdx].name = room.seats[seatIdx].isHost ? 'Host' : `${room.seats[seatIdx].seatNumber}`;
      room.seats[seatIdx].avatar = null;
      room.seats[seatIdx].score = '0';
      room.seats[seatIdx].isMicOn = false;
    } else if (action === 'lock') {
      room.seats[seatIdx].isLocked = !room.seats[seatIdx].isLocked;
    } else if (action === 'mute_mic') {
      room.seats[seatIdx].isMicOn = !room.seats[seatIdx].isMicOn;
    }

    await room.save();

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
    const { micCount, isLocked, settings, title, announcements } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    if (micCount && [7, 12, 15, 20, 9, 25].includes(Number(micCount))) {
      const newCount = Number(micCount);
      room.micCount = newCount;
      room.seats = generateSeats(newCount, room.hostInfo);
    }

    if (typeof isLocked === 'boolean') {
      room.isLocked = isLocked;
    }

    if (title) {
      room.title = title;
      if (room.hostInfo) {
        room.hostInfo.name = title;
      }
      if (room.seats && room.seats.length > 0 && room.seats[0].isHost) {
        room.seats[0].name = title;
      }
    }

    if (announcements) {
      room.announcements = announcements;
    }

    if (settings) {
      room.settings = {
        ...room.settings,
        ...settings,
      };
      if (settings.background) {
        room.background = settings.background;
      }
      const coverUrl = settings.cover || settings.avatar;
      if (coverUrl && room.hostInfo) {
        room.hostInfo.avatar = coverUrl;
        if (room.seats && room.seats.length > 0 && room.seats[0].isHost) {
          room.seats[0].avatar = coverUrl;
        }
      }
    }

    if (req.body.background) {
      room.background = req.body.background;
    }

    await room.save();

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
 * Send Chat Message
 */
export const sendRoomMessage = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { text, badge, badgeType, user, userId, avatar } = req.body;

    if (!text || !text.trim()) {
      res.status(400).json({ success: false, message: 'Message text is required' });
      return;
    }

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    const newMsg: IRoomMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      user: user || req.user?.fullName || req.user?.username || 'You',
      userId: userId || req.user?.id,
      avatar: avatar || req.user?.avatar,
      badge: badge || null,
      badgeType: badgeType || 'star',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text: text.trim(),
      createdAt: new Date(),
    };

    room.messages.push(newMsg);
    if (room.messages.length > 100) {
      room.messages.shift();
    }

    await room.save();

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
 */
export const sendRoomGift = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const { giftName, icon, coins, senderId, senderName, senderAvatar, recipientId } = req.body;

    const giftCoins = Number(coins) || 10;
    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    // Sender user check & coin deduction if userId provided
    let senderUser = null;
    const senderUserId = senderId || req.user?.id;
    if (senderUserId) {
      senderUser = await User.findById(senderUserId);
      if (senderUser) {
        if ((senderUser.coins || 0) < giftCoins) {
          res.status(400).json({
            success: false,
            message: `Insufficient coins. You need ${giftCoins} coins!`,
          });
          return;
        }
        senderUser.coins = (senderUser.coins || 0) - giftCoins;
        await senderUser.save();
      }
    }

    // Host user or specific recipient beans credit
    const targetUserId = recipientId || room.host;
    const targetUser = await User.findById(targetUserId);
    if (targetUser) {
      targetUser.beans = (targetUser.beans || 0) + Math.round(giftCoins * 0.8);
      await targetUser.save();
    }

    // Update room flame score
    room.flameScore = (room.flameScore || 0) + giftCoins;

    // Update Top Fans
    const sName = senderName || senderUser?.fullName || senderUser?.username || 'You';
    const sAvatar = senderAvatar || senderUser?.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80';
    const sId = senderUserId || 'you';

    const existingFanIdx = room.topFans.findIndex((f) => f.userId.toString() === sId.toString());
    if (existingFanIdx !== -1) {
      room.topFans[existingFanIdx].totalGifts += giftCoins;
      room.topFans[existingFanIdx].score += giftCoins;
    } else {
      room.topFans.push({
        userId: sId,
        name: sName,
        avatar: sAvatar,
        totalGifts: giftCoins,
        score: giftCoins,
      });
    }

    // Sort top fans descending
    room.topFans.sort((a, b) => b.totalGifts - a.totalGifts);
    if (room.topFans.length > 5) {
      room.topFans = room.topFans.slice(0, 5);
    }

    // Create celebratory gift chat message
    const giftMessage: IRoomMessage = {
      id: `gift-${Date.now()}`,
      user: sName,
      userId: sId.toString(),
      avatar: sAvatar,
      badge: 'Gifter',
      badgeType: 'diamond',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text: `sent ${icon || '🎁'} ${giftName || 'Gift'} (${giftCoins} Coins) to Host! 🎉`,
      createdAt: new Date(),
    };

    room.messages.push(giftMessage);
    if (room.messages.length > 100) {
      room.messages.shift();
    }

    await room.save();

    res.json({
      success: true,
      message: 'Gift sent successfully! 🎁',
      data: {
        message: giftMessage,
        flameScore: room.flameScore,
        remainingCoins: senderUser ? senderUser.coins : 0,
        topFans: room.topFans,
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

    const uId = userId || req.user?.id || 'anon';
    const uName = name || req.user?.fullName || req.user?.username || 'Guest';

    if (!room.speakRequests.some((r) => r.userId === uId)) {
      room.speakRequests.push({
        userId: uId,
        name: uName,
        avatar: avatar || req.user?.avatar,
        requestedAt: new Date(),
      });
      await room.save();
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

// Seed initial realistic voice party rooms if database is empty
const seedInitialVoiceRoomsIfNeeded = async (): Promise<void> => {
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
 * Get active room list (with Country, Category, Tag and Search filters)
 */
export const getRoomList = async (req: Request, res: Response): Promise<void> => {
  try {
    await seedInitialVoiceRoomsIfNeeded();

    const { country, category, tag, search, status, isFeatured } = req.query;

    const filter: any = {};

    if (status && status !== 'all') {
      filter.status = status;
    } else if (!status) {
      filter.status = 'active';
    }

    if (country && country !== 'All') {
      filter.country = new RegExp(`^${country}$`, 'i');
    }

    if (category && category !== 'all' && category !== 'All') {
      filter.category = new RegExp(`^${category}$`, 'i');
    }

    if (tag && tag !== 'all' && tag !== 'All') {
      filter.$or = [
        { tag: new RegExp(`^${tag}$`, 'i') },
        { category: new RegExp(`^${tag}$`, 'i') },
      ];
    }

    if (isFeatured === 'true' || (isFeatured as any) === true) {
      filter.isFeatured = true;
    }

    if (search) {
      const searchRegex = new RegExp(search as string, 'i');
      filter.$or = [
        { title: searchRegex },
        { 'hostInfo.name': searchRegex },
        { 'hostInfo.username': searchRegex },
        { category: searchRegex },
        { tag: searchRegex },
        { roomId: searchRegex },
      ];
    }

    const rooms = await Room.find(filter).sort({ flameScore: -1, createdAt: -1 }).limit(50);

    const formattedRooms = rooms.map((r) => {
      const occupiedSeats = r.seats.filter((s) => !s.isEmpty || s.avatar != null || s.isHost).length;
      const totalSeats = r.micCount || 9;
      const seatAvatars = r.seats
        .filter((s) => s.avatar && s.avatar.trim().length > 0)
        .map((s) => s.avatar as string);

      return {
        id: r._id,
        roomId: r.roomId,
        name: r.hostInfo?.name || 'WinLive Host',
        hostName: r.hostInfo?.name || 'WinLive Host',
        username: r.hostInfo?.username || 'host',
        avatar: r.hostInfo?.avatar || r.image,
        title: r.title || `${r.hostInfo?.name}'s Party Room`,
        tag: r.tag || r.category || 'Party',
        category: r.category || 'Party',
        country: r.country || 'Bangladesh',
        listeners: formatListenersCount(r.viewerCount || 1),
        viewerCount: r.viewerCount || 1,
        seats: `${occupiedSeats}/${totalSeats}`,
        occupiedSeats,
        seatCount: totalSeats,
        seatAvatars: seatAvatars.length > 0 ? seatAvatars : [r.hostInfo?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80'],
        image: r.image || r.settings?.cover || r.hostInfo?.avatar || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80',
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
export const createRoomAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, username, title, category, tag, country, micCount, image, isFeatured, flameScore, viewerCount } = req.body;

    const roomId = req.body.roomId || `${Math.floor(1000000 + Math.random() * 9000000)}`;

    let hostUser = await User.findOne({});
    const defaultHostId = hostUser ? hostUser._id : new mongoose.Types.ObjectId();

    const hostInfo = {
      name: name || 'WinLive Host',
      username: username || 'host',
      avatar: image || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300&auto=format&fit=crop&q=80',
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
    const { name, title, category, tag, country, status, isFeatured, flameScore, viewerCount, image } = req.body;

    const room = await Room.findOne({ $or: [{ roomId }, { _id: mongoose.isValidObjectId(roomId) ? roomId : null }] });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    if (title !== undefined) room.title = title;
    if (category !== undefined) room.category = category;
    if (tag !== undefined) room.tag = tag;
    if (country !== undefined) room.country = country;
    if (status !== undefined) room.status = status;
    if (isFeatured !== undefined) room.isFeatured = isFeatured;
    if (flameScore !== undefined) room.flameScore = Number(flameScore);
    if (viewerCount !== undefined) room.viewerCount = Number(viewerCount);
    if (image !== undefined) room.image = image;

    if (name && room.hostInfo) {
      room.hostInfo.name = name;
    }

    await room.save();

    res.json({
      success: true,
      message: 'Room updated successfully 🌟',
      data: room,
    });
  } catch (error: any) {
    console.error('Error in updateRoomAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Admin: Delete / End Voice Party Room
 */
export const deleteRoomAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    const result = await Room.findOneAndDelete({ $or: [{ roomId }, { _id: mongoose.isValidObjectId(roomId) ? roomId : null }] });
    if (!result) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    res.json({
      success: true,
      message: 'Room deleted successfully',
      data: result,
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


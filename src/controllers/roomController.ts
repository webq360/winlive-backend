import { Request, Response } from 'express';
import { Room, IRoom, ISeat, IRoomMessage } from '../models/Room';
import { User } from '../models/User';
import mongoose from 'mongoose';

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
      avatar: userFallback?.avatar || userFallback?.userAvatar || hostUser?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300&auto=format&fit=crop&q=80',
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
            text: 'Welcome to the live voice chat room! 🎙️🔥',
            createdAt: new Date(),
          },
        ],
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

/**
 * Get active room list
 */
export const getRoomList = async (_req: Request, res: Response): Promise<void> => {
  try {
    const rooms = await Room.find({ status: 'active' }).sort({ flameScore: -1 }).limit(20);
    res.json({
      success: true,
      data: rooms,
    });
  } catch (error: any) {
    console.error('Error in getRoomList:', error);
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


import { Response } from 'express';
import mongoose from 'mongoose';
import { RtcTokenBuilder, RtcRole } from 'agora-token';
import { Room } from '../models/Room';
import { User } from '../models/User';

/**
 * Start Live Broadcast
 * Creates/updates room and starts Agora stream
 */
export const startLive = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId, userId, userName, title, description } = req.body;

    if (!roomId || !userId || !userName) {
      res.status(400).json({ 
        success: false, 
        message: 'Missing required fields',
      });
      return;
    }

    // Look up host user safely without throwing CastError
    let hostUser = null;
    let hostObjectId: mongoose.Types.ObjectId;
    if (mongoose.Types.ObjectId.isValid(userId)) {
      hostUser = await User.findById(userId);
      hostObjectId = new mongoose.Types.ObjectId(userId);
    } else {
      hostUser = await User.findOne({ $or: [{ userId }, { username: userId }] });
      hostObjectId = hostUser ? (hostUser._id as mongoose.Types.ObjectId) : new mongoose.Types.ObjectId();
    }

    // Find or create room
    let room = await Room.findOne({ roomId });
    
    if (!room) {
      room = new Room({
        roomId,
        title: title || `${userName}'s Live Stream`,
        description: description || '',
        category: 'Live',
        host: hostObjectId,
        owner: hostObjectId,
        hostInfo: {
          name: userName,
          username: hostUser?.username || userName,
          avatar: hostUser?.avatar || null,
          displayId: hostUser?.userId?.toString() || roomId,
          level: hostUser?.level || 1,
        },
        isLive: true,
        startedAt: new Date(),
        viewers: [userId],
        viewerCount: 1,
        seats: Array.from({ length: 4 }, (_, i) => ({
          seatNumber: i,
          label: i === 0 ? 'Host' : `Seat ${i}`,
          isHost: i === 0,
          userId: i === 0 ? userId : null,
          name: i === 0 ? userName : `Seat ${i}`,
          avatar: i === 0 ? hostUser?.avatar : null,
          isEmpty: i !== 0,
          isMicOn: i === 0,
          isLocked: false,
          score: '0',
        })),
      });
    } else {
      room.isLive = true;
      room.startedAt = new Date();
      if (title) room.title = title;
      if (description) room.description = description;
      if (!room.viewers.includes(userId)) {
        room.viewers.push(userId);
      }
      room.viewerCount = room.viewers.length;

      // Ensure 3 guest seats exist
      if (!room.seats || room.seats.length !== 4) {
        room.seats = Array.from({ length: 4 }, (_, i) => ({
          seatNumber: i,
          label: i === 0 ? 'Host' : `Seat ${i}`,
          isHost: i === 0,
          userId: i === 0 ? userId : null,
          name: i === 0 ? userName : `Seat ${i}`,
          avatar: i === 0 ? hostUser?.avatar : null,
          isEmpty: i !== 0,
          isMicOn: i === 0,
          isLocked: false,
          score: '0',
        }));
      }
    }

    await room.save();

    // Generate real Agora RTC token
    const appId = process.env.AGORA_APP_ID || '160e68bd6df842daae6bfd7a875302c1';
    const appCertificate = process.env.AGORA_APP_CERTIFICATE || '64869863af7541b89fecf359c04db623';

    let uid = 0;
    const num = parseInt(userId, 10);
    if (!isNaN(num) && num > 0) {
      uid = num % 4294967295;
    } else {
      let hash = 0;
      for (let i = 0; i < userId.length; i++) {
        hash = (hash << 5) - hash + userId.charCodeAt(i);
        hash |= 0;
      }
      uid = Math.abs(hash) % 2147483647;
    }

    const expireTimeInSeconds = 86400;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const privilegeExpiredTs = currentTimestamp + expireTimeInSeconds;

    let agoraToken = '';
    try {
      agoraToken = RtcTokenBuilder.buildTokenWithUid(
        appId,
        appCertificate,
        roomId,
        uid,
        RtcRole.PUBLISHER,
        privilegeExpiredTs,
        privilegeExpiredTs
      );
    } catch (tokenErr) {
      console.warn('Fallback Agora token:', tokenErr);
      agoraToken = `agora_${roomId}_${uid}_${Date.now()}`;
    }

    res.json({
      success: true,
      message: 'Live stream started',
      data: {
        roomId,
        agoraToken,
        agoraAppId: appId,
        agoraChannel: roomId,
        uid,
      },
    });

    console.log(`🔴 [Live] Stream started - Room: ${roomId}, Host: ${userName}`);
  } catch (error: any) {
    console.error('Error starting live:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Stop Live Broadcast
 */
export const stopLive = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    room.isLive = false;
    room.endedAt = new Date();
    room.viewers = [];
    room.viewerCount = 0;

    // Clear all seats
    room.seats = room.seats.map(s => ({
      ...s,
      userId: null,
      isEmpty: true,
      isMicOn: false,
    }));

    await room.save();

    // Broadcast stream-ended event to all connected sockets
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'stream-ended', {
        roomId,
        timestamp: new Date(),
      });
    }

    res.json({
      success: true,
      message: 'Live stream ended',
      data: { roomId },
    });

    console.log(`⚪ [Live] Stream ended - Room: ${roomId}`);
  } catch (error: any) {
    console.error('Error stopping live:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get Live Streams List
 */
export const getLiveStreams = async (_req: any, res: Response): Promise<void> => {
  try {
    const streams = await Room.find({ isLive: true })
      .select('roomId title description hostInfo viewerCount startedAt settings category host')
      .sort({ startedAt: -1 })
      .limit(30);

    res.json({
      success: true,
      data: streams,
    });
  } catch (error: any) {
    console.error('Error fetching live streams:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get Live Stream Details
 */
export const getLiveStreamDetails = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    const room = await Room.findOne({ roomId });
    if (!room || !room.isLive) {
      res.status(404).json({ success: false, message: 'Live stream not found' });
      return;
    }

    res.json({
      success: true,
      data: {
        roomId,
        title: room.title,
        description: room.description,
        hostInfo: room.hostInfo,
        viewerCount: room.viewerCount,
        viewers: room.viewers,
        startedAt: room.startedAt,
        seats: room.seats,
      },
    });
  } catch (error: any) {
    console.error('Error fetching live details:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Update Live Stream Info
 */
export const updateLiveStream = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId, userId } = req.params;
    const { title, description } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    if (room.host?.toString() !== userId) {
      res.status(403).json({ success: false, message: 'Only host can update' });
      return;
    }

    if (title) room.title = title;
    if (description) room.description = description;

    await room.save();

    res.json({
      success: true,
      message: 'Live stream updated',
      data: { roomId, title: room.title, description: room.description },
    });
  } catch (error: any) {
    console.error('Error updating live stream:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Join Live Stream
 */
export const joinLiveStream = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId, userId, userName } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room || !room.isLive) {
      res.status(404).json({ success: false, message: 'Live stream not found' });
      return;
    }

    if (!room.viewers.includes(userId)) {
      room.viewers.push(userId);
      room.viewerCount = room.viewers.length;
      await room.save();
    }

    // Broadcast viewer count to room via socket
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'viewer-count-updated', {
        roomId,
        viewerCount: room.viewerCount,
      });
    }

    // Generate viewer Agora token
    const appId = process.env.AGORA_APP_ID || '160e68bd6df842daae6bfd7a875302c1';
    const appCertificate = process.env.AGORA_APP_CERTIFICATE || '64869863af7541b89fecf359c04db623';

    let uid = 0;
    const num = parseInt(userId, 10);
    if (!isNaN(num) && num > 0) {
      uid = num % 4294967295;
    } else {
      let hash = 0;
      const str = userId || `viewer_${Date.now()}`;
      for (let i = 0; i < str.length; i++) {
        hash = (hash << 5) - hash + str.charCodeAt(i);
        hash |= 0;
      }
      uid = Math.abs(hash) % 2147483647;
    }

    const expireTimeInSeconds = 86400;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const privilegeExpiredTs = currentTimestamp + expireTimeInSeconds;

    let agoraToken = '';
    try {
      agoraToken = RtcTokenBuilder.buildTokenWithUid(
        appId,
        appCertificate,
        roomId,
        uid,
        RtcRole.PUBLISHER,
        privilegeExpiredTs,
        privilegeExpiredTs
      );
    } catch (tokenErr) {
      console.warn('Fallback viewer Agora token:', tokenErr);
      agoraToken = `agora_${roomId}_${uid}_${Date.now()}`;
    }

    res.json({
      success: true,
      message: 'Joined live stream',
      data: {
        roomId,
        viewerCount: room.viewerCount,
        seats: room.seats,
        agoraToken,
        agoraAppId: appId,
        agoraChannel: roomId,
        uid,
      },
    });

    console.log(`👤 [Live] User joined - Room: ${roomId}, User: ${userName}`);
  } catch (error: any) {
    console.error('Error joining live stream:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Leave Live Stream
 */
export const leaveLiveStream = async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId, userId } = req.body;

    const room = await Room.findOne({ roomId });
    if (!room) {
      res.status(404).json({ success: false, message: 'Room not found' });
      return;
    }

    room.viewers = room.viewers.filter(id => id !== userId);
    room.viewerCount = room.viewers.length;

    // Clear user's seats
    room.seats = room.seats.map(s => {
      if (s.userId?.toString() === userId) {
        return {
          ...s,
          userId: null,
          isEmpty: true,
          isMicOn: false,
        };
      }
      return s;
    });

    await room.save();

    // Broadcast viewer count to room via socket
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'viewer-count-updated', {
        roomId,
        viewerCount: room.viewerCount,
      });
    }

    res.json({
      success: true,
      message: 'Left live stream',
    });

    console.log(`👋 [Live] User left - Room: ${roomId}`);
  } catch (error: any) {
    console.error('Error leaving live stream:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

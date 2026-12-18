import { getRoomIdentity, isRoomOwner, liveDiscoveryFilter, roomAccessDenial, roomAccessQuery } from '../utils/roomAccess';
import { Response } from 'express';
import mongoose from 'mongoose';
import { RtcTokenBuilder, RtcRole } from 'agora-token';
import { Room } from '../models/Room';
import { User } from '../models/User';
import { recordHostWorkMinutes } from '../utils/hostWorkTracker';

/**
 * Safely convert a user identifier (numeric string, MongoDB ObjectId, or username)
 * into a unique 32-bit positive non-zero integer for Agora RTC.
 * Avoids parseInt("6...", 10) returning 6 for all MongoDB ObjectIds.
 */
export const generateAgoraUid = (identifier?: string | null): number => {
  if (!identifier) {
    return Math.floor(100000 + Math.random() * 899999);
  }
  const str = String(identifier).trim();
  if (/^\d+$/.test(str)) {
    const num = parseInt(str, 10);
    if (num > 0 && num <= 4294967295) {
      return num;
    }
  }
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) + str.charCodeAt(i);
    hash |= 0;
  }
  const positive = Math.abs(hash);
  return (positive % 2147483647) + 1;
};

/**
 * Start Live Broadcast
 * Creates/updates room and starts Agora stream
 */
export const startLive = async (req: any, res: Response): Promise<void> => {
  try {
    const {
      roomId, userName, title, description,
      liveAudience = 'public', liveMinimumAge = 0, liveEffect = 'none', initialMicOn = true,
    } = req.body;
    const userId = req.user?.id || req.body.userId;

    if (!roomId || !userId || !userName) {
      res.status(400).json({ 
        success: false, 
        message: 'Missing required fields',
      });
      return;
    }

    if (!['public', 'followers'].includes(liveAudience) ||
        ![0, 13, 16, 18, 21, 25].includes(liveMinimumAge) ||
        (typeof liveEffect !== 'string' || (!['none', 'warm', 'cool', 'vivid', 'noir', 'golden'].includes(liveEffect) && !/^nature([1-9]|[12][0-9]|30)$/.test(liveEffect))) ||
        typeof initialMicOn !== 'boolean') {
      res.status(400).json({ success: false, message: 'Choose valid audience, age and filter settings' });
      return;
    }

    const appId = process.env.AGORA_APP_ID || '';
    const appCertificate = process.env.AGORA_APP_CERTIFICATE || '';
    if (!appId || !appCertificate) {
      res.status(500).json({ success: false, message: 'Agora configuration missing on server' });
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

    // Calculate unique 32-bit Agora UID for host
    let uid = 0;
    if (hostUser?.userId && typeof hostUser.userId === 'number' && hostUser.userId > 0) {
      uid = hostUser.userId;
    } else {
      uid = generateAgoraUid(userId);
    }

    // Find or create room
    let room = await Room.findOne({ roomId });
    
    if (room && !isRoomOwner(room, { id: String(userId), displayId: hostUser?.userId?.toString() })) {
      res.status(403).json({ success: false, message: 'Only the room owner can start a broadcast' });
      return;
    }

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
          displayId: hostUser?.userId?.toString() || hostUser?._id?.toString() || String(userId),
          level: hostUser?.level || 1,
        },
        hostAgoraUid: uid,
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
      room.status = 'active';
      room.startedAt = new Date();
      room.hostAgoraUid = uid;
      if (title) room.title = title;
      if (typeof description === 'string') room.description = description;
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

    room.liveAudience = liveAudience;
    room.liveMinimumAge = liveMinimumAge;
    room.liveEffect = liveEffect;
    room.liveVisualEffect = 'none';
    room.liveEffectIntensity = 0.5;
    room.liveSticker = 'none';
    room.liveStickerX = 0.5;
    room.liveStickerY = 0.225;
    room.liveStickerScale = 1;
    room.liveStickerRotation = 0;
    room.liveImageUrl = null;
    room.liveImageX = 0.78;
    room.liveImageY = 0.36;
    room.liveImageScale = 1;
    const hostSeat = room.seats.find(seat => seat.isHost);
    if (hostSeat) {
      hostSeat.userId = userId;
      hostSeat.name = userName;
      hostSeat.isEmpty = false;
      hostSeat.isMicOn = initialMicOn;
    }

    // Generate real Agora RTC token
    const expireTimeInSeconds = 86400;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const privilegeExpiredTs = currentTimestamp + expireTimeInSeconds;

    const agoraToken = RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      roomId,
      uid,
      RtcRole.PUBLISHER,
      privilegeExpiredTs,
      privilegeExpiredTs
    );

    await room.save();

    // Broadcast live-stream-started event globally to home screen feeds
    const socketService = (global as any).socketService;
    if (socketService) {
      const announcement = liveAudience === 'public' && liveMinimumAge === 0 ? {
        roomId,
        title: room.title,
        hostInfo: room.hostInfo,
        viewerCount: room.viewerCount,
        timestamp: new Date(),
      } : {};
      socketService.io?.emit('live-stream-started', announcement);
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
        hostAgoraUid: uid,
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
    if (!isRoomOwner(room, await getRoomIdentity(req))) {
      res.status(403).json({ success: false, message: 'Only the host can end this broadcast' });
      return;
    }
    if (!room.isLive) {
      res.json({ success: true, data: { roomId } });
      return;
    }

    const endedAt = new Date();
    const elapsedLiveMins = room.startedAt
      ? Math.max(1, Math.round((endedAt.getTime() - new Date(room.startedAt).getTime()) / 60000))
      : 0;

    const ended = await Room.updateOne(
      { _id: room._id, isLive: true, startedAt: room.startedAt },
      { $set: {
        isLive: false,
        status: 'ended',
        endedAt,
        viewers: [],
        viewerCount: 0,
        broadcastBeanEarnings: [],
        liveImageUrl: null,
        liveImageX: 0.78,
        liveImageY: 0.36,
        liveImageScale: 1,
        'seats.$[].userId': null,
        'seats.$[].isEmpty': true,
        'seats.$[].isMicOn': false,
        'seats.$[].beansReceived': 0,
      } },
    );
    if (!ended.modifiedCount) {
      res.json({ success: true, data: { roomId } });
      return;
    }

    if (elapsedLiveMins > 0 && (room.host || room.owner)) {
      await recordHostWorkMinutes(room.host || room.owner, 'live', elapsedLiveMins, endedAt);
    }

    // Broadcast stream-ended event to room and globally to all home screens
    const socketService = (global as any).socketService;
    if (socketService) {
      socketService.broadcastToRoom(roomId, 'stream-ended', {
        roomId,
        timestamp: new Date(),
      });
      socketService.io?.emit('live-stream-ended', room.liveAudience !== 'followers' && !room.liveMinimumAge ? {
        roomId,
        timestamp: new Date(),
      } : {});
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
export const getLiveStreams = async (req: any, res: Response): Promise<void> => {
  try {
    const filter: any = {
      isLive: true,
      status: { $ne: 'ended' },
      $and: [
        { $or: [{ endedAt: null }, { endedAt: { $exists: false } }] },
        liveDiscoveryFilter(await getRoomIdentity(req)),
      ],
    };
    res.set('Cache-Control', 'private, no-store');
    const { country } = req.query;
    if (country && country !== 'All') {
      const escapedCountry = String(country).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.country = new RegExp(`^${escapedCountry}$`, 'i');
    }

    const rawStreams = await Room.find(filter)
      .select('roomId title description hostInfo viewerCount startedAt settings category host country liveEffect liveVisualEffect liveEffectIntensity liveSticker liveStickerX liveStickerY liveStickerScale liveStickerRotation liveImageUrl liveImageX liveImageY liveImageScale')
      .sort({ startedAt: -1 })
      .limit(30);

    // Auto-clean stale rooms where the broadcaster is no longer connected (e.g. after server restart/crash)
    const socketService = req.app?.get?.('socketService');
    const staleCutoff = Date.now() - 90_000;
    const staleRoomIds: string[] = [];
    const streams = rawStreams.filter((stream) => {
      const startedMs = stream.startedAt ? new Date(stream.startedAt).getTime() : 0;
      if (startedMs < staleCutoff && socketService && !socketService.isBroadcasterConnected(stream.roomId)) {
        staleRoomIds.push(stream.roomId);
        return false;
      }
      return true;
    });

    if (staleRoomIds.length > 0) {
      Room.updateMany(
        { roomId: { $in: staleRoomIds }, isLive: true },
        {
          $set: {
            isLive: false,
            status: 'ended',
            endedAt: new Date(),
            viewers: [],
            viewerCount: 0,
          },
        }
      ).catch((err) => console.error('Failed to clean stale live rooms:', err));
    }

    const hostIds = streams.map((stream) => stream.host).filter(Boolean);
    const hosts = await User.find({ _id: { $in: hostIds } }).select('_id fullName avatar equippedFrame').lean();
    const hostProfiles = new Map(hosts.map((host) => [String(host._id), host]));
    const enriched = streams.map((stream) => {
      const data = stream.toObject();
      const profile = hostProfiles.get(String(stream.host));
      return { ...data, hostInfo: { ...data.hostInfo, name: profile?.fullName || data.hostInfo?.name, avatar: profile?.avatar || data.hostInfo?.avatar, avatarFrame: profile?.equippedFrame?.image || data.hostInfo?.avatarFrame || null } };
    });
    res.json({
      success: true,
      data: enriched,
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

    const room = await roomAccessQuery(roomId);
    if (!room || !room.isLive) {
      res.status(404).json({ success: false, message: 'Live stream not found' });
      return;
    }
    const denial = roomAccessDenial(room, await getRoomIdentity(req), req.get('X-Room-Access'));
    if (denial) {
      res.status(denial.status).json({ success: false, message: denial.message });
      return;
    }

    const hostAgoraUid = room.hostAgoraUid || (room.seats?.[0]?.userId ? generateAgoraUid(String(room.seats[0].userId)) : (room.host ? generateAgoraUid(String(room.host)) : null));

    res.json({
      success: true,
      data: {
        roomId,
        title: room.title,
        description: room.description,
        host: (room.host || room.owner)?.toString(),
        hostInfo: room.hostInfo,
        hostAgoraUid,
        liveEffect: room.liveEffect,
        liveVisualEffect: room.liveVisualEffect,
        liveEffectIntensity: room.liveEffectIntensity,
        liveSticker: room.liveSticker,
        liveStickerX: room.liveStickerX, liveStickerY: room.liveStickerY,
        liveStickerScale: room.liveStickerScale, liveStickerRotation: room.liveStickerRotation,
        liveImageUrl: room.liveImageUrl,
        liveImageX: room.liveImageX,
        liveImageY: room.liveImageY,
        liveImageScale: room.liveImageScale,
        viewerCount: room.viewerCount,
        viewers: room.viewers,
        startedAt: room.startedAt,
        seats: room.seats,
        messages: room.messages || [],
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

    const effectiveUserId = req.user?.id || userId;
    if (room.host?.toString() !== effectiveUserId?.toString() && room.owner?.toString() !== effectiveUserId?.toString()) {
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
    const roomId = req.params.roomId || req.body.roomId;
    const { userName } = req.body;
    const userId = req.user.id;

    const appId = process.env.AGORA_APP_ID || '';
    const appCertificate = process.env.AGORA_APP_CERTIFICATE || '';
    if (!appId || !appCertificate) {
      res.status(500).json({ success: false, message: 'Agora configuration missing on server' });
      return;
    }

    const room = await roomAccessQuery(roomId);
    if (!room || !room.isLive) {
      res.status(404).json({ success: false, message: 'Live stream not found' });
      return;
    }
    const denial = roomAccessDenial(room, await getRoomIdentity(req), req.get('X-Room-Access'));
    if (denial) {
      res.status(denial.status).json({ success: false, message: denial.message });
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

    // Look up viewer user safely
    let viewerUser = null;
    if (mongoose.Types.ObjectId.isValid(userId)) {
      viewerUser = await User.findById(userId);
    } else {
      viewerUser = await User.findOne({ $or: [{ userId }, { username: userId }] });
    }

    let uid = 0;
    if (viewerUser?.userId && typeof viewerUser.userId === 'number' && viewerUser.userId > 0) {
      uid = viewerUser.userId;
    } else {
      uid = generateAgoraUid(userId);
    }

    // Determine host's Agora UID
    const hostAgoraUid = room.hostAgoraUid || (room.seats?.[0]?.userId ? generateAgoraUid(String(room.seats[0].userId)) : (room.host ? generateAgoraUid(String(room.host)) : 100001));

    // CRITICAL GUARD: Ensure viewer UID NEVER matches host Agora UID!
    if (uid === hostAgoraUid) {
      uid = (uid + 500000) % 2147483647;
    }

    const expireTimeInSeconds = 86400;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const privilegeExpiredTs = currentTimestamp + expireTimeInSeconds;

    const agoraToken = RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      roomId,
      uid,
      RtcRole.SUBSCRIBER,
      privilegeExpiredTs,
      privilegeExpiredTs
    );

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
        hostAgoraUid,
        liveEffect: room.liveEffect,
        liveVisualEffect: room.liveVisualEffect,
        liveEffectIntensity: room.liveEffectIntensity,
        liveSticker: room.liveSticker,
        liveStickerX: room.liveStickerX, liveStickerY: room.liveStickerY,
        liveStickerScale: room.liveStickerScale, liveStickerRotation: room.liveStickerRotation,
        liveImageUrl: room.liveImageUrl,
        liveImageX: room.liveImageX,
        liveImageY: room.liveImageY,
        liveImageScale: room.liveImageScale,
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

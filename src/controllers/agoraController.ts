import { Request, Response } from 'express';
import { RtcTokenBuilder, RtcRole } from 'agora-token';
import { sendSuccess, sendError } from '../utils/response';
import { generateAgoraUid } from './liveController';
import { Room } from '../models/Room';
import { User } from '../models/User';

/**
 * Generate Agora RTC token for live voice chat room
 * Route: GET /api/rooms/:roomId/agora-token
 */
export const getAgoraToken = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const appId = process.env.AGORA_APP_ID || '';
    const appCertificate = process.env.AGORA_APP_CERTIFICATE || '';

    if (!appId || !appCertificate) {
      sendError(res, 500, 'Agora configuration missing on server');
      return;
    }

    if (!roomId) {
      sendError(res, 400, 'Room ID is required');
      return;
    }

    const requesterId = (req as any).user?.id || (req as any).user?._id;
    const requesterRole = (req as any).user?.role;
    const roleParam = (req.query.role as string || '').toLowerCase();
    const wantsPublisher = roleParam === 'publisher' || roleParam === 'broadcaster';

    // Only grant RtcRole.PUBLISHER if caller is an admin, room owner/host, or currently holding a mic seat
    let role = RtcRole.SUBSCRIBER;
    if (wantsPublisher && requesterId) {
      if (requesterRole === 'admin' || requesterRole === 'superadmin') {
        role = RtcRole.PUBLISHER;
      } else {
        const room = await Room.findOne({ roomId }).select('owner host seats roomAdmins').lean();
        if (!room) {
          // Brand new room creation/start by authenticated user
          role = RtcRole.PUBLISHER;
        } else {
          const reqUser = await User.findById(requesterId).select('userId username').lean().catch(() => null);
          const candidateIds = new Set(
            [
              String(requesterId),
              reqUser?.userId ? String(reqUser.userId) : '',
              reqUser?.username || '',
            ].filter(Boolean)
          );
          const isHostOrOwner =
            (room.owner && candidateIds.has(String(room.owner))) ||
            (room.host && candidateIds.has(String(room.host)));
          const isSeated = Array.isArray(room.seats) && room.seats.some(
            (s: any) => !s.isEmpty && s.userId && candidateIds.has(String(s.userId))
          );
          const isRoomAdmin = Array.isArray(room.roomAdmins) && room.roomAdmins.some(
            (a: any) => a.userId && candidateIds.has(String(a.userId))
          );
          if (isHostOrOwner || isSeated || isRoomAdmin) {
            role = RtcRole.PUBLISHER;
          }
        }
      }
    }

    // UID: Numeric UID (0 allows Agora to auto-assign or custom 32-bit integer)
    let uid = 0;
    if (req.query.uid) {
      const parsedUid = parseInt(req.query.uid as string, 10);
      if (!isNaN(parsedUid) && parsedUid >= 0) {
        uid = parsedUid;
      }
    } else if (req.query.userId) {
      uid = generateAgoraUid(req.query.userId as string);
    }

    // Expiration: 24 hours (86400 seconds)
    const expireTimeInSeconds = 86400;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const privilegeExpiredTs = currentTimestamp + expireTimeInSeconds;

    const token = RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      roomId,
      uid,
      role,
      privilegeExpiredTs,
      privilegeExpiredTs
    );

    sendSuccess(res, 200, 'Agora RTC token generated successfully', {
      appId,
      token,
      channelName: roomId,
      uid,
      role: role === RtcRole.PUBLISHER ? 'publisher' : 'subscriber',
      expiresIn: expireTimeInSeconds,
    });
  } catch (error: any) {
    console.error('Error generating Agora token:', error);
    sendError(res, 500, 'Failed to generate Agora token', error.message);
  }
};


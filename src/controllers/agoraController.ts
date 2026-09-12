import { Request, Response } from 'express';
import { RtcTokenBuilder, RtcRole } from 'agora-token';
import { sendSuccess, sendError } from '../utils/response';

/**
 * Generate Agora RTC token for live voice chat room
 * Route: GET /api/rooms/:roomId/agora-token
 */
export const getAgoraToken = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;
    const appId = process.env.AGORA_APP_ID || '160e68bd6df842daae6bfd7a875302c1';
    const appCertificate = process.env.AGORA_APP_CERTIFICATE || '64869863af7541b89fecf359c04db623';

    if (!roomId) {
      sendError(res, 400, 'Room ID is required');
      return;
    }

    // Role: publisher (1) or subscriber (2)
    const roleParam = (req.query.role as string || '').toLowerCase();
    const role = (roleParam === 'publisher' || roleParam === 'broadcaster')
      ? RtcRole.PUBLISHER
      : RtcRole.SUBSCRIBER;

    // UID: Numeric UID (0 allows Agora to auto-assign or custom 32-bit integer)
    let uid = 0;
    if (req.query.uid) {
      const parsedUid = parseInt(req.query.uid as string, 10);
      if (!isNaN(parsedUid) && parsedUid >= 0) {
        uid = parsedUid;
      }
    } else if (req.query.userId) {
      // Convert string userId hash to 32-bit positive integer if numeric not directly provided
      const str = req.query.userId as string;
      const num = parseInt(str, 10);
      if (!isNaN(num) && num > 0) {
        uid = num % 4294967295;
      } else {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
          hash = (hash << 5) - hash + str.charCodeAt(i);
          hash |= 0;
        }
        uid = Math.abs(hash) % 2147483647;
      }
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


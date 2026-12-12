import { Request, Response } from 'express';
import { RtcTokenBuilder, RtcRole } from 'agora-token';
import { sendSuccess, sendError } from '../utils/response';
import { generateAgoraUid } from './liveController';
import { getRoomIdentity, isRoomOwner, matchesRoomIdentity, roomAccessDenial, roomAccessQuery } from '../utils/roomAccess';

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

    const identity = await getRoomIdentity(req);
    const room = await roomAccessQuery(roomId);
    if (!room) {
      sendError(res, 404, 'Room not found');
      return;
    }
    const denial = roomAccessDenial(room, identity, req.get('X-Room-Access'));
    if (denial) {
      res.status(denial.status).json({ success: false, ...denial });
      return;
    }
    const roleParam = String(req.query.role || '').toLowerCase();
    const wantsPublisher = roleParam === 'publisher' || roleParam === 'broadcaster';

    const seat = room.seats.find(s => !s.isEmpty && matchesRoomIdentity(identity, s.userId));
    const canPublish = seat?.isMicOn === true || (room.isLive && isRoomOwner(room, identity));
    const role = wantsPublisher && canPublish ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;
    const uid = generateAgoraUid(identity.id);
    const expireTimeInSeconds = 300;

    const token = RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      roomId,
      uid,
      role,
      expireTimeInSeconds,
      expireTimeInSeconds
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


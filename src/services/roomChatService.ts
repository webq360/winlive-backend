import { randomUUID } from 'crypto';
import { Room, IRoomMessage } from '../models/Room';
import { User } from '../models/User';
import { canManageRoom, isRoomOwner, RoomIdentity } from '../utils/roomAccess';
import { RoomActionError } from '../utils/roomActionError';

export async function postRoomMessage(
  roomId: string, identity: RoomIdentity, input: { id?: unknown; text?: unknown; imageUrl?: unknown }
) {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (text.length > 500 || (!text && !input.imageUrl)) {
    throw new RoomActionError(400, 'Enter a message of up to 500 characters');
  }
  let imageUrl: string | undefined;
  if (input.imageUrl != null) {
    try {
      if (typeof input.imageUrl !== 'string' || input.imageUrl.length > 2048) throw new Error();
      const url = new URL(input.imageUrl);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error();
      imageUrl = url.toString();
    } catch {
      throw new RoomActionError(400, 'Upload the photo before sending it');
    }
  }
  const [room, user] = await Promise.all([
    Room.findOne({ roomId }).select('owner host hostInfo roomAdmins'),
    User.findById(identity.id).select('fullName username avatar country equippedFrame equippedSpecialBadge gender isVerifiedHost isHost isBD isBDM isAgencyOwner isCoinSeller').lean(),
  ]);
  if (!room || !user) throw new RoomActionError(404, 'Room or sender not found');
  const role = isRoomOwner(room, identity) ? 'Host'
    : canManageRoom(room, identity) ? 'Admin'
    : user.isBDM ? 'BDM'
    : user.isBD ? 'BD'
    : user.isCoinSeller ? 'Coin Seller'
    : user.isAgencyOwner ? 'Agency'
    : user.isHost ? 'Host' : null;
  const now = new Date();
  const id = typeof input.id === 'string' && /^[\w-]{1,128}$/.test(input.id) ? input.id : randomUUID();
  const message: IRoomMessage = {
    id, userId: identity.id, user: user.fullName || user.username, avatar: user.avatar,
    avatarFrame: user.equippedFrame?.image, specialBadgeUrl: user.equippedSpecialBadge?.image ?? null,
    country: user.country, gender: user.gender, isVerified: user.isVerifiedHost === true,
    isHost: isRoomOwner(room, identity) || user.isHost === true,
    isAgencyOwner: user.isAgencyOwner === true,
    isCoinSeller: user.isCoinSeller === true,
    isBDM: user.isBDM === true,
    isBD: user.isBD === true,
    badge: role, userType: role, userRole: role, badgeType: 'star',
    time: now.toISOString(), createdAt: now, text: text || 'Photo',
    type: imageUrl ? 'image' : 'public', messageType: 'public', imageUrl,
  };
  const written = await Room.updateOne(
    { _id: room._id, 'messages.id': { $ne: id } },
    { $push: { messages: { $each: [message], $slice: -100 } } }
  );
  if (!written.modifiedCount) {
    const prior = await Room.findOne({ _id: room._id }, {
      messages: { $elemMatch: { id, userId: identity.id } },
    }).lean();
    if (!prior?.messages?.[0]) throw new RoomActionError(409, 'Message ID already used');
    return prior.messages[0];
  }
  (global as any).socketService?.broadcastToRoom(roomId, 'chat-message', {
    ...message, roomId, message: message.text, userName: message.user, timestamp: message.time,
  });
  return message;
}

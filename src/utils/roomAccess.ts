import bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { IRoom, Room } from '../models/Room';
import { User } from '../models/User';
import { signRoomGrant, verifyRoomGrant } from './jwt';

export type RoomIdentity = { id: string; displayId?: string; role?: string };
type AccessRoom = Pick<IRoom, 'roomId' | 'status' | 'owner' | 'host' | 'hostInfo' |
  'isLocked' | 'lockPassword' | 'roomAdmins' | 'blacklistedUsers'>;
type Denial = { status: number; message: string; requiresPasscode?: boolean };

export const matchesRoomIdentity = (identity: RoomIdentity, id: unknown) =>
  id != null && (String(id) === identity.id || String(id) === identity.displayId);

export const isRoomOwner = (room: AccessRoom, identity: RoomIdentity) =>
  [room.owner, room.host, room.hostInfo?.displayId].some(id => matchesRoomIdentity(identity, id));

export const canManageRoom = (room: AccessRoom, identity: RoomIdentity) =>
  isRoomOwner(room, identity) || identity.role === 'admin' || identity.role === 'superadmin' ||
  Boolean(room.roomAdmins?.some(admin =>
    matchesRoomIdentity(identity, admin.userId) || matchesRoomIdentity(identity, admin.displayId)));

export function roomAccessDenial(room: AccessRoom, identity: RoomIdentity, grant: unknown): Denial | null {
  if (room.status === 'ended') return { status: 404, message: 'Room has ended' };
  if (room.blacklistedUsers?.some(user => matchesRoomIdentity(identity, user.userId))) {
    return { status: 403, message: 'You are banned from this room' };
  }
  if (!room.isLocked || canManageRoom(room, identity)) return null;
  if (room.lockPassword && verifyRoomGrant(grant, identity.id, room.roomId, lockFingerprint(room.lockPassword))) {
    return null;
  }
  return room.lockPassword
    ? { status: 403, message: 'This room requires a 4-digit passcode', requiresPasscode: true }
    : { status: 403, message: 'This room is locked by the host' };
}

// Do not put a legacy plaintext PIN or its bcrypt hash in a readable JWT claim.
const lockFingerprint = (stored: string) => createHash('sha256').update(stored).digest('hex');
const attemptWindows = new Map<string, { count: number; expires: number }>();

export const isRoomPin = (value: unknown): value is string => typeof value === 'string' && /^\d{4}$/.test(value);
export const hashRoomPin = (pin: string) => bcrypt.hash(pin, 10);

export async function authorizeRoomEntry(
  room: IRoom, identity: RoomIdentity, grant: unknown, pin: unknown
): Promise<{ denial: Denial | null; grant?: string }> {
  const denial = roomAccessDenial(room, identity, grant);
  if (!denial || !denial.requiresPasscode || !isRoomPin(pin) || !room.lockPassword) return { denial };

  const now = Date.now();
  for (const [key, window] of attemptWindows) {
    if (window.expires <= now) attemptWindows.delete(key);
  }
  const key = `${room.roomId}:${identity.id}`;
  const window = attemptWindows.get(key) ?? { count: 0, expires: now + 5 * 60_000 };
  if (window.count >= 8) return { denial: { ...denial, status: 429, message: 'Too many attempts. Try again in a few minutes.' } };
  window.count++;
  attemptWindows.set(key, window);

  const stored = room.lockPassword;
  const legacy = isRoomPin(stored);
  const valid = legacy ? pin === stored : await bcrypt.compare(pin, stored);
  if (!valid) return { denial: { ...denial, message: 'Incorrect room passcode' } };
  if (legacy) {
    const hashed = await hashRoomPin(pin);
    const outcome = await Room.updateOne({ _id: room._id, lockPassword: stored }, { $set: { lockPassword: hashed } });
    if (!outcome.modifiedCount) return { denial };
    room.lockPassword = hashed;
  }
  attemptWindows.delete(key);
  return { denial: null, grant: signRoomGrant(identity.id, room.roomId, lockFingerprint(room.lockPassword)) };
}

export async function getRoomIdentity(req: Request): Promise<RoomIdentity> {
  const auth = (req as any).user;
  const id = String(auth?.id || auth?._id || auth?.userId || '');
  const user = id ? await User.findById(id).select('userId').lean() : null;
  return { id, displayId: user?.userId == null ? undefined : String(user.userId), role: auth?.role };
}

export const roomAccessQuery = (roomId: string) => Room.findOne({ roomId }).select('+lockPassword');

export const requireRoomAccess = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const room = await roomAccessQuery(req.params.roomId);
    const denial = room
      ? roomAccessDenial(room, await getRoomIdentity(req), req.get('X-Room-Access'))
      : { status: 404, message: 'Room not found' };
    if (denial) {
      const { status, ...body } = denial;
      res.status(status).json({ success: false, ...body });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
};

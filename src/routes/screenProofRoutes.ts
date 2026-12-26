import { Router } from 'express';
import mongoose from 'mongoose';
import { authMiddleware, adminOnly } from '../middleware/auth';
import { uploadImage } from '../middleware/uploadMiddleware';
import { deleteFromLocal, uploadToLocal } from '../config/localStorage';
import { getRequestBaseUrl, isStorageConfigured } from '../config/storage';
import { Room } from '../models/Room';
import { User } from '../models/User';
import ScreenProof from '../models/ScreenProof';
import type { AuthenticatedRequest } from '../types';
import { signRoomGrant, verifyRoomGrant } from '../utils/jwt';

const router = Router();
const kinds = new Set(['voice-room', 'live-video']);

function roomFilter(kind: string, roomId: string) {
  return {
    ...(mongoose.isObjectIdOrHexString(roomId) ? { $or: [{ _id: roomId }, { roomId }] } : { roomId }),
    category: kind === 'live-video' ? 'Live' : { $ne: 'Live' },
  };
}

router.post('/:kind/rooms/:roomId/authorize', authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  const { kind, roomId } = req.params;
  const uploader = req.user?.id;
  const captureId = req.get('X-Screen-Proof-Id');
  if (!uploader || req.user?.type === 'employee' || !kinds.has(kind) || !captureId || !/^[a-zA-Z0-9-]{12,80}$/.test(captureId)) {
    return res.status(400).json({ success: false, message: 'Invalid screen proof session.' });
  }
  try {
    const room = await Room.findOne(roomFilter(kind, roomId)).select('roomId host startedAt isLive').lean();
    if (!room || String(room.host) !== uploader) {
      return res.status(403).json({ success: false, message: 'Only the host can record this room.' });
    }
    if (!isStorageConfigured()) return res.status(503).json({ success: false, message: 'Recording storage is unavailable.' });
    if (kind === 'live-video' && (!room.isLive || !room.startedAt)) {
      return res.status(409).json({ success: false, message: 'This livestream is no longer active.' });
    }
    const sessionId = kind === 'live-video' && room.startedAt ? `live-${room.startedAt.getTime()}` : captureId;
    if (await ScreenProof.exists({ kind, roomId: room.roomId, uploader, captureId: sessionId })) {
      return res.json({ success: true, data: { alreadyRecorded: true } });
    }
    return res.json({ success: true, data: { captureId: sessionId, grant: signRoomGrant(uploader, `screen-proof:${kind}:${roomId}`, sessionId) } });
  } catch (error) {
    return next(error);
  }
});

router.post('/:kind/rooms/:roomId', authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  const { kind, roomId } = req.params;
  const uploader = req.user?.id;
  const captureId = req.get('X-Screen-Proof-Id');
  if (!uploader || req.user?.type === 'employee' || !kinds.has(kind) || !captureId || !/^[a-zA-Z0-9-]{12,80}$/.test(captureId)) {
    return res.status(400).json({ success: false, message: 'Invalid screen proof upload.' });
  }
  try {
    const granted = verifyRoomGrant(req.get('X-Screen-Proof-Grant'), uploader, `screen-proof:${kind}:${roomId}`, captureId);
    const room = await Room.findOne(roomFilter(kind, roomId)).select('roomId title host hostInfo').lean();
    if (!room || !granted) {
      return res.status(403).json({ success: false, message: 'Only the room host can upload its screen proof.' });
    }
    const key = { kind, roomId: room.roomId, uploader, captureId };
    if (await ScreenProof.exists(key)) return res.json({ success: true });
    const originalHost = String(room.host) === uploader ? null : await User.findById(uploader).select('fullName username').lean();
    const hostName = originalHost?.fullName ?? originalHost?.username ?? (String(room.host) === uploader ? room.hostInfo?.name : undefined);
    if (!isStorageConfigured()) {
      return res.status(503).json({ success: false, message: 'Recording storage is unavailable.' });
    }
    uploadImage.single('video')(req, res, error => {
      if (error) return next(error);
      void (async () => {
        if (!req.file?.buffer?.length || !['video/mp4', 'video/webm', 'video/quicktime'].includes(req.file.mimetype)) {
          return res.status(400).json({ success: false, message: 'Upload an MP4, WebM or MOV video.' });
        }
        const uploaded = await uploadToLocal(req.file, 'screen-proofs', getRequestBaseUrl(req));
        try {
          await ScreenProof.create({
            ...key,
            roomTitle: room.title,
            hostName,
            publicId: uploaded.publicId,
            format: uploaded.format,
            bytes: uploaded.bytes,
          });
        } catch (saveError) {
          await deleteFromLocal(uploaded.publicId);
          if ((saveError as { code?: number }).code === 11000) return res.json({ success: true });
          throw saveError;
        }
        return res.status(201).json({ success: true });
      })().catch(next);
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/:kind', authMiddleware, adminOnly, async (req, res, next) => {
  const { kind } = req.params;
  if (!kinds.has(kind)) return res.status(404).json({ success: false, message: 'Unknown recording category.' });
  const page = Math.max(1, Math.min(10000, Number.parseInt(String(req.query.page), 10) || 1));
  const filter = { kind };
  try {
    const [records, total] = await Promise.all([
      ScreenProof.find(filter).select('-uploader -captureId').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).lean(),
      ScreenProof.countDocuments(filter),
    ]);
    return res.json({ success: true, data: { records, total } });
  } catch (error) {
    return next(error);
  }
});

router.get('/:kind/:id/playback', authMiddleware, adminOnly, async (req, res, next) => {
  const { kind, id } = req.params;
  if (!kinds.has(kind) || !mongoose.isObjectIdOrHexString(id)) {
    return res.status(404).json({ success: false, message: 'Recording not found.' });
  }
  try {
    const record = await ScreenProof.findOne({ kind, _id: id }).select('+publicId').lean();
    if (!record) return res.status(404).json({ success: false, message: 'Recording not found.' });
    const cleanKey = record.publicId.replace(/^winlive\//, '').replace(/^\/+/, '');
    const url = `${getRequestBaseUrl(req)}/uploads/${cleanKey}`;
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, data: { url } });
  } catch (error) {
    return next(error);
  }
});

export default router;

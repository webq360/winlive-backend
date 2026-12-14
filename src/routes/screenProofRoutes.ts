import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';
import { authMiddleware, adminOnly } from '../middleware/auth';
import { uploadImage } from '../middleware/uploadMiddleware';
import { isCloudinaryConfigured } from '../config/cloudinary';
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
    if (!isCloudinaryConfigured()) return res.status(503).json({ success: false, message: 'Recording storage is unavailable.' });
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
    if (!isCloudinaryConfigured()) {
      return res.status(503).json({ success: false, message: 'Recording storage is unavailable.' });
    }
    uploadImage.single('video')(req, res, error => {
      if (error) return next(error);
      void (async () => {
        if (!req.file?.buffer?.length || !['video/mp4', 'video/webm', 'video/quicktime'].includes(req.file.mimetype)) {
          return res.status(400).json({ success: false, message: 'Upload an MP4, WebM or MOV video.' });
        }
        const asset = await new Promise<UploadApiResponse>((resolve, reject) => {
          cloudinary.uploader.upload_stream({
            resource_type: 'video', type: 'authenticated', folder: 'winlive/screen-proofs',
            public_id: randomUUID(), overwrite: false, allowed_formats: ['mp4', 'webm', 'mov'],
          }, (uploadError, result) => uploadError || !result ? reject(uploadError || new Error('Upload failed')) : resolve(result))
            .end(req.file!.buffer);
        });
        try {
          await ScreenProof.create({
            ...key, roomTitle: room.title, hostName, publicId: asset.public_id,
            format: asset.format, bytes: asset.bytes, durationSeconds: asset.duration,
          });
        } catch (saveError) {
          await cloudinary.uploader.destroy(asset.public_id, { resource_type: 'video', type: 'authenticated' });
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
    const url = cloudinary.utils.private_download_url(record.publicId, record.format, {
      resource_type: 'video', type: 'authenticated', expires_at: Math.floor(Date.now() / 1000) + 600, attachment: false,
    });
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, data: { url } });
  } catch (error) {
    return next(error);
  }
});

export default router;

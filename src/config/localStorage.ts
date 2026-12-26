import type { Request } from 'express';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import type { CloudinaryUploadResult } from './cloudinary';

const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'application/octet-stream': 'bin',
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  svga: 'application/octet-stream',
  zip: 'application/zip',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

export function getRequestBaseUrl(req?: Request): string {
  const publicUrl = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (publicUrl) return publicUrl;

  if (req) {
    const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const proto = forwardedProto || req.protocol || 'http';
    const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host');
    if (host) return `${proto}://${host}`;
  }

  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) return appUrl;

  return `http://localhost:${process.env.PORT || 5000}`;
}

function getExt(filename: string, mimetype: string): string {
  const match = filename.toLowerCase().match(/\.([a-z0-9]+)$/);
  if (match) return match[1];
  return MIME_TO_EXT[mimetype.toLowerCase()] || 'bin';
}

function resolveInput(file: Express.Multer.File | string | Buffer): {
  buffer: Buffer;
  mimetype: string;
  filename: string;
} {
  if (Buffer.isBuffer(file)) {
    return { buffer: file, mimetype: 'application/octet-stream', filename: `upload_${Date.now()}` };
  }

  if (typeof file === 'string') {
    const trimmed = file.trim();
    const dataUriMatch = trimmed.match(/^data:([^;]+);base64,([\s\S]+)$/);
    if (dataUriMatch) {
      const mimetype = dataUriMatch[1].trim().toLowerCase();
      const buffer = Buffer.from(dataUriMatch[2], 'base64');
      const ext = MIME_TO_EXT[mimetype] || 'bin';
      return { buffer, mimetype, filename: `upload_${Date.now()}.${ext}` };
    }
    if (fs.existsSync(trimmed)) {
      const buffer = fs.readFileSync(trimmed);
      const ext = getExt(trimmed, '');
      const mimetype = EXT_TO_MIME[ext] || 'application/octet-stream';
      return { buffer, mimetype, filename: trimmed };
    }
    throw new Error('Unsupported string input for local upload');
  }

  if (file && typeof file === 'object') {
    const f = file as Express.Multer.File;
    const filename = f.originalname || f.filename || `upload_${Date.now()}`;
    const ext = getExt(filename, f.mimetype || '');
    const mimetype = (f.mimetype || EXT_TO_MIME[ext] || 'application/octet-stream').toLowerCase();
    if (f.buffer) {
      const buffer = Buffer.isBuffer(f.buffer) ? f.buffer : Buffer.from(f.buffer);
      return { buffer, mimetype, filename };
    }
    if (f.path && fs.existsSync(f.path)) {
      return { buffer: fs.readFileSync(f.path), mimetype, filename };
    }
  }

  throw new Error('Invalid file format for local upload');
}

function sanitizeFolder(folder: string): string {
  const parts = folder
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .map((p) => p.replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter((p) => p && p !== '.' && p !== '..');
  return parts.length > 0 ? parts.join('/') : 'general';
}

export const uploadToLocal = async (
  file: Express.Multer.File | string | Buffer,
  folder: string = 'general',
  baseUrl?: string
): Promise<CloudinaryUploadResult & { provider: 'local' }> => {
  const cleanFolder = sanitizeFolder(folder);
  const input = resolveInput(file);
  const rawExt = getExt(input.filename, input.mimetype);

  const isRawOrAnimated =
    rawExt === 'gif' ||
    rawExt === 'svg' ||
    rawExt === 'svga' ||
    rawExt === 'zip' ||
    input.mimetype === 'image/gif' ||
    input.mimetype === 'image/svg+xml';

  const isImage =
    !isRawOrAnimated &&
    (input.mimetype.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'avif'].includes(rawExt));

  let uploadBuffer = input.buffer;
  let ext = rawExt;
  let width = 0;
  let height = 0;

  if (isImage) {
    try {
      const lowerFolder = cleanFolder.toLowerCase();
      let pipeline = sharp(input.buffer, { animated: false }).rotate();

      if (
        lowerFolder === 'agencies' ||
        lowerFolder.startsWith('agencies/') ||
        lowerFolder === 'avatars' ||
        lowerFolder === 'bd_logos' ||
        lowerFolder === 'bdm_logos'
      ) {
        pipeline = pipeline.resize(512, 512, { fit: 'cover', position: 'attention' });
      } else if (
        lowerFolder === 'banners' ||
        lowerFolder === 'popups' ||
        lowerFolder === 'events' ||
        lowerFolder === 'rooms'
      ) {
        pipeline = pipeline.resize(1280, null, { fit: 'inside', withoutEnlargement: true });
      } else if (
        lowerFolder.startsWith('store/') ||
        lowerFolder === 'gifts' ||
        lowerFolder === 'badges' ||
        lowerFolder === 'reactions' ||
        lowerFolder === 'categories' ||
        lowerFolder === 'games'
      ) {
        pipeline = pipeline.resize(512, 512, { fit: 'inside', withoutEnlargement: true });
      } else {
        pipeline = pipeline.resize(1600, 1600, { fit: 'inside', withoutEnlargement: true });
      }

      const { data, info } = await pipeline.webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      uploadBuffer = data;
      ext = 'webp';
      width = info.width || 0;
      height = info.height || 0;
    } catch (err) {
      console.warn('⚠️ Sharp optimization skipped, saving original image locally:', err);
    }
  }

  const targetDir = path.join(UPLOADS_ROOT, cleanFolder);
  await fs.promises.mkdir(targetDir, { recursive: true });

  const fileName = `${randomUUID()}.${ext}`;
  const fullPath = path.join(targetDir, fileName);
  await fs.promises.writeFile(fullPath, uploadBuffer);

  const relativeKey = `${cleanFolder}/${fileName}`;
  const resolvedBase = (baseUrl || getRequestBaseUrl()).replace(/\/+$/, '');
  const fileUrl = `${resolvedBase}/uploads/${relativeKey}`;

  return {
    url: fileUrl,
    secureUrl: fileUrl,
    publicId: relativeKey,
    format: ext,
    width,
    height,
    bytes: uploadBuffer.length,
    optimizedUrl: fileUrl,
    thumbnailUrl: fileUrl,
    folder: cleanFolder,
    provider: 'local',
  };
};

export const deleteFromLocal = async (keyOrUrl: string): Promise<boolean> => {
  try {
    let rel = keyOrUrl.trim();
    const idx = rel.indexOf('/uploads/');
    if (idx !== -1) {
      rel = rel.slice(idx + '/uploads/'.length);
    }
    rel = rel.replace(/^winlive\//, '').replace(/^\/+/, '');
    if (!rel) return false;

    const targetPath = path.resolve(UPLOADS_ROOT, rel);
    if (!targetPath.startsWith(UPLOADS_ROOT + path.sep)) {
      return false;
    }
    if (fs.existsSync(targetPath)) {
      await fs.promises.unlink(targetPath);
      return true;
    }
    return false;
  } catch (error) {
    console.error('Failed to delete local upload:', error);
    return false;
  }
};

export function resolveLocalUploadPath(key: string): string | null {
  const clean = key.trim().replace(/^\/+/, '');
  if (!clean) return null;
  const full = path.resolve(UPLOADS_ROOT, clean);
  if (!full.startsWith(UPLOADS_ROOT + path.sep)) return null;
  return full;
}

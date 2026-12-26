import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import dotenv from 'dotenv';
import fs from 'fs';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import type { CloudinaryUploadResult } from './cloudinary';

dotenv.config();

const getR2Config = () => {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();
  const publicUrl = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const endpoint =
    (process.env.R2_ENDPOINT || '').trim() ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

  return { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl, endpoint };
};

let cachedClient: S3Client | null = null;
let cachedKey = '';

const getR2Client = (): { client: S3Client; bucketName: string; publicUrl: string } => {
  const cfg = getR2Config();
  if (!cfg.endpoint || !cfg.accessKeyId || !cfg.secretAccessKey || !cfg.bucketName || !cfg.publicUrl) {
    throw new Error('Cloudflare R2 is not fully configured in environment variables');
  }
  const key = `${cfg.endpoint}|${cfg.accessKeyId}|${cfg.bucketName}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint: cfg.endpoint,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
    cachedKey = key;
  }
  return { client: cachedClient, bucketName: cfg.bucketName, publicUrl: cfg.publicUrl };
};

export const isR2Configured = (): boolean => {
  const cfg = getR2Config();
  return !!(cfg.endpoint && cfg.accessKeyId && cfg.secretAccessKey && cfg.bucketName && cfg.publicUrl);
};

interface ResolvedInput {
  buffer: Buffer;
  mimetype: string;
  filename: string;
}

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

function getExt(filename: string, mimetype: string): string {
  const match = filename.toLowerCase().match(/\.([a-z0-9]+)$/);
  if (match) return match[1];
  return MIME_TO_EXT[mimetype.toLowerCase()] || 'bin';
}

function resolveInput(file: Express.Multer.File | string | Buffer): ResolvedInput {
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
    throw new Error('Unsupported string input for R2 upload');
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

  throw new Error('Invalid file format for Cloudflare R2 upload');
}

function normalizeFolder(folder: string): string {
  const cleaned = folder
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.\./g, '');
  return cleaned.startsWith('winlive/') ? cleaned : `winlive/${cleaned || 'general'}`;
}

/**
 * Upload a file/buffer/base64 URI to Cloudflare R2 with automatic Sharp WebP optimization for static images.
 */
export const uploadToR2 = async (
  file: Express.Multer.File | string | Buffer,
  folder: string = 'general'
): Promise<CloudinaryUploadResult & { provider: 'r2' }> => {
  const { client, bucketName, publicUrl } = getR2Client();
  const targetFolder = normalizeFolder(folder);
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
  let contentType = input.mimetype;
  let ext = rawExt;
  let width = 0;
  let height = 0;

  if (isImage) {
    try {
      const cleanFolder = folder.toLowerCase();
      let pipeline = sharp(input.buffer, { animated: false }).rotate();

      if (
        cleanFolder === 'agencies' ||
        cleanFolder.startsWith('agencies/') ||
        cleanFolder === 'avatars' ||
        cleanFolder === 'bd_logos' ||
        cleanFolder === 'bdm_logos'
      ) {
        pipeline = pipeline.resize(512, 512, { fit: 'cover', position: 'attention' });
      } else if (
        cleanFolder === 'banners' ||
        cleanFolder === 'popups' ||
        cleanFolder === 'events' ||
        cleanFolder === 'rooms'
      ) {
        pipeline = pipeline.resize(1280, null, { fit: 'inside', withoutEnlargement: true });
      } else if (
        cleanFolder.startsWith('store/') ||
        cleanFolder === 'gifts' ||
        cleanFolder === 'badges' ||
        cleanFolder === 'reactions' ||
        cleanFolder === 'categories' ||
        cleanFolder === 'games'
      ) {
        pipeline = pipeline.resize(512, 512, { fit: 'inside', withoutEnlargement: true });
      } else {
        pipeline = pipeline.resize(1600, 1600, { fit: 'inside', withoutEnlargement: true });
      }

      const { data, info } = await pipeline.webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      uploadBuffer = data;
      contentType = 'image/webp';
      ext = 'webp';
      width = info.width || 0;
      height = info.height || 0;
    } catch (err) {
      // If Sharp cannot decode (e.g., unusual format), upload original bytes as-is
      console.warn('⚠️ Sharp optimization skipped, uploading original image to R2:', err);
    }
  }

  const objectKey = `${targetFolder}/${randomUUID()}.${ext}`;

  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
      Body: uploadBuffer,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  const fileUrl = `${publicUrl}/${objectKey}`;

  return {
    url: fileUrl,
    secureUrl: fileUrl,
    publicId: objectKey,
    format: ext,
    width,
    height,
    bytes: uploadBuffer.length,
    optimizedUrl: fileUrl,
    thumbnailUrl: fileUrl,
    folder: targetFolder,
    provider: 'r2',
  };
};

/**
 * Delete an object from Cloudflare R2 by key or full public URL.
 */
export const deleteFromR2 = async (keyOrUrl: string): Promise<boolean> => {
  try {
    const { client, bucketName, publicUrl } = getR2Client();
    let key = keyOrUrl.trim();
    if (key.startsWith(publicUrl)) {
      key = key.slice(publicUrl.length).replace(/^\/+/, '');
    } else {
      key = key.replace(/^\/+/, '');
    }
    if (!key) return false;
    await client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: key }));
    return true;
  } catch (error) {
    console.error('Failed to delete object from Cloudflare R2:', error);
    return false;
  }
};

/**
 * Generate a short-lived signed URL for private/authenticated objects in Cloudflare R2.
 */
export const getR2SignedUrl = async (key: string, expiresInSeconds: number = 600): Promise<string> => {
  const { client, bucketName } = getR2Client();
  const cleanKey = key.trim().replace(/^\/+/, '');
  const command = new GetObjectCommand({ Bucket: bucketName, Key: cleanKey });
  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
};

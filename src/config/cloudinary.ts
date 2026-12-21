import { v2 as cloudinary } from 'cloudinary';
import dotenv from 'dotenv';
import { randomUUID } from 'crypto';

dotenv.config();

// Configure Cloudinary from environment variables only (no hardcoded fallback credentials)
const getCloudinaryCreds = () => ({
  cloudName: process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_NAME || '',
  apiKey: process.env.CLOUDINARY_API_KEY || '',
  apiSecret: process.env.CLOUDINARY_API_SECRET || '',
});

const initialCreds = getCloudinaryCreds();
if (initialCreds.cloudName && initialCreds.apiKey && initialCreds.apiSecret) {
  cloudinary.config({
    cloud_name: initialCreds.cloudName,
    api_key: initialCreds.apiKey,
    api_secret: initialCreds.apiSecret,
    secure: true,
  });
}

export const isCloudinaryConfigured = (): boolean => {
  const { cloudName, apiKey, apiSecret } = getCloudinaryCreds();
  return !!(cloudName && apiKey && apiSecret);
};

export interface CloudinaryUploadResult {
  url: string;
  secureUrl: string;
  publicId: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
  optimizedUrl: string;
  thumbnailUrl: string;
  folder: string;
}

/**
 * Upload an image file buffer, Multer file, file path, or base64 data URI to Cloudinary with auto optimization
 */
export const uploadToCloudinary = async (
  file: Express.Multer.File | string | Buffer,
  folder: string = 'general',
  customTransformations: Record<string, any>[] = []
): Promise<CloudinaryUploadResult> => {
  return new Promise((resolve, reject) => {
    const targetFolder = `winlive/${folder}`;
    let filename = '';
    let mimetype = '';
    let filePath = '';

    if (typeof file === 'string') {
      filePath = file;
      filename = file;
    } else if (Buffer.isBuffer(file)) {
      filename = `upload_${Date.now()}`;
    } else if (file && typeof file === 'object') {
      filePath = (file as any).path || '';
      filename = (file as any).originalname || (file as any).filename || `upload_${Date.now()}`;
      mimetype = (file as any).mimetype || '';
    }

    const lowerName = filename.toLowerCase();
    const lowerPath = filePath.toLowerCase();

    const isVideo =
      lowerName.endsWith('.mp4') ||
      lowerName.endsWith('.webm') ||
      lowerName.endsWith('.mov') ||
      lowerName.endsWith('.mkv') ||
      lowerName.endsWith('.avi') ||
      lowerPath.endsWith('.mp4') ||
      lowerPath.endsWith('.webm') ||
      lowerPath.endsWith('.mov') ||
      mimetype.startsWith('video/');

    const isAudio =
      lowerName.endsWith('.mp3') ||
      lowerName.endsWith('.wav') ||
      lowerName.endsWith('.m4a') ||
      lowerName.endsWith('.ogg') ||
      lowerName.endsWith('.aac') ||
      lowerName.endsWith('.flac') ||
      lowerPath.endsWith('.mp3') ||
      lowerPath.endsWith('.wav') ||
      mimetype.startsWith('audio/');

    const isSvgaOrRaw =
      lowerName.endsWith('.svga') ||
      lowerPath.endsWith('.svga') ||
      lowerName.endsWith('.zip') ||
      lowerPath.endsWith('.zip');

    let resourceType: 'image' | 'video' | 'raw' | 'auto' = 'image';
    if (isVideo || isAudio) {
      resourceType = 'video';
    } else if (isSvgaOrRaw) {
      resourceType = 'raw';
    } else {
      resourceType = 'image';
    }

    const isAgencyLogo = folder === 'agencies' || folder.startsWith('agencies/');
    const isAvatarFrame = folder === 'store/avatar_frame';
    const isSvga = lowerName.endsWith('.svga') || lowerPath.endsWith('.svga');

    const uploadOptions: Record<string, any> = {
      folder: targetFolder,
      resource_type: resourceType,
      ...(isSvga ? { public_id: `${randomUUID()}.svga` } : {}),
      ...(resourceType === 'image'
        ? isAvatarFrame
          ? {}
          : isAgencyLogo
          ? {
              transformation: [
                {
                  width: 512,
                  height: 512,
                  crop: 'fill',
                  gravity: 'auto',
                  quality: 'auto:good',
                },
                ...customTransformations,
              ],
            }
          : {
              format: 'png',
              transformation: [
                { quality: 'auto' },
                ...customTransformations,
              ],
            }
        : {}),
    };

    // 1. Direct Buffer
    if (Buffer.isBuffer(file)) {
      const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
        if (error || !result) {
          console.error('❌ Cloudinary stream upload error:', error);
          return reject(error || new Error('Cloudinary stream upload failed'));
        }
        resolve(formatResult(result, targetFolder));
      });
      stream.end(file);
      return;
    }

    // 2. In-memory buffer from Multer memoryStorage (Express.Multer.File)
    if (file && typeof file === 'object' && (file as any).buffer) {
      const rawBuffer = Buffer.isBuffer((file as any).buffer)
        ? (file as any).buffer
        : Buffer.from((file as any).buffer);
      const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
        if (error || !result) {
          console.error('❌ Cloudinary stream upload error:', error);
          return reject(error || new Error('Cloudinary stream upload failed'));
        }
        resolve(formatResult(result, targetFolder));
      });
      stream.end(rawBuffer);
      return;
    }

    // 3. String (Data URI, base64, URL, or local file path)
    if (typeof file === 'string') {
      cloudinary.uploader.upload(file, uploadOptions, (error, result) => {
        if (error || !result) {
          console.error('❌ Cloudinary upload error:', error);
          return reject(error || new Error('Cloudinary upload failed'));
        }
        resolve(formatResult(result, targetFolder));
      });
      return;
    }

    // 4. File with disk path if provided
    if (file && typeof file === 'object' && (file as any).path) {
      cloudinary.uploader.upload((file as any).path, uploadOptions, (error, result) => {
        if (error || !result) {
          console.error('❌ Cloudinary disk upload error:', error);
          return reject(error || new Error('Cloudinary disk upload failed'));
        }
        resolve(formatResult(result, targetFolder));
      });
      return;
    }

    reject(new Error('Invalid file format for Cloudinary upload'));
  });
};

/**
 * Upload base64 encoded image to Cloudinary
 */
export const uploadBase64ToCloudinary = async (
  base64String: string,
  folder: string = 'general',
  customTransformations: Record<string, any>[] = []
): Promise<CloudinaryUploadResult> => {
  let formattedBase64 = base64String.trim();
  if (
    !formattedBase64.startsWith('data:image') &&
    !formattedBase64.startsWith('data:video') &&
    !formattedBase64.startsWith('data:audio')
  ) {
    formattedBase64 = `data:image/jpeg;base64,${formattedBase64}`;
  }
  return uploadToCloudinary(formattedBase64, folder, customTransformations);
};

/**
 * Upload multiple files to Cloudinary in parallel
 */
export const uploadMultipleToCloudinary = async (
  files: (Express.Multer.File | string | Buffer)[],
  folder: string = 'general'
): Promise<CloudinaryUploadResult[]> => {
  const uploadPromises = files.map((f) => uploadToCloudinary(f, folder));
  return Promise.all(uploadPromises);
};

/**
 * Helper to build optimized CDN transformation URLs
 */
const formatResult = (result: any, folder: string): CloudinaryUploadResult => {
  const isRaw = result.resource_type === 'raw';
  const isVideo = result.resource_type === 'video';
  const isAgencyLogo = folder.includes('/agencies') || folder === 'agencies';
  const isAvatarFrame = folder === 'store/avatar_frame' || folder.endsWith('/store/avatar_frame');
  const secureUrl = result.secure_url || result.url;

  // Generate optimized CDN URL (auto-format WebP/AVIF + auto-quality + 512x512 square crop for agency logos)
  const optimizedUrl = isRaw || isVideo || isAvatarFrame
    ? secureUrl
    : isAgencyLogo
      ? cloudinary.url(result.public_id, {
          ...(result.version ? { version: result.version } : {}),
          width: 512,
          height: 512,
          crop: 'fill',
          gravity: 'auto',
          quality: 'auto:good',
          fetch_format: 'auto',
          secure: true,
        })
      : cloudinary.url(result.public_id, {
          format: 'png',
          quality: 'auto',
          secure: true,
        });

  // Generate thumbnail URL (200x200 crop for images)
  const thumbnailUrl = isRaw || isVideo
    ? secureUrl
    : isAgencyLogo
      ? cloudinary.url(result.public_id, {
          ...(result.version ? { version: result.version } : {}),
          width: 200,
          height: 200,
          crop: 'fill',
          gravity: 'auto',
          quality: 'auto:good',
          fetch_format: 'auto',
          secure: true,
        })
      : cloudinary.url(result.public_id, {
          width: 200,
          height: 200,
          crop: 'fill',
          format: 'png',
          quality: 'auto',
          secure: true,
        });

  return {
    url: secureUrl,
    secureUrl: secureUrl,
    publicId: result.public_id,
    format: result.format,
    width: result.width || 0,
    height: result.height || 0,
    bytes: result.bytes || 0,
    optimizedUrl,
    thumbnailUrl,
    folder,
  };
};

/**
 * Delete an image from Cloudinary by public ID
 */
export const deleteFromCloudinary = async (publicId: string): Promise<boolean> => {
  try {
    const res = await cloudinary.uploader.destroy(publicId);
    return res.result === 'ok';
  } catch (error) {
    console.error('Failed to delete image from Cloudinary:', error);
    return false;
  }
};

export { cloudinary };
export default cloudinary;

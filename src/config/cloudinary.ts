import { v2 as cloudinary } from 'cloudinary';
import dotenv from 'dotenv';

dotenv.config();

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_NAME || '',
  api_key: process.env.CLOUDINARY_API_KEY || '',
  api_secret: process.env.CLOUDINARY_API_SECRET || '',
  secure: true,
});

export const isCloudinaryConfigured = (): boolean => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const cloudinaryUrl = process.env.CLOUDINARY_URL;

  return !!(cloudinaryUrl || (cloudName && apiKey && apiSecret));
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
 * Upload an image file buffer, file path, or base64 data URI to Cloudinary with auto optimization
 */
export const uploadToCloudinary = async (
  file: Express.Multer.File | string,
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
    } else {
      filePath = file.path || '';
      filename = file.originalname || file.filename || '';
      mimetype = file.mimetype || '';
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

    const uploadOptions: Record<string, any> = {
      folder: targetFolder,
      resource_type: resourceType,
      ...(resourceType === 'image'
        ? {
            transformation: [
              { quality: 'auto', fetch_format: 'auto' },
              ...customTransformations,
            ],
          }
        : {}),
    };

    if (typeof file === 'string') {
      // Direct string upload: could be file path, http URL, or base64 data URI
      cloudinary.uploader.upload(file, uploadOptions, (error, result) => {
        if (error || !result) {
          return reject(error || new Error('Cloudinary upload failed'));
        }
        resolve(formatResult(result, targetFolder));
      });
    } else if (file.buffer) {
      // Upload from memory buffer
      const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
        if (error || !result) {
          return reject(error || new Error('Cloudinary stream upload failed'));
        }
        resolve(formatResult(result, targetFolder));
      });
      stream.end(file.buffer);
    } else if (file.path) {
      // Upload from disk path
      cloudinary.uploader.upload(file.path, uploadOptions, (error, result) => {
        if (error || !result) {
          return reject(error || new Error('Cloudinary disk upload failed'));
        }
        resolve(formatResult(result, targetFolder));
      });
    } else {
      reject(new Error('Invalid file format for Cloudinary upload'));
    }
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
  if (!formattedBase64.startsWith('data:image')) {
    formattedBase64 = `data:image/jpeg;base64,${formattedBase64}`;
  }
  return uploadToCloudinary(formattedBase64, folder, customTransformations);
};

/**
 * Upload multiple files to Cloudinary in parallel
 */
export const uploadMultipleToCloudinary = async (
  files: (Express.Multer.File | string)[],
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
  const secureUrl = result.secure_url || result.url;

  // Generate optimized URL with f_auto,q_auto for images
  const optimizedUrl = isRaw || isVideo
    ? secureUrl
    : cloudinary.url(result.public_id, {
        fetch_format: 'auto',
        quality: 'auto',
        secure: true,
      });

  // Generate thumbnail URL (200x200 crop for images)
  const thumbnailUrl = isRaw || isVideo
    ? secureUrl
    : cloudinary.url(result.public_id, {
        width: 200,
        height: 200,
        crop: 'fill',
        fetch_format: 'auto',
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

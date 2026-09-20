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
    const filePath = typeof file === 'string' ? file : file.path || file.originalname || '';
    const isMediaOrAudio =
      filePath.toLowerCase().endsWith('.svga') ||
      filePath.toLowerCase().endsWith('.mp3') ||
      filePath.toLowerCase().endsWith('.wav') ||
      filePath.toLowerCase().endsWith('.m4a') ||
      filePath.toLowerCase().endsWith('.ogg') ||
      filePath.toLowerCase().endsWith('.aac') ||
      filePath.toLowerCase().endsWith('.flac');

    const uploadOptions: Record<string, any> = {
      folder: targetFolder,
      resource_type: isMediaOrAudio ? 'auto' : 'image',
      ...(isMediaOrAudio
        ? {}
        : {
            transformation: [
              { quality: 'auto', fetch_format: 'auto' },
              ...customTransformations,
            ],
          }),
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
  // Generate optimized URL with f_auto,q_auto
  const optimizedUrl = cloudinary.url(result.public_id, {
    fetch_format: 'auto',
    quality: 'auto',
    secure: true,
  });

  // Generate thumbnail URL (200x200 crop)
  const thumbnailUrl = cloudinary.url(result.public_id, {
    width: 200,
    height: 200,
    crop: 'fill',
    fetch_format: 'auto',
    quality: 'auto',
    secure: true,
  });

  return {
    url: result.secure_url || result.url || optimizedUrl,
    secureUrl: result.secure_url || optimizedUrl,
    publicId: result.public_id,
    format: result.format,
    width: result.width,
    height: result.height,
    bytes: result.bytes,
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

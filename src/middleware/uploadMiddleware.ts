import multer from 'multer';
import path from 'path';

/**
 * Memory storage for uploaded media:
 * Keeps file buffer in RAM without writing to local server disk.
 * Directly streamed to Cloudinary CDN (fully compatible with serverless/Vercel/containers).
 */
const storage = multer.memoryStorage();

// File filter - allow images, audio, video (mp4), and svga animations
const fileFilter = (_req: any, file: any, cb: any) => {
  const allowedMimes = [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/svg+xml',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/aac',
    'audio/x-aac',
    'audio/mp4',
    'audio/x-m4a',
    'audio/flac',
    'application/octet-stream',
    'application/zip',
    'application/x-zip-compressed',
  ];
  const allowedExts = [
    '.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.svga',
    '.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg', '.aac', '.m4a', '.flac'
  ];
  
  const ext = path.extname(file.originalname || '').toLowerCase();
  
  if (
    allowedExts.includes(ext) ||
    allowedMimes.includes(file.mimetype) ||
    file.mimetype?.startsWith('audio/') ||
    file.mimetype?.startsWith('video/')
  ) {
    cb(null, true);
  } else {
    cb(new Error(`Invalid file type. Supported formats: .svga, .gif, .mp4, .jpg, .jpeg, .png, .webp, .mp3, .wav. Got: ${file.mimetype}`), false);
  }
};

// Create upload middleware using in-memory storage
export const uploadImage = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB max for audio, video, SVGA animations
  },
});

// Helper: Get image URL (backward compatibility)
export const getImageUrl = (filename: string, baseUrl: string = process.env.APP_URL || 'http://localhost:5000'): string => {
  if (filename.startsWith('http://') || filename.startsWith('https://')) {
    return filename;
  }
  return `${baseUrl}/uploads/images/${filename}`;
};

// Helper: Delete image file (safe no-op when using in-memory storage)
export const deleteImageFile = (_filename: string): boolean => {
  return true;
};

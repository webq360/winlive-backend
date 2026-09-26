import multer, { StorageEngine } from 'multer';
import path from 'path';
import fs from 'fs';

// Create uploads directory if doesn't exist
const uploadsDir = path.join(__dirname, '../../uploads/images');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
  console.log(`✅ Created uploads directory: ${uploadsDir}`);
}

// Configure storage
const storage: StorageEngine = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    // Generate unique filename: timestamp_random.extension
    const uniqueSuffix = Date.now() + '_' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    const name = path.basename(file.originalname, ext);
    cb(null, `${name}_${uniqueSuffix}${ext}`);
  },
});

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
  const allowedExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.svga', '.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg', '.aac', '.m4a', '.flac'];
  
  const ext = path.extname(file.originalname).toLowerCase();
  
  if (allowedExts.includes(ext) || allowedMimes.includes(file.mimetype) || file.mimetype.startsWith('audio/') || file.mimetype.startsWith('video/')) {
    cb(null, true);
  } else {
    cb(new Error(`Invalid file type. Supported formats: .svga, .gif, .mp4, .jpg, .jpeg, .png, .webp, .mp3, .wav. Got: ${file.mimetype}`), false);
  }
};

// Create upload middleware
export const uploadImage = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB max for audio, video, SVGA animations
  },
});

// Helper: Get image URL from filename
export const getImageUrl = (filename: string, baseUrl: string = process.env.APP_URL || 'http://localhost:3000'): string => {
  return `${baseUrl}/uploads/images/${filename}`;
};

// Helper: Delete image file
export const deleteImageFile = (filename: string): boolean => {
  try {
    const filePath = path.join(uploadsDir, filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      console.log(`✅ Deleted image: ${filename}`);
      return true;
    }
    return false;
  } catch (error) {
    console.error(`❌ Error deleting image ${filename}:`, error);
    return false;
  }
};

console.log(`📂 Upload directory configured: ${uploadsDir}`);

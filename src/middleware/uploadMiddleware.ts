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

// File filter - only allow images
const fileFilter = (_req: any, file: any, cb: any) => {
  const allowedMimes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
  const allowedExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
  
  const ext = path.extname(file.originalname).toLowerCase();
  
  if (allowedMimes.includes(file.mimetype) && allowedExts.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error(`Invalid file type. Only images allowed. Got: ${file.mimetype}`), false);
  }
};

// Create upload middleware
export const uploadImage = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB max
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

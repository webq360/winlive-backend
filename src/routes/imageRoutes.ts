import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { uploadImage, getImageUrl, deleteImageFile } from '../middleware/uploadMiddleware';
import {
  isCloudinaryConfigured,
  uploadToCloudinary,
  uploadBase64ToCloudinary,
  deleteFromCloudinary,
} from '../config/cloudinary';

const router = Router();

/**
 * Generic single image upload (gifts, categories, banners, reactions, users, moments, etc.)
 * With automatic Cloudinary optimization (WebP/AVIF auto-format & auto-quality)
 * POST /api/images/upload
 */
router.post('/upload', uploadImage.single('image'), async (req: any, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file provided' });
      return;
    }

    const { folder = 'general' } = req.body;

    // Check if Cloudinary is configured for cloud optimization
    if (isCloudinaryConfigured()) {
      try {
        const cloudResult = await uploadToCloudinary(req.file.path, folder);

        // Delete local temporary file after successful cloud upload
        deleteImageFile(req.file.filename);

        console.log(`☁️ Cloudinary image uploaded and optimized: ${cloudResult.optimizedUrl}`);

        res.json({
          success: true,
          message: 'Image uploaded and optimized successfully via Cloudinary',
          data: {
            filename: req.file.filename,
            url: cloudResult.secureUrl || cloudResult.optimizedUrl,
            optimizedUrl: cloudResult.optimizedUrl,
            thumbnailUrl: cloudResult.thumbnailUrl,
            publicId: cloudResult.publicId,
            format: cloudResult.format,
            width: cloudResult.width,
            height: cloudResult.height,
            size: cloudResult.bytes,
            folder: cloudResult.folder,
            provider: 'cloudinary',
          },
        });
        return;
      } catch (cloudErr: any) {
        console.warn('⚠️ Cloudinary upload failed, falling back to local storage:', cloudErr.message);
      }
    }

    // Fallback to local server storage
    const imageUrl = getImageUrl(req.file.filename);

    res.json({
      success: true,
      message: 'Image uploaded successfully (Local storage)',
      data: {
        filename: req.file.filename,
        url: imageUrl,
        size: req.file.size,
        mimeType: req.file.mimetype,
        provider: 'local',
      },
    });
  } catch (error: any) {
    console.error('❌ Error uploading image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Upload multiple images at once (up to 10 images)
 * POST /api/images/upload-multiple
 */
router.post('/upload-multiple', uploadImage.array('images', 10), async (req: any, res: Response): Promise<void> => {
  try {
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ success: false, message: 'No image files provided' });
      return;
    }

    const { folder = 'general' } = req.body;
    const uploadedImages: any[] = [];

    for (const file of files) {
      if (isCloudinaryConfigured()) {
        try {
          const cloudResult = await uploadToCloudinary(file.path, folder);
          deleteImageFile(file.filename);
          uploadedImages.push({
            filename: file.filename,
            url: cloudResult.secureUrl || cloudResult.optimizedUrl,
            optimizedUrl: cloudResult.optimizedUrl,
            thumbnailUrl: cloudResult.thumbnailUrl,
            publicId: cloudResult.publicId,
            format: cloudResult.format,
            width: cloudResult.width,
            height: cloudResult.height,
            size: cloudResult.bytes,
            provider: 'cloudinary',
          });
          continue;
        } catch (cloudErr: any) {
          console.warn('⚠️ Cloudinary upload failed for one file, using local fallback:', cloudErr.message);
        }
      }

      // Fallback
      uploadedImages.push({
        filename: file.filename,
        url: getImageUrl(file.filename),
        size: file.size,
        mimeType: file.mimetype,
        provider: 'local',
      });
    }

    res.json({
      success: true,
      message: `${uploadedImages.length} images uploaded successfully`,
      data: uploadedImages,
    });
  } catch (error: any) {
    console.error('❌ Error uploading multiple images:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Upload Base64 image directly to Cloudinary
 * POST /api/images/upload-base64
 */
router.post('/upload-base64', async (req: Request, res: Response): Promise<void> => {
  try {
    const { image, folder = 'general' } = req.body;

    if (!image || typeof image !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid or missing base64 image data' });
      return;
    }

    if (isCloudinaryConfigured()) {
      try {
        const cloudResult = await uploadBase64ToCloudinary(image, folder);
        res.json({
          success: true,
          message: 'Base64 image uploaded and optimized via Cloudinary',
          data: {
            url: cloudResult.secureUrl || cloudResult.optimizedUrl,
            optimizedUrl: cloudResult.optimizedUrl,
            thumbnailUrl: cloudResult.thumbnailUrl,
            publicId: cloudResult.publicId,
            format: cloudResult.format,
            width: cloudResult.width,
            height: cloudResult.height,
            size: cloudResult.bytes,
            provider: 'cloudinary',
          },
        });
        return;
      } catch (cloudErr: any) {
        console.warn('⚠️ Cloudinary base64 upload failed:', cloudErr.message);
      }
    }

    // Save base64 locally if Cloudinary is not configured
    const matches = image.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    const buffer = matches ? Buffer.from(matches[2], 'base64') : Buffer.from(image, 'base64');
    const filename = `img_${Date.now()}_${Math.random().toString(36).substring(7)}.jpg`;
    const uploadsDir = path.join(__dirname, '../../uploads/images');
    
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    const filepath = path.join(uploadsDir, filename);
    fs.writeFileSync(filepath, buffer);

    const imageUrl = getImageUrl(filename);
    res.json({
      success: true,
      message: 'Base64 image uploaded locally',
      data: {
        filename,
        url: imageUrl,
        size: buffer.length,
        provider: 'local',
      },
    });
  } catch (error: any) {
    console.error('❌ Error uploading base64 image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Upload room cover image
 * POST /api/images/upload/room/:roomId
 */
router.post('/upload/room/:roomId', uploadImage.single('image'), async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file provided' });
      return;
    }

    if (isCloudinaryConfigured()) {
      try {
        const cloudResult = await uploadToCloudinary(req.file.path, 'rooms');
        deleteImageFile(req.file.filename);

        res.json({
          success: true,
          message: 'Room cover uploaded and optimized via Cloudinary',
          data: {
            filename: req.file.filename,
            url: cloudResult.secureUrl || cloudResult.optimizedUrl,
            optimizedUrl: cloudResult.optimizedUrl,
            thumbnailUrl: cloudResult.thumbnailUrl,
            publicId: cloudResult.publicId,
            roomId,
            provider: 'cloudinary',
          },
        });
        return;
      } catch (err: any) {
        console.warn('⚠️ Cloudinary upload failed, falling back to local storage:', err.message);
      }
    }

    const imageUrl = getImageUrl(req.file.filename);
    
    console.log(`✅ Room image uploaded locally for room ${roomId}: ${imageUrl}`);

    res.json({
      success: true,
      message: 'Image uploaded successfully',
      data: {
        filename: req.file.filename,
        url: imageUrl,
        size: req.file.size,
        mimeType: req.file.mimetype,
        provider: 'local',
      },
    });
  } catch (error: any) {
    console.error('❌ Error uploading room image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Upload user avatar/profile image
 * POST /api/images/upload/user/:userId
 */
router.post('/upload/user/:userId', uploadImage.single('image'), async (req: any, res: Response): Promise<void> => {
  try {
    const { userId } = req.params;

    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file provided' });
      return;
    }

    if (isCloudinaryConfigured()) {
      try {
        const cloudResult = await uploadToCloudinary(req.file.path, 'users', [
          { width: 400, height: 400, crop: 'fill', gravity: 'face' },
        ]);
        deleteImageFile(req.file.filename);

        res.json({
          success: true,
          message: 'User avatar uploaded and optimized via Cloudinary',
          data: {
            filename: req.file.filename,
            url: cloudResult.secureUrl || cloudResult.optimizedUrl,
            optimizedUrl: cloudResult.optimizedUrl,
            thumbnailUrl: cloudResult.thumbnailUrl,
            publicId: cloudResult.publicId,
            userId,
            provider: 'cloudinary',
          },
        });
        return;
      } catch (err: any) {
        console.warn('⚠️ Cloudinary upload failed, falling back to local storage:', err.message);
      }
    }

    const imageUrl = getImageUrl(req.file.filename);

    res.json({
      success: true,
      message: 'Image uploaded successfully',
      data: {
        filename: req.file.filename,
        url: imageUrl,
        size: req.file.size,
        provider: 'local',
      },
    });
  } catch (error: any) {
    console.error('❌ Error uploading user image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Get image file (local fallback)
 * GET /uploads/images/:filename
 */
router.get('/:filename', (req: Request, res: Response): void => {
  try {
    const { filename } = req.params;
    
    // Validate filename to prevent directory traversal
    if (filename.includes('..') || filename.includes('/')) {
      res.status(400).json({ success: false, message: 'Invalid filename' });
      return;
    }

    const uploadsDir = path.join(__dirname, '../../uploads/images');
    const filepath = path.join(uploadsDir, filename);

    // Verify file exists within uploads directory
    const realPath = fs.realpathSync(filepath);
    if (!realPath.startsWith(fs.realpathSync(uploadsDir))) {
      res.status(403).json({ success: false, message: 'Access denied' });
      return;
    }

    if (!fs.existsSync(filepath)) {
      res.status(404).json({ success: false, message: 'Image not found' });
      return;
    }

    // Set appropriate headers
    const ext = path.extname(filename).toLowerCase();
    const mimeTypes: { [key: string]: string } = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
    };

    res.setHeader('Content-Type', mimeTypes[ext] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000'); // Cache for 1 year

    // Send file
    res.sendFile(filepath);
  } catch (error: any) {
    console.error('❌ Error serving image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Delete image
 * DELETE /api/images/:filename
 */
router.delete('/:filename', async (req: Request, res: Response): Promise<void> => {
  try {
    const { filename } = req.params;

    // Check if it's a Cloudinary public ID
    if (filename.startsWith('winlive/')) {
      const deleted = await deleteFromCloudinary(filename);
      res.json({ success: deleted, message: deleted ? 'Image deleted from Cloudinary' : 'Failed to delete' });
      return;
    }

    // Validate filename
    if (filename.includes('..') || filename.includes('/')) {
      res.status(400).json({ success: false, message: 'Invalid filename' });
      return;
    }

    const deleted = deleteImageFile(filename);
    
    if (deleted) {
      res.json({ success: true, message: 'Image deleted successfully' });
    } else {
      res.status(404).json({ success: false, message: 'Image not found' });
    }
  } catch (error: any) {
    console.error('❌ Error deleting image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;

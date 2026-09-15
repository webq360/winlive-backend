import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { uploadImage, getImageUrl, deleteImageFile } from '../middleware/uploadMiddleware';

const router = Router();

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

    const imageUrl = getImageUrl(req.file.filename);
    
    console.log(`✅ Room image uploaded for room ${roomId}`);
    console.log(`   File: ${req.file.filename}`);
    console.log(`   Size: ${req.file.size} bytes`);
    console.log(`   URL: ${imageUrl}`);

    res.json({
      success: true,
      message: 'Image uploaded successfully',
      data: {
        filename: req.file.filename,
        url: imageUrl,
        size: req.file.size,
        mimeType: req.file.mimetype,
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

    const imageUrl = getImageUrl(req.file.filename);

    console.log(`✅ User image uploaded for user ${userId}`);
    console.log(`   File: ${req.file.filename}`);
    console.log(`   URL: ${imageUrl}`);

    res.json({
      success: true,
      message: 'Image uploaded successfully',
      data: {
        filename: req.file.filename,
        url: imageUrl,
        size: req.file.size,
      },
    });
  } catch (error: any) {
    console.error('❌ Error uploading user image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Get image file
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
    console.log(`📥 Served image: ${filename}`);
  } catch (error: any) {
    console.error('❌ Error serving image:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Delete image
 * DELETE /api/images/:filename
 */
router.delete('/:filename', (req: Request, res: Response): void => {
  try {
    const { filename } = req.params;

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

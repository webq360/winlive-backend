import { Router, Request, Response } from 'express';
import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';
import { uploadImage } from '../middleware/uploadMiddleware';
import {
  isCloudinaryConfigured,
  uploadToCloudinary,
  uploadBase64ToCloudinary,
  deleteFromCloudinary,
} from '../config/cloudinary';

const router = Router();

/**
 * Generic single image upload (profile avatar, gifts, categories, banners, reactions, moments, etc.)
 * Directly streamed to Cloudinary CDN with automatic WebP/AVIF auto-format & auto-quality optimization
 * POST /api/images/upload
 */
async function handleImageUpload(req: Request, res: Response, fixedFolder?: string): Promise<void> {
  try {
    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file provided' });
      return;
    }

    const folder = fixedFolder ?? req.body?.folder ?? 'general';

    if (!isCloudinaryConfigured()) {
      res.status(500).json({
        success: false,
        message: 'Cloudinary configuration is missing on server',
      });
      return;
    }

    const cloudResult = await uploadToCloudinary(req.file, folder);
    const isAgencyLogo = folder === 'agencies' || String(folder).startsWith('agencies/');
    const primaryUrl = isAgencyLogo
      ? cloudResult.optimizedUrl || cloudResult.secureUrl
      : cloudResult.secureUrl || cloudResult.optimizedUrl;

    console.log(`☁️ [Cloudinary] Image uploaded and optimized: ${cloudResult.optimizedUrl}`);

    res.json({
      success: true,
      message: 'Image uploaded and optimized successfully via Cloudinary',
      data: {
        filename: req.file.originalname || `upload_${Date.now()}`,
        url: primaryUrl,
        secureUrl: cloudResult.secureUrl,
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
  } catch (error: any) {
    console.error('❌ Error uploading image to Cloudinary:', error);
    res.status(500).json({ success: false, message: error.message || 'Image upload failed' });
  }
}

router.post('/upload', authMiddleware, uploadImage.single('image'), (req, res) => handleImageUpload(req, res));
router.post('/games/upload', authMiddleware, adminOrEmployeePermission('games', 'create', 'edit'),
  uploadImage.single('image'), (req, res) => handleImageUpload(req, res, 'games'));

const employeeMediaFolders = {
  banners: 'banner',
  events: 'events',
  'wealth-levels': 'wealthLevels',
  'charm-levels': 'charmLevels',
  moments: 'post',
  'vip-packages': 'vipPackages',
  'payment-methods': 'payment-methods',
  'store/theme': 'storeThemes',
  'store/avatar_frame': 'storeAvatarFrames',
  'store/entry_effect': 'storeEntryEffects',
  'store/special_badge': 'storeSpecialBadges',
  'store/chat_bubble': 'storeChatBubbles',
  badges: 'badges',
  popups: 'popups',
  songs: 'song',
  'song-covers': 'song',
  categories: 'category',
  reactions: 'reaction',
  gifts: 'giftItem',
  'gifts/videos': 'giftItem',
  'gifts/sounds': 'giftItem',
};

for (const [folder, moduleKey] of Object.entries(employeeMediaFolders)) {
  router.post(`/employee/${encodeURIComponent(folder)}/upload`, authMiddleware,
    adminOrEmployeePermission(moduleKey, 'create', 'edit'), uploadImage.single('image'),
    (req, res) => handleImageUpload(req, res, folder));
}

/**
 * Upload multiple images at once to Cloudinary (up to 10 images)
 * POST /api/images/upload-multiple
 */
router.post('/upload-multiple', authMiddleware as any, uploadImage.array('images', 10), async (req: any, res: Response): Promise<void> => {
  try {
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ success: false, message: 'No image files provided' });
      return;
    }

    const { folder = 'general' } = req.body;
    const uploadedImages: any[] = [];

    for (const file of files) {
      const cloudResult = await uploadToCloudinary(file, folder);
      uploadedImages.push({
        filename: file.originalname,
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
      });
    }

    res.json({
      success: true,
      message: `${uploadedImages.length} images uploaded and optimized successfully via Cloudinary`,
      data: uploadedImages,
    });
  } catch (error: any) {
    console.error('❌ Error uploading multiple images to Cloudinary:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to upload images' });
  }
});

/**
 * Upload Base64 image directly to Cloudinary
 * POST /api/images/upload-base64
 */
router.post('/upload-base64', authMiddleware as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const { image, folder = 'general' } = req.body;

    if (!image || typeof image !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid or missing base64 image data' });
      return;
    }

    const cloudResult = await uploadBase64ToCloudinary(image, folder);
    const isAgencyLogo = folder === 'agencies' || String(folder).startsWith('agencies/');
    const primaryUrl = isAgencyLogo
      ? cloudResult.optimizedUrl || cloudResult.secureUrl
      : cloudResult.secureUrl || cloudResult.optimizedUrl;

    res.json({
      success: true,
      message: 'Base64 image uploaded and optimized via Cloudinary',
      data: {
        url: primaryUrl,
        secureUrl: cloudResult.secureUrl,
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
  } catch (error: any) {
    console.error('❌ Error uploading base64 image to Cloudinary:', error);
    res.status(500).json({ success: false, message: error.message || 'Base64 upload failed' });
  }
});

/**
 * Upload room cover image directly to Cloudinary
 * POST /api/images/upload/room/:roomId
 */
router.post('/upload/room/:roomId', authMiddleware as any, uploadImage.single('image'), async (req: any, res: Response): Promise<void> => {
  try {
    const { roomId } = req.params;

    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file provided' });
      return;
    }

    const cloudResult = await uploadToCloudinary(req.file, 'rooms');

    res.json({
      success: true,
      message: 'Room cover uploaded and optimized via Cloudinary',
      data: {
        filename: req.file.originalname,
        url: cloudResult.secureUrl || cloudResult.optimizedUrl,
        optimizedUrl: cloudResult.optimizedUrl,
        thumbnailUrl: cloudResult.thumbnailUrl,
        publicId: cloudResult.publicId,
        roomId,
        provider: 'cloudinary',
      },
    });
  } catch (error: any) {
    console.error('❌ Error uploading room image to Cloudinary:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Upload user avatar/profile image directly to Cloudinary
 * POST /api/images/upload/user/:userId
 */
router.post('/upload/user/:userId', authMiddleware as any, uploadImage.single('image'), async (req: any, res: Response): Promise<void> => {
  try {
    const { userId } = req.params;

    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file provided' });
      return;
    }

    const cloudResult = await uploadToCloudinary(req.file, 'users', [
      { width: 400, height: 400, crop: 'fill', gravity: 'face' },
    ]);

    res.json({
      success: true,
      message: 'User avatar uploaded and optimized via Cloudinary',
      data: {
        filename: req.file.originalname,
        url: cloudResult.secureUrl || cloudResult.optimizedUrl,
        optimizedUrl: cloudResult.optimizedUrl,
        thumbnailUrl: cloudResult.thumbnailUrl,
        publicId: cloudResult.publicId,
        userId,
        provider: 'cloudinary',
      },
    });
  } catch (error: any) {
    console.error('❌ Error uploading user image to Cloudinary:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * Upload agency logo directly to Cloudinary with 512x512 square crop & auto-format/auto-quality optimization
 * POST /api/images/upload/agency/:agencyId
 */
router.post('/upload/agency/:agencyId', authMiddleware as any, uploadImage.single('image'), async (req: any, res: Response): Promise<void> => {
  try {
    const { agencyId } = req.params;

    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file provided' });
      return;
    }

    if (!isCloudinaryConfigured()) {
      res.status(500).json({
        success: false,
        message: 'Cloudinary configuration is missing on server',
      });
      return;
    }

    const cloudResult = await uploadToCloudinary(req.file, 'agencies');

    console.log(`☁️ [Cloudinary] Agency logo uploaded & optimized (${agencyId}): ${cloudResult.optimizedUrl}`);

    res.json({
      success: true,
      message: 'Agency logo uploaded and optimized via Cloudinary',
      data: {
        filename: req.file.originalname || `agency_${agencyId}_${Date.now()}`,
        url: cloudResult.optimizedUrl || cloudResult.secureUrl,
        secureUrl: cloudResult.secureUrl,
        optimizedUrl: cloudResult.optimizedUrl,
        thumbnailUrl: cloudResult.thumbnailUrl,
        publicId: cloudResult.publicId,
        agencyId,
        provider: 'cloudinary',
      },
    });
  } catch (error: any) {
    console.error('❌ Error uploading agency logo to Cloudinary:', error);
    res.status(500).json({ success: false, message: error.message || 'Agency logo upload failed' });
  }
});

/**
 * Delete image from Cloudinary
 * DELETE /api/images/:filename
 */
router.delete('/:filename', authMiddleware as any, adminOnly as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const { filename } = req.params;

    const publicId = filename.startsWith('winlive/') ? filename : `winlive/${filename}`;
    const deleted = await deleteFromCloudinary(publicId);
    res.json({
      success: deleted,
      message: deleted ? 'Image deleted from Cloudinary' : 'Failed to delete from Cloudinary',
    });
  } catch (error: any) {
    console.error('❌ Error deleting image from Cloudinary:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;

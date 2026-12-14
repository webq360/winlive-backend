import { Router } from 'express';
import type { AuthenticatedRequest } from '../types';
import { authMiddleware, adminOrEmployeePermission, optionalAuth } from '../middleware/auth';
import {
  getMoments,
  createMoment,
  toggleLikeMoment,
  getMomentComments,
  addMomentComment,
  giftMoment,
  shareMoment,
  toggleBookmarkMoment,
  getMomentWebPreview,
  getAllMomentsAdmin,
  updateMomentStatusAdmin,
  deleteMomentAdmin,
} from '../controllers/momentController';

const router = Router();

// Web preview & deep link redirect
router.get('/:id/preview', getMomentWebPreview);

// Admin routes
router.get('/admin/all', authMiddleware, adminOrEmployeePermission('post', 'view'), getAllMomentsAdmin);
router.patch('/:id/status', authMiddleware, adminOrEmployeePermission('post', 'edit'), updateMomentStatusAdmin);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('post', 'delete'), deleteMomentAdmin);

// Public reads (with optional auth for privacy/follow state) & authenticated mutations
router.get('/', optionalAuth as any, getMoments);
router.post('/create', authMiddleware, (req, res, next) => {
  if ((req as AuthenticatedRequest).user?.type === 'employee') {
    res.status(403).json({ success: false, message: 'Employee posts must use the official post route' });
    return;
  }
  next();
}, createMoment);
router.post('/employee/create', authMiddleware, adminOrEmployeePermission('post', 'create'), (req, _res, next) => {
  const { caption, image, images, hashtag, music, location } = req.body ?? {};
  req.body = { caption, image, images, hashtag, music, location, username: 'WinLive Official', privacy: 'public' };
  next();
}, createMoment);
router.post('/:id/like', authMiddleware as any, toggleLikeMoment);
router.get('/:id/comments', optionalAuth as any, getMomentComments);
router.post('/:id/comment', authMiddleware as any, addMomentComment);
router.post('/:id/gift', authMiddleware as any, giftMoment);
router.post('/:id/share', authMiddleware as any, shareMoment);
router.post('/:id/bookmark', authMiddleware as any, toggleBookmarkMoment);

export default router;


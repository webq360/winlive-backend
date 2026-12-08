import { Router } from 'express';
import { authMiddleware, adminOnly, optionalAuth } from '../middleware/auth';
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
router.get('/admin/all', authMiddleware as any, adminOnly as any, getAllMomentsAdmin);
router.patch('/:id/status', authMiddleware as any, adminOnly as any, updateMomentStatusAdmin);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteMomentAdmin);

// Public reads (with optional auth for privacy/follow state) & authenticated mutations
router.get('/', optionalAuth as any, getMoments);
router.post('/create', authMiddleware as any, createMoment);
router.post('/:id/like', authMiddleware as any, toggleLikeMoment);
router.get('/:id/comments', optionalAuth as any, getMomentComments);
router.post('/:id/comment', authMiddleware as any, addMomentComment);
router.post('/:id/gift', authMiddleware as any, giftMoment);
router.post('/:id/share', authMiddleware as any, shareMoment);
router.post('/:id/bookmark', authMiddleware as any, toggleBookmarkMoment);

export default router;


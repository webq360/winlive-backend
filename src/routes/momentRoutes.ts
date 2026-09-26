import { Router } from 'express';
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
router.get('/admin/all', getAllMomentsAdmin);
router.patch('/:id/status', updateMomentStatusAdmin);
router.delete('/:id', deleteMomentAdmin);

// Public & user routes
router.get('/', getMoments);
router.post('/create', createMoment);
router.post('/:id/like', toggleLikeMoment);
router.get('/:id/comments', getMomentComments);
router.post('/:id/comment', addMomentComment);
router.post('/:id/gift', giftMoment);
router.post('/:id/share', shareMoment);
router.post('/:id/bookmark', toggleBookmarkMoment);

export default router;


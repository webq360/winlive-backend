import { Router } from 'express';
import {
  getMoments,
  createMoment,
  toggleLikeMoment,
  getMomentComments,
  addMomentComment,
  giftMoment,
  shareMoment,
} from '../controllers/momentController';

const router = Router();

// Public & user routes
router.get('/', getMoments);
router.post('/create', createMoment);
router.post('/:id/like', toggleLikeMoment);
router.get('/:id/comments', getMomentComments);
router.post('/:id/comment', addMomentComment);
router.post('/:id/gift', giftMoment);
router.post('/:id/share', shareMoment);

export default router;


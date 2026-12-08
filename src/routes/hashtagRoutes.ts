import { Router } from 'express';
import {
  getHashtags,
  getAllHashtagsAdmin,
  createHashtag,
  updateHashtag,
  toggleHashtagStatus,
  deleteHashtag,
} from '../controllers/hashtagController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Public & App routes
router.get('/', getHashtags);

// Admin routes
router.get('/admin', authMiddleware as any, adminOnly as any, getAllHashtagsAdmin);
router.post('/', authMiddleware as any, adminOnly as any, createHashtag);
router.put('/:id', authMiddleware as any, adminOnly as any, updateHashtag);
router.patch('/:id/status', authMiddleware as any, adminOnly as any, toggleHashtagStatus);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteHashtag);

export default router;

import { Router } from 'express';
import {
  getHashtags,
  getAllHashtagsAdmin,
  createHashtag,
  updateHashtag,
  toggleHashtagStatus,
  deleteHashtag,
} from '../controllers/hashtagController';

import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Public & App routes
router.get('/', getHashtags);

// Admin routes
router.get('/admin', authMiddleware, adminOrEmployeePermission('hashtag', 'view'), getAllHashtagsAdmin);
router.post('/', authMiddleware, adminOrEmployeePermission('hashtag', 'create'), createHashtag);
router.put('/:id', authMiddleware, adminOrEmployeePermission('hashtag', 'edit'), updateHashtag);
router.patch('/:id/status', authMiddleware, adminOrEmployeePermission('hashtag', 'edit'), toggleHashtagStatus);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('hashtag', 'delete'), deleteHashtag);

export default router;

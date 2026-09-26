import { Router } from 'express';
import {
  getHashtags,
  getAllHashtagsAdmin,
  createHashtag,
  updateHashtag,
  toggleHashtagStatus,
  deleteHashtag,
} from '../controllers/hashtagController';

const router = Router();

// Public & App routes
router.get('/', getHashtags);

// Admin routes
router.get('/admin', getAllHashtagsAdmin);
router.post('/', createHashtag);
router.put('/:id', updateHashtag);
router.patch('/:id/status', toggleHashtagStatus);
router.delete('/:id', deleteHashtag);

export default router;

import { Router } from 'express';
import {
  getRankings,
  getRankingsPreview,
  toggleExcludeUser,
  sendWinnerReward,
} from '../controllers/rankingController';
import { optionalAuth } from '../middleware/auth';

const router = Router();

// Public / Mobile App routes (supports optional auth to resolve user's own rank)
router.get('/', optionalAuth as any, getRankings);
router.get('/preview', getRankingsPreview);

// Admin endpoints
router.patch('/admin/exclude/:userId', optionalAuth as any, toggleExcludeUser);
router.post('/admin/reward', optionalAuth as any, sendWinnerReward);

export default router;


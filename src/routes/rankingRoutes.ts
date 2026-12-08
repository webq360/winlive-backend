import { Router } from 'express';
import {
  getRankings,
  getRankingsPreview,
  toggleExcludeUser,
  sendWinnerReward,
} from '../controllers/rankingController';
import { authMiddleware, adminOnly, optionalAuth } from '../middleware/auth';

const router = Router();

// Public / Mobile App routes (supports optional auth to resolve user's own rank)
router.get('/', optionalAuth as any, getRankings);
router.get('/preview', getRankingsPreview);

// Admin endpoints
router.patch('/admin/exclude/:userId', authMiddleware as any, adminOnly as any, toggleExcludeUser);
router.post('/admin/reward', authMiddleware as any, adminOnly as any, sendWinnerReward);

export default router;


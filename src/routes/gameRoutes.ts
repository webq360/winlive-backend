import { Router } from 'express';
import {
  getGames,
  getGameCatalog,
  getGameSettings,
  launchGame,
  updateGameSettings,
  getGameById,
  createGame,
  updateGame,
  deleteGame,
  toggleGameStatus,
  getGameHistory,
  recordGamePlay,
} from '../controllers/gameController';

import { authMiddleware, adminOnly, optionalAuth } from '../middleware/auth';

import { asyncHandler } from '../middleware/errorHandler';

const router = Router();

// Game routes
router.get('/', optionalAuth, asyncHandler(getGames));
router.get('/manage', authMiddleware, adminOnly, asyncHandler(getGames));
router.get('/catalog', asyncHandler(getGameCatalog));
router.get('/settings', asyncHandler(getGameSettings));
router.patch('/settings', authMiddleware, adminOnly, asyncHandler(updateGameSettings));
router.get('/history', authMiddleware, adminOnly, getGameHistory);
router.post('/record-play', authMiddleware, adminOnly, recordGamePlay);
router.get('/:id/launch', asyncHandler(launchGame));
router.get('/:id', optionalAuth, asyncHandler(getGameById));
router.post('/', authMiddleware, adminOnly, createGame);
router.put('/:id', authMiddleware, adminOnly, updateGame);
router.delete('/:id', authMiddleware, adminOnly, asyncHandler(deleteGame));
router.patch('/:id/status', authMiddleware, adminOnly, asyncHandler(toggleGameStatus));

export default router;


import { Router } from 'express';
import {
  getGames,
  getGameById,
  createGame,
  updateGame,
  deleteGame,
  toggleGameStatus,
  getGameHistory,
  recordGamePlay,
} from '../controllers/gameController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Game routes
router.get('/', getGames);
router.get('/history', authMiddleware as any, adminOnly as any, getGameHistory);
router.post('/record-play', authMiddleware as any, recordGamePlay);
router.get('/:id', getGameById);
router.post('/', authMiddleware as any, adminOnly as any, createGame);
router.put('/:id', authMiddleware as any, adminOnly as any, updateGame);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteGame);
router.patch('/:id/status', authMiddleware as any, adminOnly as any, toggleGameStatus);

export default router;


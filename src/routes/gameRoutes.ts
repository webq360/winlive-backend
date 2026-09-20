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

const router = Router();

// Game routes
router.get('/', getGames);
router.get('/history', getGameHistory);
router.post('/record-play', recordGamePlay);
router.get('/:id', getGameById);
router.post('/', createGame);
router.put('/:id', updateGame);
router.delete('/:id', deleteGame);
router.patch('/:id/status', toggleGameStatus);

export default router;


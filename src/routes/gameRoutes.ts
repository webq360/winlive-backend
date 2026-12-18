import { Router } from 'express';
import {
  getGames,
  getManagedGames,
  getBroadcastManagedGames,
  setBroadcastGames,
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

import { authMiddleware, adminOnly, adminOrEmployeePermission, optionalAuth } from '../middleware/auth';

import { asyncHandler } from '../middleware/errorHandler';

const router = Router();

// Game routes
router.get('/', optionalAuth, asyncHandler(getGames));
router.get('/manage', authMiddleware, adminOrEmployeePermission('games', 'view'), asyncHandler(getManagedGames));
router.get('/broadcast/manage', authMiddleware, adminOrEmployeePermission('broadcastGame', 'view'), asyncHandler(getBroadcastManagedGames));
router.patch('/broadcast/manage', authMiddleware, adminOrEmployeePermission('broadcastGame', 'edit'), asyncHandler(setBroadcastGames));
router.get('/catalog', asyncHandler(getGameCatalog));
router.get('/settings', asyncHandler(getGameSettings));
router.patch('/settings', authMiddleware, adminOnly, asyncHandler(updateGameSettings));
router.get('/history', authMiddleware, adminOrEmployeePermission('gamesHistory', 'view'), getGameHistory);
router.post('/record-play', authMiddleware, adminOnly, recordGamePlay);
router.get('/:id/launch', asyncHandler(launchGame));
router.get('/:id', optionalAuth, asyncHandler(getGameById));
router.post('/', authMiddleware, adminOrEmployeePermission('games', 'create'), createGame);
router.put('/:id', authMiddleware, adminOrEmployeePermission('games', 'edit'), updateGame);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('games', 'delete'), asyncHandler(deleteGame));
router.patch('/:id/status', authMiddleware, adminOrEmployeePermission('games', 'edit'), asyncHandler(toggleGameStatus));

export default router;


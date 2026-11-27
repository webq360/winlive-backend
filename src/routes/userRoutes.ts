import { Router } from 'express';
import { authMiddleware, adminOnly, optionalAuth } from '../middleware/auth';
import {
  getUsers,
  getAdminHosts,
  getUserById,
  createUser,
  updateUser,
  updateUserStatus,
  updateUserCoins,
  deleteUser,
  deleteAdminHost,
  toggleFollowUser,
  getUserContributors,
  getUserRelations,
  toggleBlockUser,
  checkBlockStatus,
  submitUserReport,
  getUserPreferences,
  updateUserPreferences,
  changeUserPassword,
} from '../controllers/userController';

const router = Router();

// User & Host management endpoints
router.get('/', getUsers);
router.get('/hosts', getAdminHosts);
router.delete('/hosts/:id', authMiddleware as any, adminOnly as any, deleteAdminHost);
router.get('/:id', getUserById);
router.get('/:id/relations', getUserRelations);
router.get('/:id/contributors', getUserContributors);
router.get('/:id/block-status', optionalAuth, checkBlockStatus);
router.get('/:id/preferences', optionalAuth, getUserPreferences);
router.patch('/:id/preferences', optionalAuth, updateUserPreferences);
router.post('/:id/follow', toggleFollowUser);
router.post('/:id/block', optionalAuth, toggleBlockUser);
router.post('/:id/report', optionalAuth, submitUserReport);
router.post('/:id/change-password', authMiddleware as any, adminOnly as any, changeUserPassword);
router.post('/', authMiddleware as any, adminOnly as any, createUser);
router.put('/:id', authMiddleware as any, adminOnly as any, updateUser);
router.patch('/:id/status', authMiddleware as any, adminOnly as any, updateUserStatus);
router.patch('/:id/coins', authMiddleware as any, adminOnly as any, updateUserCoins);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteUser);

export default router;

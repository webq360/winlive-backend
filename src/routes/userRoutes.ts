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
  getMyBlockedUsers,
  submitUserReport,
  getUserPreferences,
  updateUserPreferences,
  changeUserPassword,
} from '../controllers/userController';

const router = Router();

// User & Host management endpoints
router.get('/', authMiddleware as any, getUsers);
router.get('/hosts', authMiddleware as any, adminOnly as any, getAdminHosts);
router.delete('/hosts/:id', authMiddleware as any, adminOnly as any, deleteAdminHost);
router.get('/me/blocked', authMiddleware as any, getMyBlockedUsers);
router.get('/:id', optionalAuth, getUserById);
router.get('/:id/relations', optionalAuth, getUserRelations);
router.get('/:id/contributors', optionalAuth, getUserContributors);
router.get('/:id/block-status', authMiddleware as any, checkBlockStatus);
router.get('/:id/preferences', authMiddleware as any, getUserPreferences);
router.patch('/:id/preferences', authMiddleware as any, updateUserPreferences);
router.post('/:id/follow', authMiddleware as any, toggleFollowUser);
router.post('/:id/block', authMiddleware as any, toggleBlockUser);
router.post('/:id/report', authMiddleware as any, submitUserReport);
router.post('/:id/change-password', authMiddleware as any, adminOnly as any, changeUserPassword);
router.post('/', authMiddleware as any, adminOnly as any, createUser);
router.put('/:id', authMiddleware as any, adminOnly as any, updateUser);
router.patch('/:id/status', authMiddleware as any, adminOnly as any, updateUserStatus);
router.patch('/:id/coins', authMiddleware as any, adminOnly as any, updateUserCoins);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteUser);

export default router;

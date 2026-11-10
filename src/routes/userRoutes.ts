import { Router } from 'express';
import { optionalAuth } from '../middleware/auth';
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
router.delete('/hosts/:id', deleteAdminHost);
router.get('/:id', getUserById);
router.get('/:id/contributors', getUserContributors);
router.get('/:id/block-status', optionalAuth, checkBlockStatus);
router.get('/:id/preferences', optionalAuth, getUserPreferences);
router.patch('/:id/preferences', optionalAuth, updateUserPreferences);
router.post('/:id/follow', toggleFollowUser);
router.post('/:id/block', optionalAuth, toggleBlockUser);
router.post('/:id/report', optionalAuth, submitUserReport);
router.post('/:id/change-password', changeUserPassword);
router.post('/', createUser);
router.put('/:id', updateUser);
router.patch('/:id/status', updateUserStatus);
router.patch('/:id/coins', updateUserCoins);
router.delete('/:id', deleteUser);

export default router;

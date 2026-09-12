import { Router } from 'express';
import {
  getUsers,
  getAdminHosts,
  getUserById,
  createUser,
  updateUser,
  updateUserStatus,
  updateUserCoins,
  deleteUser,
} from '../controllers/userController';

const router = Router();

// User & Host management endpoints
router.get('/', getUsers);
router.get('/hosts', getAdminHosts);
router.get('/:id', getUserById);
router.post('/', createUser);
router.put('/:id', updateUser);
router.patch('/:id/status', updateUserStatus);
router.patch('/:id/coins', updateUserCoins);
router.delete('/:id', deleteUser);

export default router;

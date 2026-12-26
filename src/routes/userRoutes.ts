import { Router } from 'express';
import type { AuthenticatedRequest } from '../types';
import { authMiddleware, adminOnly, adminOrEmployeePermission, optionalAuth } from '../middleware/auth';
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
  getAdminHostCandidates,
  assignAdminHost,
  updateAdminHost,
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
router.get('/', authMiddleware, (req, res, next) => {
  if ((req as AuthenticatedRequest).user?.type === 'employee') {
    res.status(403).json({ success: false, message: 'Use the employee users workspace' });
    return;
  }
  next();
}, getUsers);

router.get('/employee', authMiddleware, adminOrEmployeePermission('users', 'view'), getUsers);
router.post('/employee', authMiddleware, adminOrEmployeePermission('users', 'create'), (req, res) => {
  if (res.locals.employeePermissions) {
    req.body = { ...req.body, coins: 0, beans: 0, vipStatus: 'none', status: 'active', level: 1 };
  }
  return createUser(req, res);
});
router.put('/employee/:id', authMiddleware, adminOrEmployeePermission('users', 'edit', 'role'), (req, res) => {
  const permissions: string[] | undefined = res.locals.employeePermissions;
  if (permissions) {
    const allows = (action: string) => permissions.includes('users') || permissions.includes(`users:${action}`);
    const editable = ['username', 'fullName', 'email', 'phone', 'gender', 'country', 'dateOfBirth', 'password'];
    const update = allows('edit')
      ? Object.fromEntries(Object.entries(req.body ?? {}).filter(([field]) => editable.includes(field)))
      : {};
    req.body = { ...update, ...(allows('role') && req.body?.vipStatus ? { vipStatus: req.body.vipStatus } : {}) };
  }
  return updateUser(req, res);
});
router.patch('/employee/:id/status', authMiddleware, adminOrEmployeePermission('users', 'status'), updateUserStatus);
router.patch('/employee/:id/coins', authMiddleware, adminOrEmployeePermission('users', 'coins'), updateUserCoins);
router.post('/employee/:id/change-password', authMiddleware, adminOrEmployeePermission('users', 'edit'), changeUserPassword);
router.delete('/employee/:id', authMiddleware, adminOrEmployeePermission('users', 'delete'), deleteUser);
router.get('/hosts', authMiddleware, adminOrEmployeePermission('hosts', 'view'), getAdminHosts);
router.get('/hosts/candidates', authMiddleware, adminOrEmployeePermission('hosts', 'create'), getAdminHostCandidates);
router.post('/hosts', authMiddleware, adminOrEmployeePermission('hosts', 'create'), assignAdminHost);
router.patch('/hosts/:id', authMiddleware, adminOrEmployeePermission('hosts', 'edit'), updateAdminHost);
router.delete('/hosts/:id', authMiddleware, adminOrEmployeePermission('hosts', 'delete'), deleteAdminHost);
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

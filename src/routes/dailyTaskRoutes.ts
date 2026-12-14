import { Router } from 'express';
import {
  getTodayTasks,
  claimCheckIn,
  claimTaskReward,
  reportTaskProgress,
  getAdminTasksAndConfig,
  createAdminTask,
  updateAdminTask,
  toggleAdminTask,
  deleteAdminTask,
  updateCheckInConfig,
} from '../controllers/dailyTaskController';
import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// User Endpoints
router.get('/today', authMiddleware as any, getTodayTasks);
router.post('/check-in', authMiddleware as any, claimCheckIn);
router.post('/claim/:taskKey', authMiddleware as any, claimTaskReward);
router.post('/progress', authMiddleware as any, reportTaskProgress);

// Admin Endpoints
router.get('/admin', authMiddleware, adminOrEmployeePermission('dailyTasks', 'view'), getAdminTasksAndConfig);
router.post('/admin/task', authMiddleware, adminOrEmployeePermission('dailyTasks', 'create'), createAdminTask);
router.put('/admin/task/:id', authMiddleware, adminOrEmployeePermission('dailyTasks', 'edit'), updateAdminTask);
router.patch('/admin/task/:id/toggle', authMiddleware, adminOrEmployeePermission('dailyTasks', 'edit'), toggleAdminTask);
router.delete('/admin/task/:id', authMiddleware, adminOrEmployeePermission('dailyTasks', 'delete'), deleteAdminTask);
router.put('/admin/check-in-config', authMiddleware, adminOrEmployeePermission('dailyTasks', 'edit'), updateCheckInConfig);

export default router;


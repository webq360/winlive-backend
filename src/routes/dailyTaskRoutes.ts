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
import { authMiddleware, optionalAuth } from '../middleware/auth';

const router = Router();

// User Endpoints
router.get('/today', authMiddleware as any, getTodayTasks);
router.post('/check-in', authMiddleware as any, claimCheckIn);
router.post('/claim/:taskKey', authMiddleware as any, claimTaskReward);
router.post('/progress', authMiddleware as any, reportTaskProgress);

// Admin Endpoints
router.get('/admin', optionalAuth as any, getAdminTasksAndConfig);
router.post('/admin/task', optionalAuth as any, createAdminTask);
router.put('/admin/task/:id', optionalAuth as any, updateAdminTask);
router.patch('/admin/task/:id/toggle', optionalAuth as any, toggleAdminTask);
router.delete('/admin/task/:id', optionalAuth as any, deleteAdminTask);
router.put('/admin/check-in-config', optionalAuth as any, updateCheckInConfig);

export default router;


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
import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// User Endpoints
router.get('/today', authMiddleware as any, getTodayTasks);
router.post('/check-in', authMiddleware as any, claimCheckIn);
router.post('/claim/:taskKey', authMiddleware as any, claimTaskReward);
router.post('/progress', authMiddleware as any, reportTaskProgress);

// Admin Endpoints
router.get('/admin', authMiddleware as any, adminOnly as any, getAdminTasksAndConfig);
router.post('/admin/task', authMiddleware as any, adminOnly as any, createAdminTask);
router.put('/admin/task/:id', authMiddleware as any, adminOnly as any, updateAdminTask);
router.patch('/admin/task/:id/toggle', authMiddleware as any, adminOnly as any, toggleAdminTask);
router.delete('/admin/task/:id', authMiddleware as any, adminOnly as any, deleteAdminTask);
router.put('/admin/check-in-config', authMiddleware as any, adminOnly as any, updateCheckInConfig);

export default router;


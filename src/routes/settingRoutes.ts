import { Router } from 'express';
import { getSettings, getEconomySettings, updateSettings } from '../controllers/settingController';

import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Public GET endpoints for apps & frontend
router.get('/economy', getEconomySettings);
router.get('/', getSettings);
router.get('/employee', authMiddleware, adminOrEmployeePermission('settings', 'view'), getSettings);
router.put('/employee', authMiddleware, adminOrEmployeePermission('settings', 'edit'), updateSettings);
// Admin-only settings mutations
router.put('/', authMiddleware as any, adminOnly as any, updateSettings);
router.post('/', authMiddleware as any, adminOnly as any, updateSettings);

export default router;

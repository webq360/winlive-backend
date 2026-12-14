import { Router } from 'express';
import { getDashboardOverview } from '../controllers/dashboardController';

import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

router.get('/overview', authMiddleware, adminOnly, (req, res) => getDashboardOverview(req, res));
router.get('/employee/overview', authMiddleware, adminOrEmployeePermission('dashboard', 'view'),
  (req, res) => getDashboardOverview(req, res, false));
router.get('/employee/analytics', authMiddleware, adminOrEmployeePermission('dashboard', 'analytics'),
  (req, res) => getDashboardOverview(req, res));
router.get('/', authMiddleware as any, adminOnly as any, (req, res) => getDashboardOverview(req, res));

export default router;


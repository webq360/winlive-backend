import { Router } from 'express';
import { getDashboardOverview } from '../controllers/dashboardController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

router.get('/overview', authMiddleware as any, adminOnly as any, getDashboardOverview);
router.get('/', authMiddleware as any, adminOnly as any, getDashboardOverview);

export default router;


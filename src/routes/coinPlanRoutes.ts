import { Router } from 'express';
import {
  getAllPlans,
  getPlanById,
  createPlan,
  updatePlan,
  deletePlan,
  togglePlanStatus,
  getPlanStats,
} from '../controllers/coinPlanController';

import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Stats
router.get('/stats', authMiddleware, adminOrEmployeePermission('plan', 'view'), getPlanStats);

// Public catalog GET; Admin-only mutations
router.get('/', getAllPlans);
router.get('/employee', authMiddleware, adminOrEmployeePermission('plan', 'view'), getAllPlans);
router.get('/:id', getPlanById);
router.post('/', authMiddleware, adminOrEmployeePermission('plan', 'create'), createPlan);
router.put('/:id', authMiddleware, adminOrEmployeePermission('plan', 'edit'), updatePlan);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('plan', 'delete'), deletePlan);
router.patch('/:id/toggle-status', authMiddleware, adminOrEmployeePermission('plan', 'edit'), togglePlanStatus);

export default router;


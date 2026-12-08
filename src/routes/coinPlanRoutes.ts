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

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Stats
router.get('/stats', authMiddleware as any, adminOnly as any, getPlanStats);

// Public catalog GET; Admin-only mutations
router.get('/', getAllPlans);
router.get('/:id', getPlanById);
router.post('/', authMiddleware as any, adminOnly as any, createPlan);
router.put('/:id', authMiddleware as any, adminOnly as any, updatePlan);
router.delete('/:id', authMiddleware as any, adminOnly as any, deletePlan);
router.patch('/:id/toggle-status', authMiddleware as any, adminOnly as any, togglePlanStatus);

export default router;


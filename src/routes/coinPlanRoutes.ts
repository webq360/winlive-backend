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

const router = Router();

// Stats
router.get('/stats', getPlanStats);

// Main CRUD
router.get('/', getAllPlans);
router.get('/:id', getPlanById);
router.post('/', createPlan);
router.put('/:id', updatePlan);
router.delete('/:id', deletePlan);
router.patch('/:id/toggle-status', togglePlanStatus);

export default router;


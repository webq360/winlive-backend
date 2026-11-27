import { Router } from 'express';
import {
  getSalaryTiers,
  createSalaryTier,
  updateSalaryTier,
  deleteSalaryTier,
  seedDefaultHostPolicy,
  getHostSalaryOverview,
  getAgencySalaryOverview,
  getBDSalaryOverview,
  getBDMSalaryOverview,
  claimHostDailyTask,
} from '../controllers/salaryController';
import { authMiddleware } from '../middleware/auth';

const router = Router();

// Tiers & Category Configurations
router.get('/tiers', getSalaryTiers);
router.post('/tiers', createSalaryTier);
router.post('/tiers/seed-host-policy', seedDefaultHostPolicy);
router.put('/tiers/:id', updateSalaryTier);
router.delete('/tiers/:id', deleteSalaryTier);

// Overviews & Calculated Live Salaries
router.get('/hosts/overview', getHostSalaryOverview);
router.get('/agencies/overview', getAgencySalaryOverview);
router.get('/bd/overview', getBDSalaryOverview);
router.get('/bdm/overview', getBDMSalaryOverview);

// Host Daily Mission Claiming
router.post('/claim-task', authMiddleware, claimHostDailyTask);

export default router;

import { Router } from 'express';
import {
  getSalaryTiers,
  createSalaryTier,
  updateSalaryTier,
  deleteSalaryTier,
  seedDefaultHostPolicy,
  seedDefaultAgencyPolicy,
  getHostSalaryOverview,
  getAgencySalaryOverview,
  getAgencySupportPolicy,
  updateAgencySupportPolicy,
  updateAgencySupportOverride,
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
router.post('/tiers/seed-agency-policy', seedDefaultAgencyPolicy);
router.put('/tiers/:id', updateSalaryTier);
router.delete('/tiers/:id', deleteSalaryTier);

// Overviews & Calculated Live Salaries
router.get('/hosts/overview', getHostSalaryOverview);
router.get('/agencies/overview', getAgencySalaryOverview);
router.get('/agencies/support-policy', getAgencySupportPolicy);
router.put('/agencies/support-policy', updateAgencySupportPolicy);
router.put('/agencies/:agencyId/support-override', updateAgencySupportOverride);
router.get('/bd/overview', getBDSalaryOverview);
router.get('/bdm/overview', getBDMSalaryOverview);

// Host Daily Mission Claiming
router.post('/claim-task', authMiddleware, claimHostDailyTask);

export default router;

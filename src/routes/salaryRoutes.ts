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
import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Tiers & Category Configurations (read public, mutations admin-only)
router.get('/tiers', getSalaryTiers);
router.post('/tiers', authMiddleware as any, adminOnly as any, createSalaryTier);
router.post('/tiers/seed-host-policy', authMiddleware as any, adminOnly as any, seedDefaultHostPolicy);
router.post('/tiers/seed-agency-policy', authMiddleware as any, adminOnly as any, seedDefaultAgencyPolicy);
router.put('/tiers/:id', authMiddleware as any, adminOnly as any, updateSalaryTier);
router.delete('/tiers/:id', authMiddleware as any, adminOnly as any, deleteSalaryTier);

// Overviews & Calculated Live Salaries (Admin-only)
router.get('/hosts/overview', authMiddleware, adminOrEmployeePermission('hostSalary', 'view'), getHostSalaryOverview);
router.get('/agencies/overview', authMiddleware, adminOrEmployeePermission('agencySalary', 'view'), getAgencySalaryOverview);
router.get('/agencies/support-policy', authMiddleware, adminOrEmployeePermission('agencySalary', 'view'), getAgencySupportPolicy);
router.put('/agencies/support-policy', authMiddleware as any, adminOnly as any, updateAgencySupportPolicy);
router.put('/agencies/:agencyId/support-override', authMiddleware as any, adminOnly as any, updateAgencySupportOverride);
router.get('/bd/overview', authMiddleware, adminOrEmployeePermission('bdSalary', 'view'), getBDSalaryOverview);
router.get('/bdm/overview', authMiddleware, adminOrEmployeePermission('bdmSalary', 'view'), getBDMSalaryOverview);

// Host Daily Mission Claiming
router.post('/claim-task', authMiddleware, claimHostDailyTask);

export default router;

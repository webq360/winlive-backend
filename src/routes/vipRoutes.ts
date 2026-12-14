import { Router } from 'express';
import {
  getVipPackages,
  getVipPackageById,
  createVipPackage,
  updateVipPackage,
  deleteVipPackage,
  getVipMembers,
  grantVipMember,
  updateVipMember,
  deleteVipMember,
  purchaseVip,
  getMyVipStatus,
} from '../controllers/vipController';
import { getRankings } from '../controllers/rankingController';
import { authMiddleware, adminOrEmployeePermission, optionalAuth } from '../middleware/auth';

const router = Router();

// VIP Packages (Public GET; Admin CRUD)
router.get('/packages', getVipPackages);
router.get('/packages/:id', getVipPackageById);
router.post('/packages', authMiddleware, adminOrEmployeePermission('vipPackages', 'create'), createVipPackage);
router.put('/packages/:id', authMiddleware, adminOrEmployeePermission('vipPackages', 'edit'), updateVipPackage);
router.delete('/packages/:id', authMiddleware, adminOrEmployeePermission('vipPackages', 'delete'), deleteVipPackage);

// VIP Members (Admin-only management)
router.get('/members', authMiddleware, adminOrEmployeePermission('vipMembers', 'view'), getVipMembers);
router.post('/members', authMiddleware, adminOrEmployeePermission('vipMembers', 'create'), grantVipMember);
router.put('/members/:id', authMiddleware, adminOrEmployeePermission('vipMembers', 'edit'), updateVipMember);
router.delete('/members/:id', authMiddleware, adminOrEmployeePermission('vipMembers', 'delete'), deleteVipMember);

// VIP Purchase & Status
router.post('/purchase', authMiddleware as any, purchaseVip);
router.get('/my-status', authMiddleware as any, getMyVipStatus);

// Rankings
router.get('/rankings', optionalAuth as any, getRankings);

export default router;


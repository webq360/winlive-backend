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
import { authMiddleware, adminOnly, optionalAuth } from '../middleware/auth';

const router = Router();

// VIP Packages (Public GET; Admin CRUD)
router.get('/packages', getVipPackages);
router.get('/packages/:id', getVipPackageById);
router.post('/packages', authMiddleware as any, adminOnly as any, createVipPackage);
router.put('/packages/:id', authMiddleware as any, adminOnly as any, updateVipPackage);
router.delete('/packages/:id', authMiddleware as any, adminOnly as any, deleteVipPackage);

// VIP Members (Admin-only management)
router.get('/members', authMiddleware as any, adminOnly as any, getVipMembers);
router.post('/members', authMiddleware as any, adminOnly as any, grantVipMember);
router.put('/members/:id', authMiddleware as any, adminOnly as any, updateVipMember);
router.delete('/members/:id', authMiddleware as any, adminOnly as any, deleteVipMember);

// VIP Purchase & Status
router.post('/purchase', authMiddleware as any, purchaseVip);
router.get('/my-status', authMiddleware as any, getMyVipStatus);

// Rankings
router.get('/rankings', optionalAuth as any, getRankings);

export default router;


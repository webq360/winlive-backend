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
import { optionalAuth } from '../middleware/auth';

const router = Router();

// VIP Packages
router.get('/packages', getVipPackages);
router.get('/packages/:id', getVipPackageById);
router.post('/packages', createVipPackage);
router.put('/packages/:id', updateVipPackage);
router.delete('/packages/:id', deleteVipPackage);

// VIP Members
router.get('/members', getVipMembers);
router.post('/members', grantVipMember);
router.put('/members/:id', updateVipMember);
router.delete('/members/:id', deleteVipMember);

// VIP Purchase & Status
router.post('/purchase', optionalAuth, purchaseVip);
router.get('/my-status', optionalAuth, getMyVipStatus);

// Rankings
router.get('/rankings', getRankings);

export default router;


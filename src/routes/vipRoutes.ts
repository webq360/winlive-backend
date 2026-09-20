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
  getRankings,
} from '../controllers/vipController';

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

// Rankings
router.get('/rankings', getRankings);

export default router;


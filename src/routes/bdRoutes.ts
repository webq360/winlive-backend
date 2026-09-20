import { Router } from 'express';
import {
  getBDs,
  getEligibleAgencyOwners,
  getBDById,
  createBD,
  updateBD,
  updateBDStatus,
  deleteBD,
} from '../controllers/bdController';

const router = Router();

router.get('/list', getBDs);
router.get('/eligible-agency-owners', getEligibleAgencyOwners);
router.get('/:id', getBDById);
router.post('/create', createBD);
router.put('/:id', updateBD);
router.patch('/:id/status', updateBDStatus);
router.delete('/:id', deleteBD);

export default router;

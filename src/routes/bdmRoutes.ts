import { Router } from 'express';
import {
  getBDMs,
  getEligibleBDMUsers,
  getBDMById,
  createBDM,
  updateBDM,
  updateBDMStatus,
  deleteBDM,
} from '../controllers/bdmController';

const router = Router();

router.get('/', getBDMs);
router.get('/list', getBDMs);
router.get('/eligible-users', getEligibleBDMUsers);
router.get('/:id', getBDMById);
router.post('/', createBDM);
router.post('/create', createBDM);
router.put('/:id', updateBDM);
router.patch('/:id/status', updateBDMStatus);
router.delete('/:id', deleteBDM);

export default router;

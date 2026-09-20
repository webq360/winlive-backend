import { Router } from 'express';
import {
  getLevels,
  getLevelById,
  createLevel,
  updateLevel,
  deleteLevel,
  clearAllLevels,
} from '../controllers/levelController';

const router = Router();

router.get('/', getLevels);
router.delete('/clear-all', clearAllLevels);
router.get('/:id', getLevelById);
router.post('/', createLevel);
router.put('/:id', updateLevel);
router.delete('/:id', deleteLevel);

export default router;

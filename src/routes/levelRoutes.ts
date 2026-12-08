import { Router } from 'express';
import {
  getLevels,
  getLevelById,
  createLevel,
  updateLevel,
  deleteLevel,
  clearAllLevels,
} from '../controllers/levelController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

router.get('/', getLevels);
router.delete('/clear-all', authMiddleware as any, adminOnly as any, clearAllLevels);
router.get('/:id', getLevelById);
router.post('/', authMiddleware as any, adminOnly as any, createLevel);
router.put('/:id', authMiddleware as any, adminOnly as any, updateLevel);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteLevel);

export default router;

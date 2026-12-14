import { Router } from 'express';
import {
  getLevels,
  getLevelById,
  createLevel,
  updateLevel,
  deleteLevel,
  clearAllLevels,
} from '../controllers/levelController';

import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

router.get('/', getLevels);

for (const [type, moduleKey] of [['wealth', 'wealthLevels'], ['charm', 'charmLevels']] as const) {
  const path = `/employee/${type}`;
  router.get(path, authMiddleware, adminOrEmployeePermission(moduleKey, 'view'), (req, res) => {
    req.query.type = type;
    return getLevels(req, res);
  });
  router.post(path, authMiddleware, adminOrEmployeePermission(moduleKey, 'create'), (req, res) => {
    req.body = { ...req.body, type };
    return createLevel(req, res);
  });
  router.put(`${path}/:id`, authMiddleware, adminOrEmployeePermission(moduleKey, 'edit'),
    (req, res) => updateLevel(req, res, type));
  router.delete(`${path}/:id`, authMiddleware, adminOrEmployeePermission(moduleKey, 'delete'),
    (req, res) => deleteLevel(req, res, type));
}
router.delete('/clear-all', authMiddleware as any, adminOnly as any, clearAllLevels);
router.get('/:id', getLevelById);
router.post('/', authMiddleware as any, adminOnly as any, createLevel);
router.put('/:id', authMiddleware as any, adminOnly as any, (req, res) => updateLevel(req, res));
router.delete('/:id', authMiddleware as any, adminOnly as any, (req, res) => deleteLevel(req, res));

export default router;

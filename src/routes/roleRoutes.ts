import { Router } from 'express';
import {
  getRoles,
  getRoleById,
  createRole,
  updateRole,
  deleteRole,
  getStaffs,
  getStaffById,
  createStaff,
  updateStaff,
  deleteStaff,
} from '../controllers/roleController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Staff Routes (Admin/Superadmin only)
router.get('/staff', authMiddleware as any, adminOnly as any, getStaffs);
router.get('/staff/:id', authMiddleware as any, adminOnly as any, getStaffById);
router.post('/staff', authMiddleware as any, adminOnly as any, createStaff);
router.put('/staff/:id', authMiddleware as any, adminOnly as any, updateStaff);
router.delete('/staff/:id', authMiddleware as any, adminOnly as any, deleteStaff);

// Access Roles Routes (Admin/Superadmin only)
router.get('/', authMiddleware as any, adminOnly as any, getRoles);
router.get('/:id', authMiddleware as any, adminOnly as any, getRoleById);
router.post('/', authMiddleware as any, adminOnly as any, createRole);
router.put('/:id', authMiddleware as any, adminOnly as any, updateRole);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteRole);

export default router;


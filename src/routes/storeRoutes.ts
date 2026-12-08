import { Router } from 'express';
import {
  getStoreItems,
  getStoreItemById,
  createStoreItem,
  updateStoreItem,
  deleteStoreItem,
  toggleStoreItemStatus,
  purchaseStoreItem,
  getMyItems,
  equipStoreItem,
} from '../controllers/storeController';
import { authMiddleware, adminOnly, optionalAuth } from '../middleware/auth';

const router = Router();

// Store CRUD Endpoints
router.get('/items', optionalAuth, getStoreItems);
router.get('/items/:id', optionalAuth, getStoreItemById);
router.post('/items', authMiddleware as any, adminOnly as any, createStoreItem);
router.put('/items/:id', authMiddleware as any, adminOnly as any, updateStoreItem);
router.delete('/items/:id', authMiddleware as any, adminOnly as any, deleteStoreItem);
router.patch('/items/:id/status', authMiddleware as any, adminOnly as any, toggleStoreItemStatus);

// Purchase Endpoint
router.post('/purchase', authMiddleware as any, purchaseStoreItem);

// My Items / Inventory & Equip Endpoints
router.get('/my-items', authMiddleware as any, getMyItems);
router.post('/equip', authMiddleware as any, equipStoreItem);

export default router;

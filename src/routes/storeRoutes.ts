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
import { optionalAuth } from '../middleware/auth';

const router = Router();

// Store CRUD Endpoints
router.get('/items', optionalAuth, getStoreItems);
router.get('/items/:id', optionalAuth, getStoreItemById);
router.post('/items', createStoreItem);
router.put('/items/:id', updateStoreItem);
router.delete('/items/:id', deleteStoreItem);
router.patch('/items/:id/status', toggleStoreItemStatus);

// Purchase Endpoint
router.post('/purchase', optionalAuth, purchaseStoreItem);

// My Items / Inventory & Equip Endpoints
router.get('/my-items', optionalAuth, getMyItems);
router.post('/equip', optionalAuth, equipStoreItem);

export default router;

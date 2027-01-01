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
  deleteMyItem,
  equipStoreItem,
} from '../controllers/storeController';
import { authMiddleware, adminOnly, userOnly, adminOrEmployeePermission, optionalAuth } from '../middleware/auth';

const router = Router();

// Store CRUD Endpoints
router.get('/items', optionalAuth, (req, res) => getStoreItems(req, res));
router.get('/items/:id', optionalAuth, getStoreItemById);
router.post('/items', authMiddleware as any, adminOnly as any, createStoreItem);
router.put('/items/:id', authMiddleware as any, adminOnly as any, (req, res) => updateStoreItem(req, res));
router.delete('/items/:id', authMiddleware as any, adminOnly as any, (req, res) => deleteStoreItem(req, res));
router.patch('/items/:id/status', authMiddleware as any, adminOnly as any, (req, res) => toggleStoreItemStatus(req, res));

// Employee routes pin every request to the granted store category.
const employeeStoreModules = {
  theme: 'storeThemes',
  avatar_frame: 'storeAvatarFrames',
  entry_effect: 'storeEntryEffects',
  special_badge: 'storeSpecialBadges',
  chat_bubble: 'storeChatBubbles',
} as const;

for (const [category, moduleKey] of Object.entries(employeeStoreModules)) {
  const path = `/employee/${category}/items`;
  router.get(path, authMiddleware, adminOrEmployeePermission(moduleKey, 'view'),
    (req, res) => getStoreItems(req, res, category));
  router.post(path, authMiddleware, adminOrEmployeePermission(moduleKey, 'create'), (req, res) => {
    req.body = { ...req.body, category, visibility: 'public', allowedUsers: [] };
    return createStoreItem(req, res);
  });
  router.put(`${path}/:id`, authMiddleware, adminOrEmployeePermission(moduleKey, 'edit'),
    (req, res) => updateStoreItem(req, res, category));
  router.patch(`${path}/:id/status`, authMiddleware, adminOrEmployeePermission(moduleKey, 'edit'),
    (req, res) => toggleStoreItemStatus(req, res, category));
  router.delete(`${path}/:id`, authMiddleware, adminOrEmployeePermission(moduleKey, 'delete'),
    (req, res) => deleteStoreItem(req, res, category));
}

// Purchase Endpoint
router.post('/purchase', authMiddleware as any, purchaseStoreItem);

// My Items / Inventory & Equip Endpoints
router.get('/my-items', authMiddleware as any, getMyItems);
router.delete('/my-items/:itemId', authMiddleware, userOnly, deleteMyItem);
router.post('/equip', authMiddleware as any, equipStoreItem);

export default router;

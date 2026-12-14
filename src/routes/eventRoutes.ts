import { Router } from 'express';
import {
  getEvents,
  getEventById,
  createEvent,
  updateEvent,
  deleteEvent,
  toggleEventStatus,
  joinEvent,
} from '../controllers/eventController';

import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

router.get('/employee', authMiddleware, adminOrEmployeePermission('events', 'view'), getEvents);
router.get('/', getEvents);
router.get('/:id', getEventById);
router.post('/', authMiddleware, adminOrEmployeePermission('events', 'create'), createEvent);
router.put('/:id', authMiddleware, adminOrEmployeePermission('events', 'edit'), updateEvent);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('events', 'delete'), deleteEvent);
router.patch('/:id/status', authMiddleware, adminOrEmployeePermission('events', 'edit'), toggleEventStatus);
router.post('/:id/join', authMiddleware as any, joinEvent);

export default router;


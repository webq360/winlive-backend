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

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

router.get('/', getEvents);
router.get('/:id', getEventById);
router.post('/', authMiddleware as any, adminOnly as any, createEvent);
router.put('/:id', authMiddleware as any, adminOnly as any, updateEvent);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteEvent);
router.patch('/:id/status', authMiddleware as any, adminOnly as any, toggleEventStatus);
router.post('/:id/join', authMiddleware as any, joinEvent);

export default router;


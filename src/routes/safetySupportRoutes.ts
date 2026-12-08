import { Router } from 'express';
import {
  getReports,
  getReportById,
  createReport,
  takeReportAction,
  deleteReport,
  getModerationStats,
  getTickets,
  getTicketById,
  createTicket,
  replyTicket,
  updateTicketStatus,
  deleteTicket,
  getFaqs,
  getFaqById,
  createFaq,
  updateFaq,
  deleteFaq,
} from '../controllers/safetySupportController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Moderation & Reports (User report creation requires auth; moderation management requires admin)
router.get('/reports', authMiddleware as any, adminOnly as any, getReports);
router.get('/reports/stats', authMiddleware as any, adminOnly as any, getModerationStats);
router.get('/reports/:id', authMiddleware as any, adminOnly as any, getReportById);
router.post('/reports', authMiddleware as any, createReport);
router.put('/reports/:id/action', authMiddleware as any, adminOnly as any, takeReportAction);
router.delete('/reports/:id', authMiddleware as any, adminOnly as any, deleteReport);

// Support Tickets
router.get('/tickets', authMiddleware as any, getTickets);
router.get('/tickets/:id', authMiddleware as any, getTicketById);
router.post('/tickets', authMiddleware as any, createTicket);
router.post('/tickets/:id/reply', authMiddleware as any, replyTicket);
router.put('/tickets/:id', authMiddleware as any, adminOnly as any, updateTicketStatus);
router.delete('/tickets/:id', authMiddleware as any, adminOnly as any, deleteTicket);

// FAQ (Public GET; Admin CRUD)
router.get('/faqs', getFaqs);
router.get('/faqs/:id', getFaqById);
router.post('/faqs', authMiddleware as any, adminOnly as any, createFaq);
router.put('/faqs/:id', authMiddleware as any, adminOnly as any, updateFaq);
router.delete('/faqs/:id', authMiddleware as any, adminOnly as any, deleteFaq);

export default router;


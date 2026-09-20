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

const router = Router();

// Moderation & Reports
router.get('/reports', getReports);
router.get('/reports/stats', getModerationStats);
router.get('/reports/:id', getReportById);
router.post('/reports', createReport);
router.put('/reports/:id/action', takeReportAction);
router.delete('/reports/:id', deleteReport);

// Support Tickets
router.get('/tickets', getTickets);
router.get('/tickets/:id', getTicketById);
router.post('/tickets', createTicket);
router.post('/tickets/:id/reply', replyTicket);
router.put('/tickets/:id', updateTicketStatus);
router.delete('/tickets/:id', deleteTicket);

// FAQ
router.get('/faqs', getFaqs);
router.get('/faqs/:id', getFaqById);
router.post('/faqs', createFaq);
router.put('/faqs/:id', updateFaq);
router.delete('/faqs/:id', deleteFaq);

export default router;


import { Router, type RequestHandler } from 'express';
import type { AuthenticatedRequest } from '../types';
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

import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Moderation & Reports (User report creation requires auth; moderation management requires admin)
router.get('/reports', authMiddleware as any, adminOnly as any, getReports);
router.get('/reports/stats', authMiddleware as any, adminOnly as any, getModerationStats);
router.get('/reports/:id', authMiddleware as any, adminOnly as any, getReportById);
router.post('/reports', authMiddleware as any, createReport);
router.put('/reports/:id/action', authMiddleware as any, adminOnly as any, (req, res) => takeReportAction(req, res));
router.delete('/reports/:id', authMiddleware as any, adminOnly as any, (req, res) => deleteReport(req, res));

const employeeReportModules = {
  user: { key: 'userReports', actions: ['warn_user', 'suspend_user', 'ban_user', 'dismiss'] },
  room: { key: 'roomReports', actions: ['close_room', 'warn_host', 'dismiss'] },
  message: { key: 'messageReports', actions: ['mute_user', 'delete_message', 'none', 'dismiss'] },
  game: { key: 'moderation', actions: ['none', 'dismiss'] },
};

router.get('/employee/reports', authMiddleware, adminOrEmployeePermission('moderation', 'view'), getReports);
router.get('/employee/reports/stats', authMiddleware, adminOrEmployeePermission('moderation', 'view'), getModerationStats);
for (const [reportType, { key, actions }] of Object.entries(employeeReportModules)) {
  const path = `/employee/reports/${reportType}`;
  router.get(path, authMiddleware, adminOrEmployeePermission(key, 'view'), (req, res) => {
    req.query.reportType = reportType;
    return getReports(req, res);
  });
  router.put(`${path}/:id/action`, authMiddleware, adminOrEmployeePermission(key, 'resolve'), (req, res) => {
    if (!actions.includes(req.body?.action)) {
      res.status(400).json({ success: false, message: 'Action is unavailable for this report type' });
      return;
    }
    return takeReportAction(req, res, reportType);
  });
  if (reportType !== 'game') {
    router.delete(`${path}/:id`, authMiddleware, adminOrEmployeePermission(key, 'delete'),
      (req, res) => deleteReport(req, res, reportType));
  }
}

// The employee inbox has separate view, reply, and status permissions.
const customerTicketRoute: RequestHandler = (req, res, next) => {
  if ((req as AuthenticatedRequest).user?.type === 'employee') {
    res.status(403).json({ success: false, message: 'Use the employee ticket workspace' });
    return;
  }
  next();
};
router.get('/tickets', authMiddleware, customerTicketRoute, getTickets);
router.get('/tickets/:id', authMiddleware, customerTicketRoute, getTicketById);
router.post('/tickets', authMiddleware, customerTicketRoute, createTicket);
router.post('/tickets/:id/reply', authMiddleware, customerTicketRoute, replyTicket);
router.put('/tickets/:id', authMiddleware, adminOnly, updateTicketStatus);
router.delete('/tickets/:id', authMiddleware, adminOnly, deleteTicket);

router.get('/employee/tickets', authMiddleware, adminOrEmployeePermission('supportTickets', 'view'), getTickets);
router.get('/employee/tickets/:id', authMiddleware, adminOrEmployeePermission('supportTickets', 'view'), getTicketById);
router.post('/employee/tickets/:id/reply', authMiddleware, adminOrEmployeePermission('supportTickets', 'reply'), (req, _res, next) => {
  req.body = { message: req.body?.message, sender: 'agent', senderName: 'WinLive Support' };
  next();
}, replyTicket);
router.put('/employee/tickets/:id', authMiddleware, adminOrEmployeePermission('supportTickets', 'close'), (req, res) => {
  if (!['open', 'in_progress', 'resolved', 'closed'].includes(req.body?.status)) {
    res.status(400).json({ success: false, message: 'Valid ticket status is required' });
    return;
  }
  req.body = { status: req.body.status };
  return updateTicketStatus(req, res);
});

// FAQ (Public GET; Admin CRUD)
router.get('/faqs', getFaqs);
router.get('/faqs/employee', authMiddleware, adminOrEmployeePermission('faq', 'view'), getFaqs);
router.get('/faqs/:id', getFaqById);
router.post('/faqs', authMiddleware, adminOrEmployeePermission('faq', 'create'), createFaq);
router.put('/faqs/:id', authMiddleware, adminOrEmployeePermission('faq', 'edit'), updateFaq);
router.delete('/faqs/:id', authMiddleware, adminOrEmployeePermission('faq', 'delete'), deleteFaq);

export default router;


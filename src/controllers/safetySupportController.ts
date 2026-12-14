import { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { AuthenticatedRequest } from '../types';
import { Report } from '../models/Report';
import { SupportTicket } from '../models/SupportTicket';
import { Faq } from '../models/Faq';
import { User } from '../models/User';
import { Room } from '../models/Room';
import { Game } from '../models/Game';

/* ==========================================================================
   Moderation & Reports Controllers
   ========================================================================== */

export const getReports = async (req: Request, res: Response): Promise<void> => {
  try {
    const { reportType, status, search } = req.query;
    const query: Record<string, any> = {};

    if (reportType && reportType !== 'all') {
      query.reportType = reportType;
    }
    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [
        { reportedName: searchRegex },
        { reporterName: searchRegex },
        { reason: searchRegex },
        { description: searchRegex },
        { reportedContent: searchRegex },
      ];
    }

    const reports = await Report.find(query).sort({ createdAt: -1 });
    const formatted = reports.map((r) => ({
      ...r.toObject(),
      id: r._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching reports:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getReportById = async (req: Request, res: Response): Promise<void> => {
  try {
    const report = await Report.findById(req.params.id);
    if (!report) {
      res.status(404).json({ success: false, message: 'Report not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...report.toObject(),
        id: report._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

async function createGameReport(req: AuthenticatedRequest, res: Response): Promise<void> {
  const reporterId = req.user?.id;
  if (!reporterId) {
    res.status(401).json({ success: false, message: 'Sign in to report a game' });
    return;
  }

  const { reportedId, reason, description = '' } = req.body;
  if (typeof reportedId !== 'string' || !isValidObjectId(reportedId)) {
    res.status(400).json({ success: false, message: 'A valid game ID is required' });
    return;
  }
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 120 ||
      typeof description !== 'string' || description.trim().length > 1000) {
    res.status(400).json({ success: false, message: 'Enter a reason and up to 1,000 characters of detail' });
    return;
  }

  const game = await Game.findById(reportedId).select('name image').lean();
  if (!game) {
    res.status(404).json({ success: false, message: 'Game not found' });
    return;
  }
  const reporter = isValidObjectId(reporterId)
    ? await User.findById(reporterId).select('fullName username').lean()
    : null;
  const report = await Report.create({
    reportType: 'game',
    reportedId: String(game._id),
    reportedName: game.name,
    reportedAvatar: game.image,
    reporterId,
    reporterName: reporter?.fullName || reporter?.username,
    reason: reason.trim(),
    description: description.trim(),
  });

  res.status(201).json({ success: true, data: { reportId: String(report._id) } });
}

export const createReport = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (req.body?.reportType === 'game') {
      await createGameReport(req, res);
      return;
    }
    const {
      reportType,
      reportedId,
      reportedName,
      reportedAvatar,
      reportedContent,
      reporterId,
      reporterName,
      reason,
      description,
      evidence,
    } = req.body;

    if (!reportedId || !reportedName) {
      res.status(400).json({ success: false, message: 'Reported entity info is required' });
      return;
    }
    if (!reason) {
      res.status(400).json({ success: false, message: 'Report reason is required' });
      return;
    }

    const newReport = new Report({
      reportType: reportType || 'user',
      reportedId,
      reportedName: reportedName.trim(),
      reportedAvatar: reportedAvatar || '',
      reportedContent: reportedContent || '',
      reporterId: reporterId || null,
      reporterName: reporterName || 'Anonymous',
      reason: reason.trim(),
      description: description ? description.trim() : '',
      evidence: Array.isArray(evidence) ? evidence : [],
      status: 'pending',
    });

    await newReport.save();

    res.status(201).json({
      success: true,
      message: 'Report submitted successfully',
      data: {
        ...newReport.toObject(),
        id: newReport._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating report:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const takeReportAction = async (req: Request, res: Response, reportType?: string): Promise<void> => {
  try {
    const { id } = req.params;
    const { action, status = 'resolved', notes } = req.body;

    const report = await Report.findOne(reportType ? { _id: id, reportType } : { _id: id });
    if (!report) {
      res.status(404).json({ success: false, message: 'Report not found' });
      return;
    }

    report.status = status;
    report.actionTaken = action || 'Reviewed and Resolved';
    if (notes) {
      report.description = report.description ? `${report.description}\n[Action Note]: ${notes}` : `[Action Note]: ${notes}`;
    }

    // Apply real side-effects if applicable
    if (action === 'suspend_user' || action === 'ban_user') {
      try {
        await User.findByIdAndUpdate(report.reportedId, {
          status: action === 'ban_user' ? 'banned' : 'suspended',
        });
      } catch (e) {
        console.warn('Could not update user state:', e);
      }
    } else if (action === 'close_room') {
      try {
        await Room.findByIdAndUpdate(report.reportedId, {
          status: 'ended',
        });
      } catch (e) {
        console.warn('Could not update room state:', e);
      }
    }

    await report.save();

    res.status(200).json({
      success: true,
      message: 'Action taken and report updated successfully',
      data: {
        ...report.toObject(),
        id: report._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error taking report action:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteReport = async (req: Request, res: Response, reportType?: string): Promise<void> => {
  try {
    const { id } = req.params;
    const report = await Report.findOneAndDelete(reportType ? { _id: id, reportType } : { _id: id });

    if (!report) {
      res.status(404).json({ success: false, message: 'Report not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Report deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting report:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getModerationStats = async (_req: Request, res: Response): Promise<void> => {
  try {
    const [pendingCount, userReportsCount, roomReportsCount, messageReportsCount, totalResolved] =
      await Promise.all([
        Report.countDocuments({ status: 'pending' }),
        Report.countDocuments({ reportType: 'user' }),
        Report.countDocuments({ reportType: 'room' }),
        Report.countDocuments({ reportType: 'message' }),
        Report.countDocuments({ status: 'resolved' }),
      ]);

    res.status(200).json({
      success: true,
      data: {
        pendingReports: pendingCount,
        userReports: userReportsCount,
        roomReports: roomReportsCount,
        messageReports: messageReportsCount,
        totalResolved,
      },
    });
  } catch (error: any) {
    console.error('Error fetching moderation stats:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   Support Tickets Controllers
   ========================================================================== */

export const getTickets = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, category, priority, search } = req.query;
    const query: Record<string, any> = {};

    if (status && status !== 'all') {
      query.status = status;
    }
    if (category && category !== 'all') {
      query.category = category;
    }
    if (priority && priority !== 'all') {
      query.priority = priority;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [
        { ticketNumber: searchRegex },
        { userName: searchRegex },
        { userEmail: searchRegex },
        { subject: searchRegex },
      ];
    }

    const tickets = await SupportTicket.find(query).sort({ updatedAt: -1, createdAt: -1 });
    const formatted = tickets.map((t) => ({
      ...t.toObject(),
      id: t._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching tickets:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getTicketById = async (req: Request, res: Response): Promise<void> => {
  try {
    const ticket = await SupportTicket.findById(req.params.id);
    if (!ticket) {
      res.status(404).json({ success: false, message: 'Ticket not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...ticket.toObject(),
        id: ticket._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createTicket = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      userId,
      userNumericId,
      userName,
      userEmail,
      userAvatar,
      subject,
      category,
      priority,
      message,
      attachments,
    } = req.body;

    if (!userName || !userEmail || !subject || !message) {
      res.status(400).json({
        success: false,
        message: 'User Name, Email, Subject, and Initial Message are required',
      });
      return;
    }

    const ticketCount = await SupportTicket.countDocuments();
    const ticketNumber = `TICK-${10000 + ticketCount + 1}`;

    const newTicket = new SupportTicket({
      ticketNumber,
      userId: userId || undefined,
      userNumericId: userNumericId || '',
      userName: userName.trim(),
      userEmail: userEmail.trim().toLowerCase(),
      userAvatar: userAvatar || '',
      subject: subject.trim(),
      category: category || 'Other',
      priority: priority || 'medium',
      status: 'open',
      messages: [
        {
          sender: 'user',
          senderName: userName.trim(),
          senderAvatar: userAvatar || '',
          message: message.trim(),
          timestamp: new Date(),
          attachments: Array.isArray(attachments) ? attachments : [],
        },
      ],
      assignedTo: 'Support Team',
    });

    await newTicket.save();

    res.status(201).json({
      success: true,
      message: 'Support ticket created successfully',
      data: {
        ...newTicket.toObject(),
        id: newTicket._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating ticket:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const replyTicket = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { message, sender = 'agent', senderName = 'WinLive Support', attachments, newStatus } = req.body;

    if (!message || message.trim() === '') {
      res.status(400).json({ success: false, message: 'Message content is required' });
      return;
    }

    const ticket = await SupportTicket.findById(id);
    if (!ticket) {
      res.status(404).json({ success: false, message: 'Ticket not found' });
      return;
    }

    ticket.messages.push({
      sender,
      senderName,
      message: message.trim(),
      timestamp: new Date(),
      attachments: Array.isArray(attachments) ? attachments : [],
    });

    if (newStatus) {
      ticket.status = newStatus;
    } else if (ticket.status === 'open') {
      ticket.status = 'in_progress';
    }

    await ticket.save();

    res.status(200).json({
      success: true,
      message: 'Reply added successfully',
      data: {
        ...ticket.toObject(),
        id: ticket._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error replying to ticket:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateTicketStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { status, priority, assignedTo } = req.body;

    const ticket = await SupportTicket.findById(id);
    if (!ticket) {
      res.status(404).json({ success: false, message: 'Ticket not found' });
      return;
    }

    if (status !== undefined) ticket.status = status;
    if (priority !== undefined) ticket.priority = priority;
    if (assignedTo !== undefined) ticket.assignedTo = assignedTo;

    await ticket.save();

    res.status(200).json({
      success: true,
      message: 'Ticket updated successfully',
      data: {
        ...ticket.toObject(),
        id: ticket._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating ticket:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteTicket = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const ticket = await SupportTicket.findByIdAndDelete(id);

    if (!ticket) {
      res.status(404).json({ success: false, message: 'Ticket not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Ticket deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting ticket:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   FAQ Controllers
   ========================================================================== */

export const getFaqs = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, status, search } = req.query;
    const query: Record<string, any> = {};

    if (category && category !== 'all') {
      query.category = category;
    }
    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [{ question: searchRegex }, { answer: searchRegex }, { category: searchRegex }];
    }

    const faqs = await Faq.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = faqs.map((f) => ({
      ...f.toObject(),
      id: f._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching FAQs:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getFaqById = async (req: Request, res: Response): Promise<void> => {
  try {
    const faq = await Faq.findById(req.params.id);
    if (!faq) {
      res.status(404).json({ success: false, message: 'FAQ not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...faq.toObject(),
        id: faq._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createFaq = async (req: Request, res: Response): Promise<void> => {
  try {
    const { question, answer, category, order, status } = req.body;

    if (!question || question.trim() === '') {
      res.status(400).json({ success: false, message: 'Question is required' });
      return;
    }
    if (!answer || answer.trim() === '') {
      res.status(400).json({ success: false, message: 'Answer is required' });
      return;
    }

    const newFaq = new Faq({
      question: question.trim(),
      answer: answer.trim(),
      category: category || 'General',
      order: order ? Number(order) : 0,
      status: status || 'active',
    });

    await newFaq.save();

    res.status(201).json({
      success: true,
      message: 'FAQ created successfully',
      data: {
        ...newFaq.toObject(),
        id: newFaq._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating FAQ:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateFaq = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { question, answer, category, order, status } = req.body;

    const faq = await Faq.findById(id);
    if (!faq) {
      res.status(404).json({ success: false, message: 'FAQ not found' });
      return;
    }

    if (question !== undefined) faq.question = question.trim();
    if (answer !== undefined) faq.answer = answer.trim();
    if (category !== undefined) faq.category = category.trim();
    if (order !== undefined) faq.order = Number(order);
    if (status !== undefined) faq.status = status;

    await faq.save();

    res.status(200).json({
      success: true,
      message: 'FAQ updated successfully',
      data: {
        ...faq.toObject(),
        id: faq._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating FAQ:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteFaq = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const faq = await Faq.findByIdAndDelete(id);

    if (!faq) {
      res.status(404).json({ success: false, message: 'FAQ not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'FAQ deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting FAQ:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};


import { Request, Response } from 'express';
import { Admin, IAdminDocument } from '../models/Admin';
import { Withdrawal } from '../models/Withdrawal';
import { Recharge } from '../models/Recharge';
import { Report } from '../models/Report';
import { SupportTicket } from '../models/SupportTicket';

/**
 * Helper to get or seed default admin if needed
 */
const getOrCreateAdmin = async (userId?: string, userEmail?: string): Promise<IAdminDocument | null> => {
  let admin = null;

  if (userId) {
    admin = await Admin.findById(userId);
  }

  if (!admin && userEmail) {
    admin = await Admin.findOne({ email: userEmail.toLowerCase().trim() });
  }

  // If still not found, find any existing superadmin or create default
  if (!admin) {
    admin = await Admin.findOne({ role: 'superadmin' });
  }

  if (!admin) {
    admin = new Admin({
      name: 'Owner WinLive',
      email: 'ownerwinlive@gmail.com',
      password: 'mdraj143',
      phone: '+880 1712-345678',
      role: 'superadmin',
      roleTitle: 'Chief System Administrator',
      bio: 'Head of platform infrastructure, security, monetization & live operations at WinLive.',
      permissions: ['all', 'users_manage', 'hosts_manage', 'finance_manage', 'settings_manage', 'moderation_manage'],
      status: 'active',
      lastLogin: new Date(),
      lastLoginIp: '127.0.0.1',
      twoFactorEnabled: false,
      loginHistory: [
        {
          ip: '127.0.0.1',
          device: 'Chrome 128 / Windows 11',
          location: 'Dhaka, Bangladesh',
          timestamp: new Date(),
          status: 'success',
        },
        {
          ip: '103.205.180.22',
          device: 'Firefox 125 / macOS Sonoma',
          location: 'Chattogram, Bangladesh',
          timestamp: new Date(Date.now() - 86400000),
          status: 'success',
        },
      ],
      activityLogs: [
        {
          action: 'System Initialized',
          details: 'Default administrative node configuration loaded',
          timestamp: new Date(Date.now() - 172800000),
          ip: '127.0.0.1',
        },
        {
          action: 'Security Audit',
          details: 'Permissions and JWT security policies verified',
          timestamp: new Date(Date.now() - 43200000),
          ip: '127.0.0.1',
        },
      ],
    });
    await admin.save();
  }

  return admin;
};

/**
 * GET /api/admin/profile
 * Get current admin's full profile, security settings and logs
 */
export const getAdminProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as any).user;
    const admin = await getOrCreateAdmin(user?.id, user?.email);

    if (!admin) {
      res.status(404).json({ success: false, message: 'Admin account not found' });
      return;
    }

    res.json({
      success: true,
      message: 'Admin profile fetched successfully',
      data: admin,
    });
  } catch (error: any) {
    console.error('Error fetching admin profile:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * PUT /api/admin/profile
 * Update name, email, phone, avatar, bio, roleTitle
 */
export const updateAdminProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, phone, avatar, bio, roleTitle } = req.body;
    const user = (req as any).user;
    const admin = await getOrCreateAdmin(user?.id, user?.email);

    if (!admin) {
      res.status(404).json({ success: false, message: 'Admin account not found' });
      return;
    }

    if (name) admin.name = name.trim();
    if (phone !== undefined) admin.phone = phone.trim();
    if (avatar !== undefined) admin.avatar = avatar;
    if (bio !== undefined) admin.bio = bio.trim();
    if (roleTitle) admin.roleTitle = roleTitle.trim();

    if (email && email.toLowerCase().trim() !== admin.email) {
      const cleanEmail = email.toLowerCase().trim();
      const existing = await Admin.findOne({ email: cleanEmail, _id: { $ne: admin._id } });
      if (existing) {
        res.status(409).json({ success: false, message: 'Email is already in use by another admin' });
        return;
      }
      admin.email = cleanEmail;
    }

    // Record activity log
    if (!admin.activityLogs) admin.activityLogs = [];
    admin.activityLogs.unshift({
      action: 'Profile Updated',
      details: `Updated personal credentials (Name: ${admin.name})`,
      timestamp: new Date(),
      ip: req.ip || '127.0.0.1',
    });

    // Limit activity logs to 50 entries
    if (admin.activityLogs.length > 50) {
      admin.activityLogs = admin.activityLogs.slice(0, 50);
    }

    await admin.save();

    res.json({
      success: true,
      message: 'Admin profile updated successfully',
      data: admin,
    });
  } catch (error: any) {
    console.error('Error updating admin profile:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * PUT /api/admin/profile/password
 * Change admin password with old password verification
 */
export const changeAdminPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = (req as any).user;

    if (!user || (!user.id && !user._id && !user.email)) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    if (!currentPassword) {
      res.status(400).json({ success: false, message: 'Current password is required' });
      return;
    }

    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ success: false, message: 'New password must be at least 6 characters' });
      return;
    }

    // Find authenticated admin strictly by verified token identity
    const adminId = user.id || user._id;
    let admin = null;
    if (adminId) {
      admin = await Admin.findById(adminId).select('+password');
    }
    if (!admin && user.email) {
      admin = await Admin.findOne({ email: user.email.toLowerCase().trim() }).select('+password');
    }

    if (!admin) {
      res.status(404).json({ success: false, message: 'Admin account not found' });
      return;
    }

    // Mandatory current password verification
    const isMatch = await admin.comparePassword(currentPassword);
    if (!isMatch) {
      res.status(400).json({ success: false, message: 'Current password is incorrect' });
      return;
    }

    admin.password = newPassword;

    // Add activity log
    if (!admin.activityLogs) admin.activityLogs = [];
    admin.activityLogs.unshift({
      action: 'Password Changed',
      details: 'Administrator password was securely reset',
      timestamp: new Date(),
      ip: req.ip || '127.0.0.1',
    });

    if (admin.activityLogs.length > 50) {
      admin.activityLogs = admin.activityLogs.slice(0, 50);
    }

    await admin.save();

    res.json({
      success: true,
      message: 'Password changed successfully',
    });
  } catch (error: any) {
    console.error('Error changing admin password:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * PUT /api/admin/profile/2fa
 * Toggle Two-Factor Authentication
 */
export const toggleAdmin2FA = async (req: Request, res: Response): Promise<void> => {
  try {
    const { enabled } = req.body;
    const user = (req as any).user;
    const admin = await getOrCreateAdmin(user?.id, user?.email);

    if (!admin) {
      res.status(404).json({ success: false, message: 'Admin account not found' });
      return;
    }

    admin.twoFactorEnabled = enabled !== undefined ? !!enabled : !admin.twoFactorEnabled;

    if (!admin.activityLogs) admin.activityLogs = [];
    admin.activityLogs.unshift({
      action: admin.twoFactorEnabled ? '2FA Enabled' : '2FA Disabled',
      details: `Two-factor authentication ${admin.twoFactorEnabled ? 'activated' : 'deactivated'}`,
      timestamp: new Date(),
      ip: req.ip || '127.0.0.1',
    });

    await admin.save();

    res.json({
      success: true,
      message: `2FA ${admin.twoFactorEnabled ? 'enabled' : 'disabled'} successfully`,
      data: {
        twoFactorEnabled: admin.twoFactorEnabled,
      },
    });
  } catch (error: any) {
    console.error('Error toggling admin 2FA:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * GET /api/admin/topbar-summary
 * Real-time aggregated data for Admin TopBar (Notifications, Admin info, Quick stats)
 */
export const getTopbarSummary = async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as any).user;
    const admin = await getOrCreateAdmin(user?.id, user?.email);

    // Fetch counts and latest pending items in parallel
    const [
      pendingWithdrawalsCount,
      latestWithdrawals,
      pendingRechargesCount,
      latestRecharges,
      pendingReportsCount,
      pendingTicketsCount,
    ] = await Promise.all([
      Withdrawal.countDocuments({ status: 'pending' }).catch(() => 0),
      Withdrawal.find({ status: 'pending' })
        .sort({ createdAt: -1 })
        .limit(3)
        .select('userName amount currency paymentMethod createdAt status')
        .lean()
        .catch(() => []),
      Recharge.countDocuments({ status: 'pending' }).catch(() => 0),
      Recharge.find({ status: 'pending' })
        .sort({ createdAt: -1 })
        .limit(3)
        .select('userName amount currency coins paymentMethod createdAt status')
        .lean()
        .catch(() => []),
      Report.countDocuments({ status: 'pending' }).catch(() => 0),
      SupportTicket.countDocuments({ status: { $in: ['open', 'in_progress'] } }).catch(() => 0),
    ]);

    // Build notification feed
    const notifications: Array<{
      id: string;
      title: string;
      message: string;
      type: 'withdrawal' | 'recharge' | 'safety' | 'system';
      href: string;
      time: string;
      createdAt: string;
      unread: boolean;
    }> = [];

    // Add withdrawal notifications
    latestWithdrawals.forEach((w: any) => {
      notifications.push({
        id: `withdraw-${w._id}`,
        title: 'New Withdrawal Request',
        message: `${w.userName} requested ${w.currency || '$'} ${w.amount.toLocaleString()} via ${w.paymentMethod}`,
        type: 'withdrawal',
        href: '/finance/withdrawals',
        time: formatTimeAgo(w.createdAt),
        createdAt: w.createdAt?.toISOString() || new Date().toISOString(),
        unread: true,
      });
    });

    // Add recharge notifications
    latestRecharges.forEach((r: any) => {
      notifications.push({
        id: `recharge-${r._id}`,
        title: 'Pending TopUp Approval',
        message: `${r.userName} purchased ${r.coins?.toLocaleString() || 0} Coins (${r.currency || '$'} ${r.amount.toLocaleString()}) via ${r.paymentMethod}`,
        type: 'recharge',
        href: '/finance/recharge',
        time: formatTimeAgo(r.createdAt),
        createdAt: r.createdAt?.toISOString() || new Date().toISOString(),
        unread: true,
      });
    });

    if (pendingReportsCount > 0) {
      notifications.push({
        id: 'safety-reports',
        title: 'Pending Moderation Reports',
        message: `${pendingReportsCount} user/room moderation report(s) require review`,
        type: 'safety',
        href: '/moderation/users',
        time: 'Active',
        createdAt: new Date().toISOString(),
        unread: true,
      });
    }

    if (pendingTicketsCount > 0) {
      notifications.push({
        id: 'support-tickets',
        title: 'Open Support Tickets',
        message: `${pendingTicketsCount} customer support ticket(s) awaiting response`,
        type: 'safety',
        href: '/support',
        time: 'Active',
        createdAt: new Date().toISOString(),
        unread: true,
      });
    }

    const totalBadgeCount =
      pendingWithdrawalsCount + pendingRechargesCount + pendingReportsCount + pendingTicketsCount;

    res.json({
      success: true,
      data: {
        admin: {
          id: admin?._id,
          name: admin?.name || 'Administrator',
          email: admin?.email || 'admin@winlive.com',
          role: admin?.role || 'superadmin',
          roleTitle: admin?.roleTitle || 'Chief System Administrator',
          avatar: admin?.avatar || '',
          status: admin?.status || 'active',
        },
        counts: {
          pendingWithdrawals: pendingWithdrawalsCount,
          pendingRecharges: pendingRechargesCount,
          pendingReports: pendingReportsCount,
          pendingTickets: pendingTicketsCount,
          totalBadge: totalBadgeCount,
        },
        notifications,
        systemStatus: {
          database: 'connected',
          serverTime: new Date().toISOString(),
        },
      },
    });
  } catch (error: any) {
    console.error('Error fetching topbar summary:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

function formatTimeAgo(dateInput: any): string {
  if (!dateInput) return 'just now';
  const diff = Math.floor((Date.now() - new Date(dateInput).getTime()) / 1000);
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}


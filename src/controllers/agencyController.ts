import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Agency } from '../models/Agency';
import { User } from '../models/User';
import BD from '../models/BD';
import { CoinSeller } from '../models/CoinSeller';
import { CoinSellerApplication } from '../models/CoinSellerApplication';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';

// Helper to generate unique Agency Code
const generateAgencyCode = async (proposedCode?: string): Promise<string> => {
  if (proposedCode && proposedCode.trim().length >= 3) {
    const clean = proposedCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const exists = await Agency.findOne({ agencyCode: clean });
    if (!exists) return clean;
  }
  // Generate AG + 5 random uppercase alphanumerics
  for (let i = 0; i < 10; i++) {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000).toString();
    const candidate = `AG${randomSuffix}`;
    const exists = await Agency.findOne({ agencyCode: candidate });
    if (!exists) return candidate;
  }
  return `AG${Date.now().toString().slice(-6)}`;
};

/**
 * USER: Apply for Agency License
 * POST /api/agencies/apply
 */
export const applyForAgency = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const agencyName = req.body.agencyName;
  const proposedCode = req.body.proposedCode || req.body.agencyCode;
  const ownerName = req.body.ownerName;
  const phone = req.body.phone || req.body.ownerPhone;
  const whatsapp = req.body.whatsapp;
  const telegram = req.body.telegram;
  const country = req.body.country;
  const expectedHosts = req.body.expectedHosts;
  const experience = req.body.experience;
  const description = req.body.description || req.body.notes;

  if (!agencyName || typeof agencyName !== 'string' || agencyName.trim().length < 2) {
    return responses.badRequest(res, 'Please provide a valid Agency Name (minimum 2 characters)');
  }
  if (!phone || typeof phone !== 'string' || phone.trim().length < 6) {
    return responses.badRequest(res, 'Please provide a valid contact Phone Number');
  }

  // Check if user already submitted an application
  const existingApp = await Agency.findOne({ ownerId: userId });
  if (existingApp) {
    if (existingApp.status === 'pending') {
      return responses.badRequest(
        res,
        'You already have an agency application under review. Please wait for admin approval.'
      );
    }
    if (existingApp.status === 'approved') {
      return responses.badRequest(
        res,
        'You are already an official Agency Partner with code: ' + existingApp.agencyCode
      );
    }
  }

  // Generate or sanitize agency code
  const agencyCode = await generateAgencyCode(proposedCode);

  const newAgency = new Agency({
    agencyCode,
    agencyName: agencyName.trim(),
    ownerId: user._id,
    ownerName: (ownerName || user.fullName || user.username || 'Agency Owner').trim(),
    ownerUserId: user.userId ? String(user.userId) : user._id.toString(),
    ownerPhone: phone.trim(),
    ownerEmail: user.email || undefined,
    whatsapp: whatsapp ? whatsapp.trim() : undefined,
    telegram: telegram ? telegram.trim() : undefined,
    country: (country || user.country || 'Bangladesh').toString().trim(),
    expectedHosts: String(expectedHosts ?? '10-30').trim(),
    experience: experience ? String(experience).trim() : undefined,
    description: description ? String(description).trim() : undefined,
    status: 'pending',
    commissionRate: 20,
    totalHosts: 0,
    totalEarnings: 0,
  });

  await newAgency.save();

  return responses.created(res, 'Agency application submitted successfully! Our team will review it shortly. ✨', {
    agency: newAgency,
  });
});

/**
 * USER: Get My Agency Application / Status
 * GET /api/agencies/my-application
 */
export const getMyAgencyApplication = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id || req.user?._id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const user = await User.findById(userId);
  const agency = await Agency.findOne({
    $or: [
      { ownerId: userId },
      ...(user?.userId ? [{ ownerUserId: String(user.userId) }] : []),
    ],
  }).sort({ createdAt: -1 });

  if (!agency) {
    return responses.ok(res, 'No agency application found', {
      hasApplication: false,
      agency: null,
    });
  }

  // If approved, count joined streamers
  let joinedHostsCount = agency.totalHosts;
  if (agency.status === 'approved') {
    const liveHosts = await User.countDocuments({
      agencyCode: agency.agencyCode,
      agencyJoinStatus: 'approved',
    });
    if (liveHosts !== agency.totalHosts) {
      agency.totalHosts = liveHosts;
      await agency.save();
      joinedHostsCount = liveHosts;
    }
  }

  return responses.ok(res, 'Agency application retrieved successfully', {
    hasApplication: true,
    agency: {
      ...agency.toObject(),
      totalHosts: joinedHostsCount,
    },
  });
});

/**
 * USER: Get My Agency Details (If Approved)
 * GET /api/agencies/my-agency
 */
export const getMyAgencyDetails = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const agency = await Agency.findOne({ ownerId: userId, status: 'approved' });
  if (!agency) {
    return responses.notFound(res, 'Approved agency not found for this account');
  }

  // Fetch hosts list under this agency
  const hosts = await User.find({
    agencyCode: agency.agencyCode,
    agencyJoinStatus: 'approved',
  })
    .select('username fullName userId avatar isHost isLive hostStatus coins beans country createdAt lastActive')
    .sort({ createdAt: -1 })
    .limit(50);

  return responses.ok(res, 'Agency details retrieved successfully', {
    agency,
    hosts,
    totalHosts: hosts.length,
  });
});

/**
 * PUBLIC: Get Approved Agencies List (For Streamers to browse/join)
 * GET /api/agencies/list
 */
export const getPublicAgencies = asyncHandler(async (req: Request, res: Response) => {
  const { search, country } = req.query;

  const query: any = { status: 'approved' };
  if (search && typeof search === 'string' && search.trim() !== '') {
    const s = search.trim();
    query.$or = [
      { agencyName: { $regex: s, $options: 'i' } },
      { agencyCode: { $regex: s, $options: 'i' } },
    ];
  }
  if (country && typeof country === 'string' && country !== 'all') {
    query.country = country;
  }

  const agencies = await Agency.find(query)
    .select('agencyCode agencyName logo banner country description commissionRate totalHosts')
    .sort({ totalHosts: -1, createdAt: -1 })
    .limit(30);

  return responses.ok(res, 'Agencies retrieved successfully', {
    agencies,
    total: agencies.length,
  });
});

// ==========================================
// ADMIN DASHBOARD CONTROLLERS
// ==========================================

/**
 * ADMIN: Get all agencies with pagination, search, status & stats
 * GET /api/agencies/admin/list
 */
export const getAdminAgencies = asyncHandler(async (req: Request, res: Response) => {
  const {
    search,
    status,
    country,
    page = '1',
    limit = '10',
    sortBy = 'createdAt',
    sortOrder = 'desc',
  } = req.query;

  const pageNum = Math.max(1, parseInt(page as string, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit as string, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  const filter: any = {};

  if (status && status !== 'all') {
    filter.status = status;
  }

  if (country && country !== 'all') {
    filter.country = country;
  }

  if (search && typeof search === 'string' && search.trim().length > 0) {
    const s = search.trim();
    filter.$or = [
      { agencyName: { $regex: s, $options: 'i' } },
      { agencyCode: { $regex: s, $options: 'i' } },
      { ownerName: { $regex: s, $options: 'i' } },
      { ownerPhone: { $regex: s, $options: 'i' } },
      { ownerEmail: { $regex: s, $options: 'i' } },
      { ownerUserId: { $regex: s, $options: 'i' } },
    ];
  }

  const sortOptions: any = {};
  sortOptions[sortBy as string] = sortOrder === 'asc' ? 1 : -1;

  const [agencies, total, stats] = await Promise.all([
    Agency.find(filter).sort(sortOptions).skip(skip).limit(limitNum).lean(),
    Agency.countDocuments(filter),
    Agency.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalHosts: { $sum: '$totalHosts' },
          totalEarnings: { $sum: '$totalEarnings' },
        },
      },
    ]),
  ]);

  // Format stats
  const statCounts: Record<string, number> = {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
    totalHosts: 0,
    totalEarnings: 0,
  };

  stats.forEach((item) => {
    statCounts.total += item.count;
    if (item._id && statCounts[item._id] !== undefined) {
      statCounts[item._id] = item.count;
    }
    statCounts.totalHosts += item.totalHosts || 0;
    statCounts.totalEarnings += item.totalEarnings || 0;
  });

  return responses.ok(res, 'Agencies retrieved successfully', {
    agencies,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
    },
    stats: statCounts,
  });
});

/**
 * Helper to find Agency by MongoDB _id or agencyCode
 */
const findAgencyByIdOrCode = async (id: string) => {
  if (!id || id === 'undefined' || id === 'null' || typeof id !== 'string') return null;
  const cleanId = id.trim();
  if (mongoose.Types.ObjectId.isValid(cleanId)) {
    const byId = await Agency.findById(cleanId);
    if (byId) return byId;
  }
  return await Agency.findOne({ agencyCode: cleanId.toUpperCase() });
};

/**
 * ADMIN: Get agency details by ID
 * GET /api/agencies/admin/:id
 */
export const getAgencyById = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  let agency = null;
  if (id && id !== 'undefined' && mongoose.Types.ObjectId.isValid(id)) {
    agency = await Agency.findById(id).populate('ownerId', 'username fullName email phone avatar userId numericId country');
  }
  if (!agency && id) {
    agency = await Agency.findOne({ agencyCode: id.toUpperCase() }).populate('ownerId', 'username fullName email phone avatar userId numericId country');
  }

  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  // Get hosts under agency
  const hosts = await User.find({
    agencyCode: agency.agencyCode,
    agencyJoinStatus: 'approved',
  })
    .select('username fullName userId avatar isHost isLive hostStatus coins beans country createdAt lastActive')
    .sort({ createdAt: -1 })
    .limit(100);

  return responses.ok(res, 'Agency details retrieved successfully', {
    agency,
    hosts,
    totalHosts: hosts.length,
  });
});

/**
 * ADMIN: Create new Agency manually
 * POST /api/agencies/admin/create
 */
export const createAdminAgency = asyncHandler(async (req: Request, res: Response) => {
  const {
    agencyName,
    agencyCode,
    ownerUserId,
    ownerName,
    ownerPhone,
    ownerEmail,
    whatsapp,
    telegram,
    country,
    commissionRate,
    monthlyTarget,
    status = 'approved',
  } = req.body;

  if (!agencyName || !ownerName || !ownerPhone) {
    return responses.badRequest(res, 'Agency name, owner name, and owner phone are required');
  }

  let owner = null;
  if (ownerUserId) {
    owner = await User.findOne({
      $or: [{ userId: ownerUserId }, { _id: ownerUserId.match(/^[0-9a-fA-F]{24}$/) ? ownerUserId : null }],
    });
  }

  const code = await generateAgencyCode(agencyCode);

  const newAgency = new Agency({
    agencyCode: code,
    agencyName: agencyName.trim(),
    ownerId: owner ? owner._id : undefined,
    ownerName: ownerName.trim(),
    ownerUserId: owner ? (owner.userId ? String(owner.userId) : owner._id.toString()) : ownerUserId,
    ownerPhone: ownerPhone.trim(),
    ownerEmail: ownerEmail ? ownerEmail.trim() : (owner?.email || undefined),
    whatsapp: whatsapp ? whatsapp.trim() : undefined,
    telegram: telegram ? telegram.trim() : undefined,
    country: country || 'Bangladesh',
    commissionRate: Number(commissionRate) || 20,
    monthlyTarget: Number(monthlyTarget) || 100000,
    status,
    approvedAt: status === 'approved' ? new Date() : undefined,
    totalHosts: 0,
    totalEarnings: 0,
  });

  await newAgency.save();

  if (owner && status === 'approved') {
    owner.isVerifiedHost = true;
    owner.isHost = true;
    owner.hostStatus = 'active';
    owner.hostApplicationStatus = 'approved';
    owner.agencyCode = newAgency.agencyCode;
    owner.agencyJoinStatus = 'approved';
    owner.agencyJoinDate = owner.agencyJoinDate || new Date();
    await owner.save();
  }

  return responses.created(res, 'Agency created successfully', {
    agency: newAgency,
  });
});

/**
 * ADMIN: Update Agency details
 * PUT /api/agencies/admin/:id
 */
export const updateAdminAgency = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const {
    agencyName,
    ownerName,
    ownerPhone,
    ownerEmail,
    whatsapp,
    telegram,
    country,
    commissionRate,
    monthlyTarget,
    description,
    experience,
  } = req.body;

  const agency = await findAgencyByIdOrCode(id);
  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  if (agencyName !== undefined) agency.agencyName = agencyName.trim();
  if (ownerName !== undefined) agency.ownerName = ownerName.trim();
  if (ownerPhone !== undefined) agency.ownerPhone = ownerPhone.trim();
  if (ownerEmail !== undefined) agency.ownerEmail = ownerEmail.trim();
  if (whatsapp !== undefined) agency.whatsapp = whatsapp.trim();
  if (telegram !== undefined) agency.telegram = telegram.trim();
  if (country !== undefined) agency.country = country.trim();
  if (commissionRate !== undefined) agency.commissionRate = Number(commissionRate);
  if (monthlyTarget !== undefined) agency.monthlyTarget = Number(monthlyTarget);
  if (description !== undefined) agency.description = description.trim();
  if (experience !== undefined) agency.experience = experience.trim();

  await agency.save();

  return responses.ok(res, 'Agency updated successfully', {
    agency,
  });
});

/**
 * ADMIN: Update Agency Status (Approve / Reject / Suspend)
 * PATCH /api/agencies/admin/:id/status
 */
export const updateAgencyStatus = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status, reason, rejectionReason, commissionRate } = req.body;

  if (!['pending', 'approved', 'rejected', 'suspended'].includes(status)) {
    return responses.badRequest(res, 'Invalid status value. Must be pending, approved, rejected, or suspended');
  }

  const agency = await findAgencyByIdOrCode(id);
  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  agency.status = status;

  if (status === 'approved') {
    agency.approvedAt = agency.approvedAt || new Date();
    agency.rejectionReason = undefined;
    agency.suspensionReason = undefined;
    if (commissionRate !== undefined && !isNaN(Number(commissionRate))) {
      agency.commissionRate = Number(commissionRate);
    }

    // Automatically make the Agency Owner an Approved Host under their own Agency
    let owner = null;
    if (agency.ownerId) {
      owner = await User.findById(agency.ownerId);
    }
    if (!owner && agency.ownerUserId) {
      owner = await User.findOne({
        $or: [
          { userId: isNaN(Number(agency.ownerUserId)) ? undefined : Number(agency.ownerUserId) },
          { _id: mongoose.Types.ObjectId.isValid(agency.ownerUserId) ? agency.ownerUserId : undefined },
        ].filter(Boolean) as any,
      });
    }
    if (!owner && agency.ownerPhone) {
      owner = await User.findOne({ phone: agency.ownerPhone.trim() });
    }
    if (!owner && agency.ownerEmail) {
      owner = await User.findOne({ email: agency.ownerEmail.toLowerCase().trim() });
    }

    if (owner) {
      owner.isVerifiedHost = true;
      owner.isHost = true;
      owner.hostStatus = 'active';
      owner.hostApplicationStatus = 'approved';
      owner.agencyCode = agency.agencyCode;
      owner.agencyJoinStatus = 'approved';
      owner.agencyJoinDate = owner.agencyJoinDate || new Date();
      await owner.save();

      if (!agency.ownerId) {
        agency.ownerId = owner._id;
      }
    }
  } else if (status === 'rejected') {
    agency.rejectionReason = (reason || rejectionReason) ? String(reason || rejectionReason).trim() : 'Application did not meet official requirements.';
  } else if (status === 'suspended') {
    agency.suspensionReason = reason ? String(reason).trim() : 'Suspended by system administrator.';
  }

  await agency.save();

  return responses.ok(
    res,
    `Agency status updated to '${status.toUpperCase()}' successfully.`,
    { agency }
  );
});

/**
 * ADMIN: Delete Agency
 * DELETE /api/agencies/admin/:id
 */
export const deleteAgency = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const agency = await findAgencyByIdOrCode(id);
  if (!agency) {
    return responses.notFound(res, 'Agency not found');
  }

  await Agency.findByIdAndDelete(agency._id);

  // Clean up associated coin seller records for this agency
  try {
    await CoinSeller.deleteMany({
      $or: [{ agencyId: agency._id }, { agencyCode: agency.agencyCode }, { userId: agency.ownerId }],
    });
    await CoinSellerApplication.deleteMany({
      $or: [{ agencyId: agency._id }, { agencyCode: agency.agencyCode }, { userId: agency.ownerId }],
    });
  } catch (err) {
    console.warn('Failed to clean up associated coin seller records for deleted agency:', err);
  }

  return responses.ok(res, `Agency '${agency.agencyName}' (${agency.agencyCode}) deleted successfully.`);
});

/**
 * AGENCY / ADMIN: Get Pending Hosts for Agency
 * GET /api/agencies/hosts/pending
 */
export const getAgencyPendingHosts = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const user = await User.findById(userId);
  let agencyCode = req.query.agencyCode || user?.agencyCode;

  if (!agencyCode && userId) {
    const ownedAgency = await Agency.findOne({
      $or: [
        { owner: userId },
        { ownerEmail: user?.email },
        { ownerPhone: user?.phone },
      ],
    });
    if (ownedAgency) {
      agencyCode = ownedAgency.agencyCode;
    }
  }

  if (!agencyCode) {
    return responses.badRequest(res, 'Agency code is required');
  }

  const pendingHosts = await User.find({
    agencyCode: String(agencyCode).toUpperCase(),
    agencyJoinStatus: 'pending',
  }).select('username fullName userId avatar country agencyJoinDate isVerifiedHost verificationStatus phone email');

  return responses.ok(res, 'Pending hosts retrieved successfully', {
    pendingHosts,
    agencyCode,
    total: pendingHosts.length,
  });
});

/**
 * AGENCY / ADMIN: Approve Host Join Request
 * POST /api/agencies/hosts/:hostUserId/approve
 */
export const approveHostJoinRequest = asyncHandler(async (req: any, res: Response) => {
  const { hostUserId } = req.params;

  const user = await User.findOne({
    $or: [
      { _id: mongoose.Types.ObjectId.isValid(hostUserId) ? hostUserId : undefined },
      { userId: isNaN(Number(hostUserId)) ? undefined : Number(hostUserId) },
      { username: hostUserId },
    ].filter(Boolean) as any,
  });

  if (!user) {
    return responses.notFound(res, 'Host user not found');
  }

  user.agencyJoinStatus = 'approved';
  user.isVerifiedHost = true;
  user.hostApplicationStatus = 'approved';
  await user.save();

  // Increment totalHosts in agency
  if (user.agencyCode) {
    const liveHosts = await User.countDocuments({
      agencyCode: user.agencyCode,
      agencyJoinStatus: 'approved',
    });
    await Agency.updateOne({ agencyCode: user.agencyCode }, { $set: { totalHosts: liveHosts } });
  }

  return responses.ok(res, `Host ${user.fullName || user.username} has been approved successfully.`, {
    user,
  });
});

/**
 * AGENCY / ADMIN: Reject Host Join Request
 * POST /api/agencies/hosts/:hostUserId/reject
 */
export const rejectHostJoinRequest = asyncHandler(async (req: any, res: Response) => {
  const { hostUserId } = req.params;

  const user = await User.findOne({
    $or: [
      { _id: mongoose.Types.ObjectId.isValid(hostUserId) ? hostUserId : undefined },
      { userId: isNaN(Number(hostUserId)) ? undefined : Number(hostUserId) },
      { username: hostUserId },
    ].filter(Boolean) as any,
  });

  if (!user) {
    return responses.notFound(res, 'Host user not found');
  }

  user.agencyJoinStatus = 'rejected';
  user.hostApplicationStatus = 'rejected';
  await user.save();

  return responses.ok(res, `Host request for ${user.fullName || user.username} has been rejected.`, {
    user,
  });
});

/**
 * AGENCY / ADMIN: Remove Host From Agency
 * POST /api/agencies/hosts/:hostUserId/remove
 */
export const removeHostFromAgency = asyncHandler(async (req: any, res: Response) => {
  const { hostUserId } = req.params;

  const user = await User.findOne({
    $or: [
      { _id: mongoose.Types.ObjectId.isValid(hostUserId) ? hostUserId : undefined },
      { userId: isNaN(Number(hostUserId)) ? undefined : Number(hostUserId) },
      { username: hostUserId },
    ].filter(Boolean) as any,
  });

  if (!user) {
    return responses.notFound(res, 'Host user not found');
  }

  const previousAgencyCode = user.agencyCode;
  user.agencyCode = undefined;
  user.agencyName = undefined;
  user.agencyLogo = undefined;
  user.agencyJoinStatus = 'none';
  user.agencyJoinDate = undefined;
  user.hostApplicationStatus = 'none';
  await user.save();

  if (previousAgencyCode) {
    const liveHosts = await User.countDocuments({
      agencyCode: previousAgencyCode,
      agencyJoinStatus: 'approved',
    });
    await Agency.updateOne({ agencyCode: previousAgencyCode }, { $set: { totalHosts: liveHosts } });
  }

  return responses.ok(res, `Host ${user.fullName || user.username} has been removed from agency.`);
});

/**
 * AGENCY: Send Join Request to BD
 * POST /api/agencies/join-bd
 */
export const requestJoinBD = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  const { bdCode } = req.body;

  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  if (!bdCode || typeof bdCode !== 'string' || bdCode.trim().length === 0) {
    return responses.badRequest(res, 'Please provide a valid BD Code');
  }

  const cleanBdCode = bdCode.trim();
  const codeRegex = new RegExp(`^${cleanBdCode.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}$`, 'i');

  // Find agency owned by user
  const agency = await Agency.findOne({
    $or: [{ ownerId: userId }, { ownerUserId: String(userId) }],
    status: 'approved',
  });

  if (!agency) {
    return responses.badRequest(res, 'You do not have an approved agency');
  }

  // Find BD Leader by bdId or code or userNumericId or agencyCode
  const bd = await BD.findOne({
    $or: [
      { bdId: codeRegex },
      { code: codeRegex },
      { userNumericId: cleanBdCode },
      { agencyCode: codeRegex },
    ],
  });

  if (!bd) {
    return responses.notFound(res, `BD Leader with code "${cleanBdCode}" not found or inactive`);
  }

  // Update agency record
  agency.bdCode = bd.bdId || bd.code;
  agency.bdId = bd._id as any;
  agency.joinedBDName = bd.name;
  agency.bdJoinStatus = 'pending';
  await agency.save();

  return responses.ok(res, `BD join request sent to ${bd.name} (${bd.bdId}) successfully! ⏳`, {
    agency,
    bd,
  });
});

/**
 * AGENCY: Cancel BD Join Request
 * POST /api/agencies/cancel-bd-join
 */
export const cancelBDJoinRequest = asyncHandler(async (req: any, res: Response) => {
  const userId = req.user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'Authentication required');
  }

  const agency = await Agency.findOne({
    $or: [{ ownerId: userId }, { ownerUserId: String(userId) }],
    status: 'approved',
  });

  if (!agency) {
    return responses.badRequest(res, 'You do not have an approved agency');
  }

  agency.bdJoinStatus = 'none';
  agency.bdCode = undefined;
  agency.bdId = undefined;
  agency.joinedBDName = undefined;
  await agency.save();

  return responses.ok(res, 'BD join request cancelled successfully.', { agency });
});



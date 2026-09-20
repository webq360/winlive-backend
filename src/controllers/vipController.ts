import { Request, Response } from 'express';
import { VipPackage } from '../models/VipPackage';
import { VipMember } from '../models/VipMember';
import { User } from '../models/User';

/* ==========================================================================
   VIP Package Controllers
   ========================================================================== */

export const getVipPackages = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, search } = req.query;
    const query: Record<string, any> = {};

    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [{ name: searchRegex }, { benefits: searchRegex }];
    }

    const packages = await VipPackage.find(query).sort({ order: 1, price: 1, createdAt: 1 });

    // Update activeMembers count dynamically for each package
    const formatted = await Promise.all(
      packages.map(async (pkg) => {
        const count = await VipMember.countDocuments({
          packageName: pkg.name,
          status: 'active',
          expiryDate: { $gte: new Date() },
        });
        return {
          ...pkg.toObject(),
          id: pkg._id.toString(),
          activeMembers: count,
        };
      })
    );

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching VIP packages:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getVipPackageById = async (req: Request, res: Response): Promise<void> => {
  try {
    const pkg = await VipPackage.findById(req.params.id);
    if (!pkg) {
      res.status(404).json({ success: false, message: 'VIP Package not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...pkg.toObject(),
        id: pkg._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createVipPackage = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, image, price, duration, benefits, status, order, color } = req.body;

    if (!name || name.trim() === '') {
      res.status(400).json({ success: false, message: 'Package Name is required' });
      return;
    }

    if (price === undefined || price === null || isNaN(Number(price)) || Number(price) < 0) {
      res.status(400).json({ success: false, message: 'Valid Price is required (>= 0)' });
      return;
    }

    if (!duration || isNaN(Number(duration)) || Number(duration) <= 0) {
      res.status(400).json({ success: false, message: 'Valid Duration in days is required (> 0)' });
      return;
    }

    const newPkg = new VipPackage({
      name: name.trim(),
      image: image ? image.trim() : '',
      price: Number(price),
      duration: Number(duration),
      benefits: benefits ? benefits.trim() : '',
      status: status || 'active',
      order: order ? Number(order) : 0,
      color: color || '#F59E0B',
    });

    await newPkg.save();

    res.status(201).json({
      success: true,
      message: 'VIP Package created successfully',
      data: {
        ...newPkg.toObject(),
        id: newPkg._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating VIP package:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateVipPackage = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, image, price, duration, benefits, status, order, color } = req.body;

    const pkg = await VipPackage.findById(id);
    if (!pkg) {
      res.status(404).json({ success: false, message: 'VIP Package not found' });
      return;
    }

    if (name !== undefined) pkg.name = name.trim();
    if (image !== undefined) pkg.image = image.trim();
    if (price !== undefined) pkg.price = Number(price);
    if (duration !== undefined) pkg.duration = Number(duration);
    if (benefits !== undefined) pkg.benefits = benefits.trim();
    if (status !== undefined) pkg.status = status;
    if (order !== undefined) pkg.order = Number(order);
    if (color !== undefined) pkg.color = color;

    await pkg.save();

    res.status(200).json({
      success: true,
      message: 'VIP Package updated successfully',
      data: {
        ...pkg.toObject(),
        id: pkg._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating VIP package:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteVipPackage = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const pkg = await VipPackage.findByIdAndDelete(id);

    if (!pkg) {
      res.status(404).json({ success: false, message: 'VIP Package not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'VIP Package deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting VIP package:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   VIP Members Controllers
   ========================================================================== */

export const getVipMembers = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, packageName, search } = req.query;
    const query: Record<string, any> = {};

    if (packageName && packageName !== 'all') {
      query.packageName = packageName;
    }

    const now = new Date();
    if (status === 'active') {
      query.status = 'active';
      query.expiryDate = { $gte: now };
    } else if (status === 'expired') {
      query.$or = [{ status: 'expired' }, { expiryDate: { $lt: now } }];
    }

    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [
        { userName: searchRegex },
        { userNumericId: searchRegex },
        { packageName: searchRegex },
      ];
    }

    const members = await VipMember.find(query).sort({ createdAt: -1 });

    const formatted = members.map((m) => {
      const isExpired = new Date(m.expiryDate) < now || m.status === 'expired';
      return {
        ...m.toObject(),
        id: m._id.toString(),
        calculatedStatus: isExpired ? 'expired' : m.status,
      };
    });

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching VIP members:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const grantVipMember = async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, userNumericId, userName, userAvatar, packageId, packageName, durationDays, pricePaid } = req.body;

    if (!userName || userName.trim() === '') {
      res.status(400).json({ success: false, message: 'User Name / Identification is required' });
      return;
    }

    if (!packageName || packageName.trim() === '') {
      res.status(400).json({ success: false, message: 'VIP Package Name is required' });
      return;
    }

    const duration = Number(durationDays) || 30;
    const startDate = new Date();
    const expiryDate = new Date();
    expiryDate.setDate(startDate.getDate() + duration);

    // Get package image if packageId provided
    let packageImage = '';
    if (packageId) {
      const pkg = await VipPackage.findById(packageId);
      if (pkg && pkg.image) packageImage = pkg.image;
    }

    const newMember = new VipMember({
      userId: userId || undefined,
      userNumericId: userNumericId || '',
      userName: userName.trim(),
      userAvatar: userAvatar || '',
      packageId: packageId || undefined,
      packageName: packageName.trim(),
      packageImage,
      pricePaid: Number(pricePaid) || 0,
      startDate,
      expiryDate,
      status: 'active',
    });

    await newMember.save();

    res.status(201).json({
      success: true,
      message: 'VIP granted to member successfully',
      data: {
        ...newMember.toObject(),
        id: newMember._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error granting VIP to member:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateVipMember = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { status, extendDays, packageName } = req.body;

    const member = await VipMember.findById(id);
    if (!member) {
      res.status(404).json({ success: false, message: 'VIP Member not found' });
      return;
    }

    if (status !== undefined) member.status = status;
    if (packageName !== undefined) member.packageName = packageName;

    if (extendDays && Number(extendDays) > 0) {
      const currentExpiry = new Date(member.expiryDate) > new Date() ? new Date(member.expiryDate) : new Date();
      currentExpiry.setDate(currentExpiry.getDate() + Number(extendDays));
      member.expiryDate = currentExpiry;
      member.status = 'active';
    }

    await member.save();

    res.status(200).json({
      success: true,
      message: 'VIP Member updated successfully',
      data: {
        ...member.toObject(),
        id: member._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating VIP member:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteVipMember = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const member = await VipMember.findByIdAndDelete(id);

    if (!member) {
      res.status(404).json({ success: false, message: 'VIP Member not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'VIP Member record removed successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting VIP member:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   Rankings Controller (Live Dynamic Aggregation)
   ========================================================================== */

export const getRankings = async (req: Request, res: Response): Promise<void> => {
  try {
    const { timeRange = 'Daily', category = 'Top Host' } = req.query;

    // Query real users from database
    let users = await User.find({ status: 'active' }).limit(30);

    let rankingList = users.map((u: any, index: number) => {
      let baseScore = 0;
      if (category === 'Top Host') {
        baseScore = (u.beans || 0) * 10 + (u.followers || 0) * 5 + (u.charmLevel || 1) * 500 + (30 - index) * 1000;
      } else if (category === 'Top Gifter') {
        baseScore = (u.coins || 0) * 10 + (u.richLevel || 1) * 800 + (30 - index) * 1500;
      } else if (category === 'Top Receiver') {
        baseScore = (u.beans || 0) * 15 + (u.followers || 0) * 8 + (30 - index) * 800;
      } else {
        baseScore = (u.coins || 0) * 8 + (u.beans || 0) * 5 + (30 - index) * 1200;
      }

      return {
        id: u._id.toString(),
        userId: u._id.toString(),
        userNumericId: u.userId ? String(u.userId) : `100${index + 1}`,
        name: u.fullName || u.username || `User_${u._id.toString().slice(-4)}`,
        username: u.username || `user_${index + 1}`,
        avatar: u.avatar || '',
        score: baseScore,
        category: String(category),
        timeRange: String(timeRange),
        level: u.level || Math.floor(index % 10) + 1,
        trend: index % 3 === 0 ? 'up' : index % 3 === 1 ? 'same' : 'down',
      };
    });

    // Sort by score descending
    rankingList.sort((a, b) => b.score - a.score);

    // Assign rank positions and badges
    const formatted = rankingList.map((item, idx) => ({
      ...item,
      rank: idx + 1,
      badge: idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`,
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching rankings:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

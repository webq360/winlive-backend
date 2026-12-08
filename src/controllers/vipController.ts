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

    let packages = await VipPackage.find(query).sort({ order: 1, price: 1, createdAt: 1 });

    if (packages.length === 0 && (!status || status === 'all' || status === 'active') && !search) {
      const defaultTiers = [
        {
          name: 'VIP 1 - Knight',
          price: 10000,
          duration: 30,
          color: '#00E5FF',
          image: 'https://res.cloudinary.com/kg5zedhc/image/upload/v1789848485/winlive/general/iv8w4vuyftxmomj5qwmq.png',
          benefits: 'VIP Badge, Dynamic Avatar Frame, Green Jade Chat Bubble, Glowing Cyan Entry Strip, Free Daily Coins, 10% Extra EXP',
          status: 'active',
          order: 1,
        },
        {
          name: 'VIP 2 - King',
          price: 30000,
          duration: 30,
          color: '#7C4DFF',
          image: 'https://res.cloudinary.com/kg5zedhc/image/upload/v1789848493/winlive/general/nrl0isc9ec9ic7o5mz9q.png',
          benefits: 'All VIP 1 Perks, Celestial Mount Entrance Animation, Public Chat Image Sending, 20% Extra EXP, Mic Priority Seat',
          status: 'active',
          order: 2,
        },
        {
          name: 'VIP 3 - Emperor',
          price: 80000,
          duration: 30,
          color: '#FFD600',
          image: 'https://res.cloudinary.com/kg5zedhc/image/upload/v1789848526/winlive/general/rz5egl7cnmubppy4ednp.png',
          benefits: 'All VIP 2 Perks, Top Audience Priority Ranking, Dedicated VIP Account Manager, Global Room Announcement, 35% Extra EXP',
          status: 'active',
          order: 3,
        },
      ];
      await VipPackage.insertMany(defaultTiers);
      packages = await VipPackage.find(query).sort({ order: 1, price: 1, createdAt: 1 });
    }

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

/* ==========================================================================
   User VIP Purchase & Status Controllers
   ========================================================================== */

export const purchaseVip = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id || req.body.userId;
    const { packageId, durationDays } = req.body;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required. Please login.' });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if (!packageId) {
      res.status(400).json({ success: false, message: 'VIP Package ID is required' });
      return;
    }

    const pkg = await VipPackage.findById(packageId);
    if (!pkg) {
      res.status(404).json({ success: false, message: 'VIP Package not found' });
      return;
    }

    const price = pkg.price || 0;
    const chargedUser = await User.findOneAndUpdate(
      { _id: user._id, coins: { $gte: price } },
      { $inc: { coins: -price } },
      { new: true }
    );
    if (!chargedUser) {
      res.status(400).json({
        success: false,
        message: `Insufficient coins. You have ${user.coins || 0} coins, but ${price} coins are required.`,
      });
      return;
    }

    user.coins = chargedUser.coins;

    const days = durationDays ? Number(durationDays) : (pkg.duration || 30);
    const now = new Date();

    // Check if user has active VIP member record to extend
    let newExpiry = new Date();
    const existingMember = await VipMember.findOne({
      userId: user._id,
      status: 'active',
      expiryDate: { $gte: now },
    });

    if (existingMember && existingMember.expiryDate > now) {
      newExpiry = new Date(existingMember.expiryDate);
      newExpiry.setDate(newExpiry.getDate() + days);
      existingMember.expiryDate = newExpiry;
      existingMember.packageName = pkg.name;
      existingMember.packageId = pkg._id;
      existingMember.pricePaid = (existingMember.pricePaid || 0) + price;
      await existingMember.save();
    } else {
      newExpiry.setDate(now.getDate() + days);
      const newMember = new VipMember({
        userId: user._id,
        userNumericId: String(user.userId || ''),
        userName: user.fullName || user.username,
        userAvatar: user.avatar || '',
        packageId: pkg._id,
        packageName: pkg.name,
        packageImage: pkg.image || '',
        pricePaid: price,
        startDate: now,
        expiryDate: newExpiry,
        status: 'active',
      });
      await newMember.save();
    }

    // Set VIP status on user model
    user.vipStatus = (pkg.name.toLowerCase().includes('gold') || pkg.name.toLowerCase().includes('3') ? 'gold' :
                     pkg.name.toLowerCase().includes('silver') || pkg.name.toLowerCase().includes('1') ? 'silver' :
                     pkg.name.toLowerCase().includes('platinum') || pkg.name.toLowerCase().includes('2') ? 'platinum' : 'gold') as any;

    await user.save();

    res.status(200).json({
      success: true,
      message: `Congratulations! ${pkg.name} activated successfully for ${days} days! 👑✨`,
      data: {
        coins: user.coins,
        vipStatus: user.vipStatus,
        packageName: pkg.name,
        packageId: pkg._id.toString(),
        expiryDate: newExpiry,
      },
    });
  } catch (error: any) {
    console.error('Error purchasing VIP:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMyVipStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id || req.query.userId;
    if (!userId) {
      res.status(200).json({ success: true, data: { isVip: false, vipStatus: 'none' } });
      return;
    }

    const now = new Date();
    const member = await VipMember.findOne({
      userId,
      status: 'active',
      expiryDate: { $gte: now },
    }).sort({ expiryDate: -1 });

    if (!member) {
      res.status(200).json({
        success: true,
        data: {
          isVip: false,
          vipStatus: 'none',
        },
      });
      return;
    }

    const daysRemaining = Math.max(0, Math.ceil((member.expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

    res.status(200).json({
      success: true,
      data: {
        isVip: true,
        packageName: member.packageName,
        packageId: member.packageId?.toString(),
        packageImage: member.packageImage,
        expiryDate: member.expiryDate,
        startDate: member.startDate,
        daysRemaining,
      },
    });
  } catch (error: any) {
    console.error('Error fetching VIP status:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};


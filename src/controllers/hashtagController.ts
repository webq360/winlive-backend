import { Request, Response } from 'express';
import { Hashtag } from '../models/Hashtag';
import { Moment } from '../models/Moment';

/**
 * Seed initial default hashtags if collection is empty
 */
const seedInitialHashtags = async () => {
  const count = await Hashtag.countDocuments();
  if (count === 0) {
    const defaultHashtags = [
      { name: '#WinLive Event', icon: '🎉', isTrending: true, isOfficial: true, order: 1, status: 'active', description: 'Official WinLive community events & announcements' },
      { name: '#Idol Star', icon: '⭐', isTrending: true, isOfficial: true, order: 2, status: 'active', description: 'Showcase popular streamers and rising stars' },
      { name: '#Party Night', icon: '💃', isTrending: false, isOfficial: true, order: 3, status: 'active', description: 'Late night streaming party and dance battles' },
      { name: '#Music Chill', icon: '🎵', isTrending: false, isOfficial: true, order: 4, status: 'active', description: 'Acoustic songs, live vocals, and chill vibes' },
      { name: '#Gaming', icon: '🎮', isTrending: false, isOfficial: true, order: 5, status: 'active', description: 'Mobile games, PK challenges, and esports talk' },
      { name: '#Fashion', icon: '👗', isTrending: false, isOfficial: true, order: 6, status: 'active', description: 'Glamour, outfits, makeup, and lifestyle moments' },
    ];
    await Hashtag.insertMany(defaultHashtags);
  }
};

/**
 * GET /api/content/hashtags or /api/hashtags
 * Public endpoint for mobile app category pills
 */
export const getHashtags = async (req: Request, res: Response): Promise<void> => {
  try {
    await seedInitialHashtags();

    const { status, trending } = req.query;
    const filter: any = {};

    if (status && status !== 'all') {
      filter.status = status;
    } else if (!status) {
      // Default to active for app public consumption
      filter.status = 'active';
    }

    if (trending === 'true') {
      filter.isTrending = true;
    }

    const hashtags = await Hashtag.find(filter).sort({ order: 1, createdAt: 1 });

    res.json({
      success: true,
      total: hashtags.length,
      data: hashtags,
    });
  } catch (error: any) {
    console.error('Error fetching hashtags:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch hashtags', error: error.message });
  }
};

/**
 * GET /api/content/hashtags/admin
 * Admin endpoint with stats and full list
 */
export const getAllHashtagsAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    await seedInitialHashtags();

    const { search, status } = req.query;
    const filter: any = {};

    if (status && status !== 'all') {
      if (status === 'trending') {
        filter.isTrending = true;
      } else {
        filter.status = status;
      }
    }

    if (search && (search as string).trim()) {
      const searchRegex = new RegExp((search as string).trim(), 'i');
      filter.$or = [{ name: searchRegex }, { description: searchRegex }];
    }

    const hashtags = await Hashtag.find(filter).sort({ order: 1, createdAt: -1 });

    // Calculate live post counts for each hashtag
    const momentsCounts = await Moment.aggregate([
      {
        $group: {
          _id: '$hashtag',
          count: { $sum: 1 },
        },
      },
    ]);

    const countMap = new Map<string, number>();
    momentsCounts.forEach((m) => {
      if (m._id) countMap.set(m._id, m.count);
    });

    const enrichedHashtags = hashtags.map((h) => {
      const obj = h.toObject();
      obj.postsCount = countMap.get(h.name) || 0;
      return obj;
    });

    const totalCount = await Hashtag.countDocuments();
    const activeCount = await Hashtag.countDocuments({ status: 'active' });
    const trendingCount = await Hashtag.countDocuments({ isTrending: true });
    const totalMoments = await Moment.countDocuments();

    res.json({
      success: true,
      total: enrichedHashtags.length,
      stats: {
        total: totalCount,
        active: activeCount,
        trending: trendingCount,
        totalMoments,
      },
      data: enrichedHashtags,
    });
  } catch (error: any) {
    console.error('Error fetching admin hashtags:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch admin hashtags', error: error.message });
  }
};

/**
 * POST /api/content/hashtags
 * Create a new hashtag from admin dashboard
 */
export const createHashtag = async (req: Request, res: Response): Promise<void> => {
  try {
    let { name, icon, description, isTrending, order, status } = req.body;

    if (!name || !name.trim()) {
      res.status(400).json({ success: false, message: 'Hashtag name is required' });
      return;
    }

    let cleanName = name.trim();
    if (!cleanName.startsWith('#')) {
      cleanName = `#${cleanName}`;
    }

    const existing = await Hashtag.findOne({
      name: { $regex: new RegExp(`^${cleanName}$`, 'i') },
    });

    if (existing) {
      res.status(400).json({ success: false, message: `Hashtag "${cleanName}" already exists` });
      return;
    }

    const newHashtag = new Hashtag({
      name: cleanName,
      icon: (icon || '🔥').trim(),
      description: description?.trim() || '',
      isTrending: Boolean(isTrending),
      isOfficial: true,
      order: Number(order) || 0,
      status: status === 'inactive' ? 'inactive' : 'active',
    });

    await newHashtag.save();

    res.status(201).json({
      success: true,
      message: `Hashtag "${cleanName}" created successfully`,
      data: newHashtag,
    });
  } catch (error: any) {
    console.error('Error creating hashtag:', error);
    res.status(500).json({ success: false, message: 'Failed to create hashtag', error: error.message });
  }
};

/**
 * PUT /api/content/hashtags/:id
 * Update an existing hashtag
 */
export const updateHashtag = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    let { name, icon, description, isTrending, order, status } = req.body;

    const hashtag = await Hashtag.findById(id);
    if (!hashtag) {
      res.status(404).json({ success: false, message: 'Hashtag not found' });
      return;
    }

    if (name && name.trim()) {
      let cleanName = name.trim();
      if (!cleanName.startsWith('#')) {
        cleanName = `#${cleanName}`;
      }

      const duplicate = await Hashtag.findOne({
        _id: { $ne: id },
        name: { $regex: new RegExp(`^${cleanName}$`, 'i') },
      });

      if (duplicate) {
        res.status(400).json({ success: false, message: `Hashtag "${cleanName}" is already in use` });
        return;
      }

      // If hashtag name changed, optionally update moments with old name
      const oldName = hashtag.name;
      hashtag.name = cleanName;
      if (oldName !== cleanName) {
        await Moment.updateMany({ hashtag: oldName }, { hashtag: cleanName });
      }
    }

    if (icon !== undefined) hashtag.icon = icon.trim() || '🔥';
    if (description !== undefined) hashtag.description = description.trim();
    if (isTrending !== undefined) hashtag.isTrending = Boolean(isTrending);
    if (order !== undefined) hashtag.order = Number(order) || 0;
    if (status !== undefined) hashtag.status = status === 'inactive' ? 'inactive' : 'active';

    await hashtag.save();

    res.json({
      success: true,
      message: `Hashtag "${hashtag.name}" updated successfully`,
      data: hashtag,
    });
  } catch (error: any) {
    console.error('Error updating hashtag:', error);
    res.status(500).json({ success: false, message: 'Failed to update hashtag', error: error.message });
  }
};

/**
 * PATCH /api/content/hashtags/:id/status
 * Quick toggle active/inactive status
 */
export const toggleHashtagStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const hashtag = await Hashtag.findById(id);

    if (!hashtag) {
      res.status(404).json({ success: false, message: 'Hashtag not found' });
      return;
    }

    hashtag.status = hashtag.status === 'active' ? 'inactive' : 'active';
    await hashtag.save();

    res.json({
      success: true,
      message: `Hashtag "${hashtag.name}" is now ${hashtag.status}`,
      data: hashtag,
    });
  } catch (error: any) {
    console.error('Error toggling hashtag status:', error);
    res.status(500).json({ success: false, message: 'Failed to toggle status', error: error.message });
  }
};

/**
 * DELETE /api/content/hashtags/:id
 * Delete a hashtag
 */
export const deleteHashtag = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const hashtag = await Hashtag.findByIdAndDelete(id);

    if (!hashtag) {
      res.status(404).json({ success: false, message: 'Hashtag not found' });
      return;
    }

    res.json({
      success: true,
      message: `Hashtag "${hashtag.name}" deleted successfully`,
    });
  } catch (error: any) {
    console.error('Error deleting hashtag:', error);
    res.status(500).json({ success: false, message: 'Failed to delete hashtag', error: error.message });
  }
};

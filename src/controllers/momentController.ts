import { Request, Response } from 'express';
import { Moment } from '../models/Moment';

function formatMomentTime(date: Date): string {
  if (!date) return 'Just now';
  const d = new Date(date);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMinutes = Math.floor(diffMs / (1000 * 60));

  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;

  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
}

export const getMoments = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, hashtag, search, userId } = req.query;
    const currentUserId = (userId as string) || (req as any).user?.id || 'guest';

    let filter: any = {};

    if (category && category !== 'All') {
      filter.hashtag = category;
    } else if (hashtag && hashtag !== 'All') {
      filter.hashtag = hashtag;
    }

    if (search) {
      const searchRegex = new RegExp(search as string, 'i');
      filter.$or = [
        { username: searchRegex },
        { caption: searchRegex },
        { hashtag: searchRegex },
        { location: searchRegex },
      ];
    }

    // Remove any previously seeded dummy posts if present
    await Moment.deleteMany({ creatorId: { $regex: /^seed_/ } });

    const moments = await Moment.find(filter).sort({ createdAt: -1 }).limit(50);

    const formatted = moments.map((m) => {
      const isLiked = m.likedBy?.includes(currentUserId);

      return {
        id: m._id,
        creatorId: m.creatorId,
        username: m.username,
        avatar:
          m.avatar ||
          'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80',
        badge: m.badge || 'Lv.1',
        vip: m.vip,
        flag: m.flag || '👑',
        location: m.location || 'Global',
        timestamp: formatMomentTime(m.createdAt),
        hashtag: m.hashtag || '#WinLive Event',
        caption: m.caption,
        image: m.image,
        music: m.music || '🎵 Original Audio - WinLive',
        likes: m.likesCount || 0,
        comments: m.commentsCount || 0,
        shares: m.sharesCount || 0,
        gifts: m.giftsCount || 0,
        giftCoins: m.giftCoinsTotal || 0,
        isLiked,
        isFollowed: false,
        createdAt: m.createdAt,
      };
    });

    res.json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error fetching moments:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createMoment = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      creatorId,
      username,
      avatar,
      badge,
      vip,
      flag,
      location,
      hashtag,
      caption,
      image,
      music,
    } = req.body;

    if (!caption) {
      res.status(400).json({ success: false, message: 'Caption is required' });
      return;
    }

    const moment = await Moment.create({
      creatorId: creatorId || (req as any).user?.id || 'guest',
      username: username || 'User',
      avatar,
      badge: badge || 'Lv.1',
      vip,
      flag: flag || '👑',
      location: location || 'Global',
      hashtag: hashtag || '#WinLive Event',
      caption,
      image:
        image ||
        'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=800&auto=format&fit=crop&q=80',
      music: music || '🎵 Original Audio - WinLive',
      likesCount: 0,
      likedBy: [],
      commentsCount: 0,
      comments: [],
      sharesCount: 0,
      giftsCount: 0,
      giftCoinsTotal: 0,
    });

    res.status(201).json({
      success: true,
      data: moment,
      message: 'Moment posted successfully 🎉',
    });
  } catch (error: any) {
    console.error('Error creating moment:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleLikeMoment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { userId } = req.body;

    const moment = await Moment.findById(id);
    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    const uId = userId || 'guest';
    const isLiked = moment.likedBy.includes(uId);

    if (isLiked) {
      moment.likedBy = moment.likedBy.filter((uid) => uid !== uId);
      moment.likesCount = Math.max(0, moment.likesCount - 1);
    } else {
      moment.likedBy.push(uId);
      moment.likesCount += 1;
    }

    await moment.save();

    res.json({
      success: true,
      data: {
        isLiked: !isLiked,
        likesCount: moment.likesCount,
      },
    });
  } catch (error: any) {
    console.error('Error liking moment:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMomentComments = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const moment = await Moment.findById(id);

    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    res.json({
      success: true,
      data: moment.comments || [],
    });
  } catch (error: any) {
    console.error('Error fetching comments:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const addMomentComment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { userId, username, avatar, badge, vip, flag, comment } = req.body;

    if (!comment || comment.trim() === '') {
      res.status(400).json({ success: false, message: 'Comment text is required' });
      return;
    }

    const moment = await Moment.findById(id);
    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    const newComment = {
      userId: userId || 'guest',
      username: username || 'WinLive User',
      avatar,
      badge: badge || 'Lv.1',
      vip,
      flag: flag || '👑',
      comment: comment.trim(),
      createdAt: new Date(),
    };

    moment.comments.push(newComment as any);
    moment.commentsCount = moment.comments.length;
    await moment.save();

    res.status(201).json({
      success: true,
      data: newComment,
      commentsCount: moment.commentsCount,
    });
  } catch (error: any) {
    console.error('Error adding comment:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const giftMoment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { giftName, giftIcon, coins } = req.body;

    const moment = await Moment.findById(id);
    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    const coinAmount = parseInt(coins || '0', 10);
    moment.giftsCount += 1;
    moment.giftCoinsTotal += coinAmount;
    await moment.save();

    res.json({
      success: true,
      data: {
        giftsCount: moment.giftsCount,
        giftCoinsTotal: moment.giftCoinsTotal,
        giftName,
        giftIcon,
      },
      message: `Sent ${giftName || 'Gift'} successfully! 🎁`,
    });
  } catch (error: any) {
    console.error('Error gifting moment:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const shareMoment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const moment = await Moment.findById(id);

    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    moment.sharesCount = (moment.sharesCount || 0) + 1;
    await moment.save();

    res.json({
      success: true,
      data: {
        sharesCount: moment.sharesCount,
        shareUrl: `https://winlive.app/moments/${moment._id}`,
      },
      message: 'Moment shared successfully! 🔗',
    });
  } catch (error: any) {
    console.error('Error sharing moment:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

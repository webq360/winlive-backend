import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Moment } from '../models/Moment';
import { Hashtag } from '../models/Hashtag';
import { User } from '../models/User';
import { WalletTransaction } from '../models/WalletTransaction';
import { VipMember } from '../models/VipMember';

function getCountryEmoji(country?: string): string {
  if (!country) return '🇧🇩';
  const c = country.toLowerCase().trim();
  if (c.includes('bangladesh') || c === 'bd') return '🇧🇩';
  if (c.includes('india') || c === 'in') return '🇮🇳';
  if (c.includes('pakistan') || c === 'pk') return '🇵🇰';
  if (c.includes('united states') || c.includes('usa') || c === 'us') return '🇺🇸';
  if (c.includes('united kingdom') || c.includes('uk')) return '🇬🇧';
  if (c.includes('saudi') || c.includes('ksa')) return '🇸🇦';
  if (c.includes('united arab emirates') || c.includes('uae') || c.includes('dubai')) return '🇦🇪';
  if (c.includes('canada')) return '🇨🇦';
  if (c.includes('malaysia')) return '🇲🇾';
  if (c.includes('singapore')) return '🇸🇬';
  if (c.includes('qatar')) return '🇶🇦';
  if (c.includes('kuwait')) return '🇰🇼';
  if (c.includes('oman')) return '🇴🇲';
  return '👑';
}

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

function formatVipString(vipStatus?: string | number): string {
  if (!vipStatus) return '';
  const s = String(vipStatus).trim().toLowerCase();
  if (!s || s === 'none' || s === 'unverified' || s === 'null' || s === '0' || s === 'false') return '';
  if (s.startsWith('vip')) {
    const rest = s.replace(/^vip[\s_-]*/i, '').trim();
    if (!rest) return 'VIP 1';
    if (!isNaN(Number(rest))) {
      return `VIP ${rest}`;
    }
    return `VIP ${rest.charAt(0).toUpperCase() + rest.slice(1)}`;
  }
  if (!isNaN(Number(s))) {
    const num = Number(s);
    if (num <= 0) return '';
    return `VIP ${s}`;
  }
  return `VIP ${s.charAt(0).toUpperCase() + s.slice(1)}`;
}

function formatLevelString(level?: number | string): string {
  if (level === undefined || level === null || level === '') return 'Lv.1';
  const s = String(level).trim();
  if (s.toLowerCase().startsWith('lv.')) return s;
  if (s.toLowerCase().startsWith('lv')) return `Lv.${s.slice(2).trim()}`;
  return `Lv.${s}`;
}

export const getMoments = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, hashtag, search, userId, authorId, bookmarked } = req.query;
    const currentUserId = (userId as string) || (req as any).user?.id || 'guest';

    let filter: any = { status: { $ne: 'hidden' } };

    if (authorId) {
      filter.creatorId = authorId;
    }

    if (category && category !== 'All') {
      filter.hashtag = category;
    } else if (hashtag && hashtag !== 'All') {
      filter.hashtag = hashtag;
    }

    if (search) {
      const escapedSearch = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(escapedSearch, 'i');
      filter.$or = [
        { username: searchRegex },
        { caption: searchRegex },
        { hashtag: searchRegex },
        { location: searchRegex },
      ];
    }

    // Retrieve following list and user identifiers of current user to compute dynamic isFollowed and isBookmarked
    const userFollowingSet = new Set<string>();
    const userIdsToCheck = new Set<string>();
    if (currentUserId && currentUserId !== 'guest') {
      userIdsToCheck.add(currentUserId);
      try {
        const currentUser = await User.findOne({
          $or: [
            mongoose.Types.ObjectId.isValid(currentUserId) ? { _id: currentUserId } : null,
            { userId: !isNaN(Number(currentUserId)) ? Number(currentUserId) : -1 },
            { username: currentUserId },
          ].filter(Boolean) as any[],
        }).select('_id userId username followingList');

        if (currentUser) {
          userIdsToCheck.add(currentUser._id.toString());
          if (currentUser.userId) userIdsToCheck.add(String(currentUser.userId));
          if (currentUser.username) userIdsToCheck.add(currentUser.username);

          if (currentUser.followingList) {
            currentUser.followingList.forEach((fid: any) => {
              if (fid) userFollowingSet.add(fid.toString());
            });
          }
        }
      } catch (err) {
        console.warn('Error fetching currentUser:', err);
      }
    }

    // Enforce moment visibility privacy ('public' | 'followers' | 'private')
    const viewerIdsList = Array.from(userIdsToCheck);
    const followingIdsList = Array.from(userFollowingSet);
    const privacyFilter: any = {
      $or: [
        { privacy: { $exists: false } },
        { privacy: 'public' },
        ...(viewerIdsList.length > 0 ? [{ creatorId: { $in: viewerIdsList } }] : []),
        ...(followingIdsList.length > 0
          ? [{ privacy: 'followers', creatorId: { $in: followingIdsList } }]
          : []),
      ],
    };

    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, privacyFilter];
      delete filter.$or;
    } else {
      Object.assign(filter, privacyFilter);
    }

    if ((bookmarked === 'true' || req.query.isBookmarked === 'true') && userIdsToCheck.size > 0) {
      filter.savedBy = { $in: Array.from(userIdsToCheck) };
    }

    const moments = await Moment.find(filter).sort({ createdAt: -1 }).limit(50);

    // Collect unique creatorIds to fetch dynamic live level and VIP status
    const creatorIds = Array.from(
      new Set(
        moments
          .map((m) => m.creatorId)
          .filter((id) => id && id !== 'guest' && id.toString().trim().length > 0)
      )
    );

    const userMap = new Map<string, any>();
    const vipMemberMap = new Map<string, any>();
    if (creatorIds.length > 0) {
      try {
        const objectIds = creatorIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
        const numericIds = creatorIds.map((id) => Number(id)).filter((n) => !isNaN(n) && n > 0);
        const stringIds = creatorIds.map((id) => id.toString());

        const users = await User.find({
          $or: [
            objectIds.length > 0 ? { _id: { $in: objectIds } } : null,
            numericIds.length > 0 ? { userId: { $in: numericIds } } : null,
            { username: { $in: stringIds } },
          ].filter(Boolean) as any[],
        }).select('_id userId username fullName level vipStatus country avatar');

        users.forEach((u) => {
          userMap.set(u._id.toString(), u);
          if (u.userId) userMap.set(String(u.userId), u);
          if (u.username) userMap.set(u.username.toLowerCase(), u);
        });

        // Query active VIP packages from VipMember collection
        const now = new Date();
        const activeVipMembers = await VipMember.find({
          $or: [
            objectIds.length > 0 ? { userId: { $in: objectIds } } : null,
            numericIds.length > 0 ? { userNumericId: { $in: numericIds.map(String) } } : null,
            { userName: { $in: stringIds } },
          ].filter(Boolean) as any[],
          status: 'active',
          expiryDate: { $gte: now },
        }).sort({ expiryDate: -1 }).lean();

        activeVipMembers.forEach((vm) => {
          if (vm.userId) vipMemberMap.set(vm.userId.toString(), vm);
          if (vm.userNumericId) vipMemberMap.set(vm.userNumericId, vm);
          if (vm.userName) vipMemberMap.set(vm.userName.toLowerCase(), vm);
        });
      } catch (err) {
        console.warn('Error fetching moment creator users:', err);
      }
    }

    const formatted = moments.map((m) => {
      const isLiked = m.likedBy?.includes(currentUserId);
      const imageList = m.images && m.images.length > 0 ? m.images : (m.image ? [m.image] : []);
      const creatorIdStr = m.creatorId ? m.creatorId.toString() : '';
      const isFollowed = creatorIdStr ? userFollowingSet.has(creatorIdStr) : false;

      const creatorUser =
        userMap.get(creatorIdStr) ||
        (m.username ? userMap.get(m.username.toLowerCase()) : null);

      const dynamicBadge = creatorUser && typeof creatorUser.level === 'number'
        ? formatLevelString(creatorUser.level)
        : formatLevelString(m.badge || '1');

      const activeVip =
        vipMemberMap.get(creatorIdStr) ||
        (creatorUser?.userId ? vipMemberMap.get(String(creatorUser.userId)) : null) ||
        (m.username ? vipMemberMap.get(m.username.toLowerCase()) : null);

      let dynamicVip = '';
      if (activeVip && activeVip.packageName) {
        dynamicVip = formatVipString(activeVip.packageName);
      } else if (creatorUser && creatorUser.vipStatus && creatorUser.vipStatus.toLowerCase() !== 'none') {
        dynamicVip = formatVipString(creatorUser.vipStatus);
      }

      const creatorProfileName =
        creatorUser?.fullName?.trim() ||
        creatorUser?.username?.trim() ||
        m.username ||
        'WinLive User';

      return {
        id: m._id,
        creatorId: m.creatorId,
        username: creatorProfileName,
        profileName: creatorProfileName,
        fullName: creatorUser?.fullName || creatorProfileName,
        rawUsername: creatorUser?.username || m.username,
        avatar:
          creatorUser?.avatar ||
          m.avatar ||
          'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80',
        badge: dynamicBadge,
        vip: dynamicVip,
        flag: creatorUser?.country ? getCountryEmoji(creatorUser.country) : (m.flag || '👑'),
        location: m.location || (creatorUser?.country ? creatorUser.country : 'Global'),
        timestamp: formatMomentTime(m.createdAt),
        hashtag: m.hashtag || '#WinLive Event',
        caption: m.caption,
        image: m.image || (imageList.length > 0 ? imageList[0] : ''),
        images: imageList,
        music: m.music || '🎵 Original Audio - WinLive',
        likes: m.likesCount || 0,
        comments: m.commentsCount || 0,
        shares: m.sharesCount || 0,
        gifts: m.giftsCount || 0,
        giftCoins: m.giftCoinsTotal || 0,
        bookmarks: m.bookmarksCount || 0,
        status: m.status || 'active',
        isFeatured: m.isFeatured || false,
        isLiked,
        isBookmarked: m.savedBy ? m.savedBy.some((s: string) => userIdsToCheck.has(s)) : false,
        sharesBreakdown: m.sharesBreakdown || { whatsapp: 0, facebook: 0, telegram: 0, copy: 0 },
        isFollowed,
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
      images,
      music,
      privacy,
    } = req.body;

    if (!caption && !image && (!images || images.length === 0)) {
      res.status(400).json({ success: false, message: 'Caption or image is required' });
      return;
    }

    const imageList: string[] = [];
    if (Array.isArray(images) && images.length > 0) {
      imageList.push(
        ...images
          .map((img) => (typeof img === 'string' ? img.trim() : ''))
          .filter((img) => img.length > 0)
      );
    } else if (image && typeof image === 'string' && image.trim().length > 0) {
      imageList.push(image.trim());
    }

    const primaryImage = imageList.length > 0 ? imageList[0] : (image || '');

    const actualCreatorId = (req as any).user?.id || (req as any).user?._id || creatorId || 'guest';
    const rawPrivacy = String(privacy || 'public').toLowerCase().trim();
    const normalizedPrivacy: 'public' | 'followers' | 'private' =
      rawPrivacy.includes('private') || rawPrivacy.includes('only me')
        ? 'private'
        : rawPrivacy.includes('follower')
          ? 'followers'
          : 'public';
    let authorUsername = username || 'WinLive User';
    let authorAvatar = avatar;
    let authorBadge = badge || 'Lv.1';
    let authorVip = vip || '';
    let authorFlag = flag || '🇧🇩';
    let authorLocation = location || 'Dhaka, Bangladesh';

    if (actualCreatorId && actualCreatorId !== 'guest') {
      try {
        const userDoc = await User.findOne({
          $or: [
            mongoose.Types.ObjectId.isValid(actualCreatorId) ? { _id: actualCreatorId } : null,
            { userId: !isNaN(Number(actualCreatorId)) ? Number(actualCreatorId) : -1 },
            { username: actualCreatorId },
          ].filter(Boolean) as any[],
        }).lean();
        if (userDoc) {
          authorUsername = userDoc.fullName?.trim() || userDoc.username || authorUsername;
          if (userDoc.avatar) authorAvatar = userDoc.avatar;
          const activeMember = await VipMember.findOne({
            $or: [
              { userId: userDoc._id },
              { userNumericId: String(userDoc.userId || '') },
              { userName: userDoc.username },
            ],
            status: 'active',
            expiryDate: { $gte: new Date() },
          }).sort({ expiryDate: -1 }).lean();

          if (activeMember && activeMember.packageName) {
            authorVip = formatVipString(activeMember.packageName);
          } else if (userDoc.vipStatus && userDoc.vipStatus.toLowerCase() !== 'none') {
            authorVip = formatVipString(userDoc.vipStatus);
          } else {
            authorVip = '';
          }
          if (userDoc.country) {
            authorFlag = getCountryEmoji(userDoc.country);
            if (!location || location === 'Global' || location === 'Dhaka, Bangladesh') {
              authorLocation = userDoc.country;
            }
          }
        }
      } catch (e) {
        // fallback
      }
    }

    const moment = await Moment.create({
      creatorId: actualCreatorId,
      username: authorUsername,
      avatar: authorAvatar,
      badge: authorBadge,
      vip: authorVip,
      flag: authorFlag,
      location: authorLocation,
      hashtag: hashtag || '#WinLive Event',
      caption: caption || '✨',
      image: primaryImage,
      images: imageList,
      music: music || '🎵 Original Audio - WinLive',
      likesCount: 0,
      likedBy: [],
      commentsCount: 0,
      comments: [],
      sharesCount: 0,
      giftsCount: 0,
      giftCoinsTotal: 0,
      status: 'active',
      isFeatured: false,
      privacy: normalizedPrivacy,
      reportCount: 0,
    });

    // Update hashtag postsCount if matching
    if (moment.hashtag) {
      await Hashtag.updateOne(
        { name: moment.hashtag },
        { $inc: { postsCount: 1 } }
      ).catch(() => {});
    }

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

    const comments = moment.comments || [];
    const userIds = Array.from(
      new Set(
        comments
          .map((c: any) => c.userId)
          .filter((uid: any) => uid && uid !== 'guest' && uid.toString().trim().length > 0)
      )
    );

    const userMap = new Map<string, any>();
    const vipMemberMap = new Map<string, any>();
    if (userIds.length > 0) {
      try {
        const objectIds = userIds.filter((uid: any) => mongoose.Types.ObjectId.isValid(uid));
        const numericIds = userIds.map((uid: any) => Number(uid)).filter((n: any) => !isNaN(n) && n > 0);
        const stringIds = userIds.map((uid: any) => uid.toString());

        const users = await User.find({
          $or: [
            objectIds.length > 0 ? { _id: { $in: objectIds } } : null,
            numericIds.length > 0 ? { userId: { $in: numericIds } } : null,
            { username: { $in: stringIds } },
          ].filter(Boolean) as any[],
        }).select('_id userId username fullName level vipStatus country avatar');

        users.forEach((u) => {
          userMap.set(u._id.toString(), u);
          if (u.userId) userMap.set(String(u.userId), u);
          if (u.username) userMap.set(u.username.toLowerCase(), u);
        });

        const now = new Date();
        const activeVipMembers = await VipMember.find({
          $or: [
            objectIds.length > 0 ? { userId: { $in: objectIds } } : null,
            numericIds.length > 0 ? { userNumericId: { $in: numericIds.map(String) } } : null,
            { userName: { $in: stringIds } },
          ].filter(Boolean) as any[],
          status: 'active',
          expiryDate: { $gte: now },
        }).sort({ expiryDate: -1 }).lean();

        activeVipMembers.forEach((vm) => {
          if (vm.userId) vipMemberMap.set(vm.userId.toString(), vm);
          if (vm.userNumericId) vipMemberMap.set(vm.userNumericId, vm);
          if (vm.userName) vipMemberMap.set(vm.userName.toLowerCase(), vm);
        });
      } catch (e) {
        console.warn('Error fetching comment user profiles:', e);
      }
    }

    const enrichedComments = comments.map((c: any) => {
      const uid = c.userId ? c.userId.toString() : '';
      const u = userMap.get(uid) || (c.username ? userMap.get(c.username.toLowerCase()) : null);

      const dynamicBadge = u && typeof u.level === 'number'
        ? formatLevelString(u.level)
        : formatLevelString(c.badge || '1');

      const activeVip =
        vipMemberMap.get(uid) ||
        (u?.userId ? vipMemberMap.get(String(u.userId)) : null) ||
        (c.username ? vipMemberMap.get(c.username.toLowerCase()) : null);

      let dynamicVip = '';
      if (activeVip && activeVip.packageName) {
        dynamicVip = formatVipString(activeVip.packageName);
      } else if (u && u.vipStatus && u.vipStatus.toLowerCase() !== 'none') {
        dynamicVip = formatVipString(u.vipStatus);
      }

      const commenterName = u?.fullName?.trim() || u?.username?.trim() || c.username || 'User';

      return {
        userId: c.userId,
        username: commenterName,
        profileName: commenterName,
        fullName: u?.fullName || commenterName,
        rawUsername: u?.username || c.username,
        avatar: u?.avatar || c.avatar,
        badge: dynamicBadge,
        vip: dynamicVip,
        flag: c.flag || (u?.country ? getCountryEmoji(u.country) : '🇧🇩'),
        comment: c.comment,
        createdAt: c.createdAt,
        timestamp: formatMomentTime(c.createdAt),
      };
    });

    res.json({
      success: true,
      data: enrichedComments,
    });
  } catch (error: any) {
    console.error('Error fetching comments:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const addMomentComment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { userId, username, avatar, badge, flag, comment } = req.body;

    if (!comment || comment.trim() === '') {
      res.status(400).json({ success: false, message: 'Comment text is required' });
      return;
    }

    const moment = await Moment.findById(id);
    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    const currentUserId = userId || 'guest';
    let authorUsername = username || 'WinLive User';
    let authorAvatar = avatar;
    let authorBadge = formatLevelString(badge || '1');
    let authorVip = '';
    let authorFlag = flag || '🇧🇩';

    if (currentUserId && currentUserId !== 'guest') {
      try {
        const userDoc = await User.findOne({
          $or: [
            mongoose.Types.ObjectId.isValid(currentUserId) ? { _id: currentUserId } : null,
            { userId: !isNaN(Number(currentUserId)) ? Number(currentUserId) : -1 },
            { username: currentUserId },
          ].filter(Boolean) as any[],
        }).lean();

        if (userDoc) {
          authorUsername = userDoc.fullName?.trim() || userDoc.username || authorUsername;
          if (userDoc.avatar) authorAvatar = userDoc.avatar;
          authorBadge = formatLevelString(userDoc.level);

          const activeMember = await VipMember.findOne({
            $or: [
              { userId: userDoc._id },
              { userNumericId: String(userDoc.userId || '') },
              { userName: userDoc.username },
            ],
            status: 'active',
            expiryDate: { $gte: new Date() },
          }).sort({ expiryDate: -1 }).lean();

          if (activeMember && activeMember.packageName) {
            authorVip = formatVipString(activeMember.packageName);
          } else if (userDoc.vipStatus && userDoc.vipStatus.toLowerCase() !== 'none') {
            authorVip = formatVipString(userDoc.vipStatus);
          } else {
            authorVip = '';
          }

          if (userDoc.country) authorFlag = getCountryEmoji(userDoc.country);
        }
      } catch (e) {
        // fallback
      }
    }

    const newComment = {
      userId: currentUserId,
      username: authorUsername,
      avatar: authorAvatar,
      badge: authorBadge,
      vip: authorVip,
      flag: authorFlag,
      comment: comment.trim(),
      createdAt: new Date(),
    };

    moment.comments.push(newComment as any);
    moment.commentsCount = moment.comments.length;
    await moment.save();

    res.status(201).json({
      success: true,
      data: {
        ...newComment,
        timestamp: 'Just now',
      },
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
    const { senderId, giftId, giftName, giftIcon, coins } = req.body;
    const currentUserId = (req as any).user?.id || (req as any).user?._id || senderId;

    const moment = await Moment.findById(id);
    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    const coinAmount = parseInt(coins || '0', 10);
    if (isNaN(coinAmount) || coinAmount <= 0) {
      res.status(400).json({ success: false, message: 'Invalid gift coin amount' });
      return;
    }

    // 1. Find Sender User & Atomically Deduct Coins
    let senderUser: any = null;
    if (currentUserId && currentUserId !== 'guest') {
      senderUser = await User.findOneAndUpdate(
        {
          $and: [
            {
              $or: [
                mongoose.Types.ObjectId.isValid(currentUserId) ? { _id: currentUserId } : null,
                { userId: !isNaN(Number(currentUserId)) ? Number(currentUserId) : -1 },
                { username: currentUserId },
              ].filter(Boolean) as any[],
            },
            { coins: { $gte: coinAmount } },
          ],
        },
        { $inc: { coins: -coinAmount, wealthExp: coinAmount } },
        { new: false }
      );

      if (!senderUser) {
        const exists = await User.findOne({
          $or: [
            mongoose.Types.ObjectId.isValid(currentUserId) ? { _id: currentUserId } : null,
            { userId: !isNaN(Number(currentUserId)) ? Number(currentUserId) : -1 },
            { username: currentUserId },
          ].filter(Boolean) as any[],
        }).select('coins');
        if (!exists) {
          res.status(401).json({ success: false, message: 'Sender user not found. Please log in.' });
        } else {
          res.status(400).json({
            success: false,
            message: `Insufficient coin balance (${exists.coins || 0} coins available). Please recharge!`,
            availableCoins: exists.coins || 0,
          });
        }
        return;
      }
    } else {
      res.status(401).json({ success: false, message: 'Sender user not found. Please log in.' });
      return;
    }

    const senderCoinsBefore = senderUser.coins || 0;
    senderUser.coins = senderCoinsBefore - coinAmount;

    // Record wallet transaction for sender (gift_send)
    try {
      await WalletTransaction.create({
        userId: senderUser._id,
        userNumericId: String(senderUser.userId || ''),
        userName: senderUser.fullName || senderUser.username || 'User',
        walletType: 'coin',
        transactionType: 'gift_send',
        title: `Sent ${giftName || 'Gift'} (${coinAmount} Coins)`,
        amount: coinAmount,
        isPositive: false,
        balanceBefore: senderCoinsBefore,
        balanceAfter: senderUser.coins,
        status: 'completed',
        referenceId: moment._id.toString(),
        metadata: {
          momentId: moment._id.toString(),
          giftId,
          giftName,
          giftIcon,
          creatorId: moment.creatorId,
        },
      });
    } catch (txErr) {
      console.warn('Error recording sender gift transaction:', txErr);
    }

    // 4. Find creator and credit beans to creator's wallet
    let creatorBeansAfter = 0;
    let creatorUser: any = null;
    if (moment.creatorId) {
      creatorUser = await User.findOne({
        $or: [
          mongoose.Types.ObjectId.isValid(moment.creatorId) ? { _id: moment.creatorId } : null,
          { userId: !isNaN(Number(moment.creatorId)) ? Number(moment.creatorId) : -1 },
          { username: moment.creatorId },
        ].filter(Boolean) as any[],
      });

      if (creatorUser) {
        const creatorBeansBefore = creatorUser.beans || 0;
        creatorUser.beans = creatorBeansBefore + coinAmount;
        creatorUser.charmExp = (creatorUser.charmExp || 0) + coinAmount;
        await creatorUser.save();
        creatorBeansAfter = creatorUser.beans;

        // Record wallet transaction for creator (gift_receive as beans)
        try {
          await WalletTransaction.create({
            userId: creatorUser._id,
            userNumericId: String(creatorUser.userId || ''),
            userName: creatorUser.fullName || creatorUser.username || 'Creator',
            walletType: 'bean',
            transactionType: 'gift_receive',
            title: `Received ${giftName || 'Gift'} (${coinAmount} Beans)`,
            amount: coinAmount,
            isPositive: true,
            balanceBefore: creatorBeansBefore,
            balanceAfter: creatorUser.beans,
            status: 'completed',
            referenceId: moment._id.toString(),
            metadata: {
              momentId: moment._id.toString(),
              giftId,
              giftName,
              giftIcon,
              senderId: senderUser._id.toString(),
              senderName: senderUser.username,
            },
          });
        } catch (txErr) {
          console.warn('Error recording creator gift transaction:', txErr);
        }
      }
    }

    // 5. Update Moment gifts count and coins
    moment.giftsCount = (moment.giftsCount || 0) + 1;
    moment.giftCoinsTotal = (moment.giftCoinsTotal || 0) + coinAmount;
    await moment.save();

    res.json({
      success: true,
      data: {
        giftsCount: moment.giftsCount,
        giftCoinsTotal: moment.giftCoinsTotal,
        senderCoins: senderUser.coins,
        creatorBeans: creatorBeansAfter,
        giftName,
        giftIcon,
        coins: coinAmount,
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
    const { platform } = req.body || {};
    const moment = await Moment.findById(id);

    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    const platformKey = (platform || 'copy').toString().toLowerCase();
    moment.sharesCount = (moment.sharesCount || 0) + 1;

    if (!moment.sharesBreakdown) {
      moment.sharesBreakdown = { whatsapp: 0, facebook: 0, telegram: 0, copy: 0 };
    }
    if (platformKey in moment.sharesBreakdown) {
      (moment.sharesBreakdown as any)[platformKey] =
        ((moment.sharesBreakdown as any)[platformKey] || 0) + 1;
    }

    await moment.save();

    res.json({
      success: true,
      data: {
        sharesCount: moment.sharesCount,
        sharesBreakdown: moment.sharesBreakdown,
        shareUrl: `https://winlive.app/moments/${moment._id}`,
        platform: platformKey,
      },
      message: `Moment shared via ${platformKey}! 🔗`,
    });
  } catch (error: any) {
    console.error('Error sharing moment:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleBookmarkMoment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { userId } = req.body || {};
    const currentUserId = (userId || (req as any).user?.id || (req as any).user?._id || '').toString();

    if (!currentUserId || currentUserId === 'guest') {
      res.status(401).json({ success: false, message: 'Authentication required to bookmark' });
      return;
    }

    const moment = await Moment.findById(id);
    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    if (!moment.savedBy) {
      moment.savedBy = [];
    }

    // Resolve user IDs to match _id, userId, or username
    const userIds = new Set<string>();
    userIds.add(currentUserId);
    try {
      const userDoc = await User.findOne({
        $or: [
          mongoose.Types.ObjectId.isValid(currentUserId) ? { _id: currentUserId } : null,
          { userId: !isNaN(Number(currentUserId)) ? Number(currentUserId) : -1 },
          { username: currentUserId },
        ].filter(Boolean) as any[],
      }).select('_id userId username');

      if (userDoc) {
        userIds.add(userDoc._id.toString());
        if (userDoc.userId) userIds.add(String(userDoc.userId));
        if (userDoc.username) userIds.add(userDoc.username);
      }
    } catch (_) {}

    const index = moment.savedBy.findIndex((s) => userIds.has(s));
    let isBookmarked = false;

    if (index > -1) {
      moment.savedBy.splice(index, 1);
      isBookmarked = false;
    } else {
      moment.savedBy.push(currentUserId);
      isBookmarked = true;
    }

    moment.bookmarksCount = moment.savedBy.length;
    await moment.save();

    res.json({
      success: true,
      data: {
        isBookmarked,
        bookmarksCount: moment.bookmarksCount,
        momentId: moment._id,
      },
      message: isBookmarked ? 'Moment saved to your bookmarks! 🔖' : 'Removed from bookmarks.',
    });
  } catch (error: any) {
    console.error('Error bookmarking moment:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Admin: Get all moments with pagination, filtering, search, and metrics
 * GET /api/content/posts/admin/all or GET /api/moments/admin/all
 */
export const getAllMomentsAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      page = 1,
      limit = 20,
      search,
      status,
      hashtag,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = req.query;

    const pageNum = Math.max(1, parseInt(page as string, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit as string, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    let filter: any = {};

    if (status && status !== 'all') {
      filter.status = status;
    }

    if (hashtag && hashtag !== 'all') {
      filter.hashtag = hashtag;
    }

    if (search && (search as string).trim().length > 0) {
      const regex = new RegExp((search as string).trim(), 'i');
      filter.$or = [
        { username: regex },
        { caption: regex },
        { hashtag: regex },
        { location: regex },
        { creatorId: regex },
      ];
    }

    const sortOptions: any = {};
    sortOptions[sortBy as string] = sortOrder === 'asc' ? 1 : -1;

    const [moments, total, totalAll, activeCount, hiddenCount, flaggedCount] = await Promise.all([
      Moment.find(filter).sort(sortOptions).skip(skip).limit(limitNum).lean(),
      Moment.countDocuments(filter),
      Moment.countDocuments({}),
      Moment.countDocuments({ status: 'active' }),
      Moment.countDocuments({ status: 'hidden' }),
      Moment.countDocuments({ status: 'flagged' }),
    ]);

    // Aggregate engagement stats across all moments
    const statsAgg = await Moment.aggregate([
      {
        $group: {
          _id: null,
          totalLikes: { $sum: '$likesCount' },
          totalComments: { $sum: '$commentsCount' },
          totalShares: { $sum: '$sharesCount' },
          totalGifts: { $sum: '$giftsCount' },
          totalCoins: { $sum: '$giftCoinsTotal' },
        },
      },
    ]);

    const engagement = statsAgg[0] || {
      totalLikes: 0,
      totalComments: 0,
      totalShares: 0,
      totalGifts: 0,
      totalCoins: 0,
    };

    // Calculate today's posts
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayPosts = await Moment.countDocuments({
      createdAt: { $gte: startOfToday },
    });

    // Enrich with live creator level and vip
    const creatorIds = Array.from(
      new Set(
        moments
          .map((m: any) => m.creatorId)
          .filter((id: any) => id && id !== 'guest' && id.toString().trim().length > 0)
      )
    );

    const userMap = new Map<string, any>();
    const vipMemberMap = new Map<string, any>();
    if (creatorIds.length > 0) {
      try {
        const objectIds = creatorIds.filter((id: any) => mongoose.Types.ObjectId.isValid(id));
        const numericIds = creatorIds.map((id: any) => Number(id)).filter((n: any) => !isNaN(n) && n > 0);
        const stringIds = creatorIds.map((id: any) => id.toString());

        const users = await User.find({
          $or: [
            objectIds.length > 0 ? { _id: { $in: objectIds } } : null,
            numericIds.length > 0 ? { userId: { $in: numericIds } } : null,
            { username: { $in: stringIds } },
          ].filter(Boolean) as any[],
        }).select('_id userId username fullName level vipStatus country avatar');

        users.forEach((u) => {
          userMap.set(u._id.toString(), u);
          if (u.userId) userMap.set(String(u.userId), u);
          if (u.username) userMap.set(u.username.toLowerCase(), u);
        });

        const now = new Date();
        const activeVipMembers = await VipMember.find({
          $or: [
            objectIds.length > 0 ? { userId: { $in: objectIds } } : null,
            numericIds.length > 0 ? { userNumericId: { $in: numericIds.map(String) } } : null,
            { userName: { $in: stringIds } },
          ].filter(Boolean) as any[],
          status: 'active',
          expiryDate: { $gte: now },
        }).sort({ expiryDate: -1 }).lean();

        activeVipMembers.forEach((vm) => {
          if (vm.userId) vipMemberMap.set(vm.userId.toString(), vm);
          if (vm.userNumericId) vipMemberMap.set(vm.userNumericId, vm);
          if (vm.userName) vipMemberMap.set(vm.userName.toLowerCase(), vm);
        });
      } catch (e) {
        console.warn('Error fetching admin moment creators:', e);
      }
    }

    const enrichedMoments = moments.map((m: any) => {
      const creatorIdStr = m.creatorId ? m.creatorId.toString() : '';
      const u = userMap.get(creatorIdStr) || (m.username ? userMap.get(m.username.toLowerCase()) : null);

      const dynamicBadge = u && typeof u.level === 'number'
        ? formatLevelString(u.level)
        : formatLevelString(m.badge || '1');

      const activeVip =
        vipMemberMap.get(creatorIdStr) ||
        (u?.userId ? vipMemberMap.get(String(u.userId)) : null) ||
        (m.username ? vipMemberMap.get(m.username.toLowerCase()) : null);

      let dynamicVip = '';
      if (activeVip && activeVip.packageName) {
        dynamicVip = formatVipString(activeVip.packageName);
      } else if (u && u.vipStatus && u.vipStatus.toLowerCase() !== 'none') {
        dynamicVip = formatVipString(u.vipStatus);
      }

      const profileName = u?.fullName?.trim() || u?.username?.trim() || m.username;

      return {
        ...m,
        badge: dynamicBadge,
        vip: dynamicVip,
        avatar: u?.avatar || m.avatar,
        username: profileName,
        profileName: profileName,
        fullName: u?.fullName || profileName,
        rawUsername: u?.username || m.username,
      };
    });

    res.json({
      success: true,
      data: enrichedMoments,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
      stats: {
        total: totalAll,
        active: activeCount,
        hidden: hiddenCount,
        flagged: flaggedCount,
        todayPosts,
        totalLikes: engagement.totalLikes,
        totalComments: engagement.totalComments,
        totalShares: engagement.totalShares,
        totalGifts: engagement.totalGifts,
        totalCoins: engagement.totalCoins,
      },
    });
  } catch (error: any) {
    console.error('Error in getAllMomentsAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Admin: Update moment moderation status or feature flag
 * PATCH /api/content/posts/:id/status
 */
export const updateMomentStatusAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { status, isFeatured } = req.body;

    const moment = await Moment.findById(id);
    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    if (status && ['active', 'hidden', 'flagged'].includes(status)) {
      moment.status = status;
    }

    if (typeof isFeatured === 'boolean') {
      moment.isFeatured = isFeatured;
    }

    await moment.save();

    res.json({
      success: true,
      data: moment,
      message: 'Moment updated successfully',
    });
  } catch (error: any) {
    console.error('Error in updateMomentStatusAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Admin: Delete a moment
 * DELETE /api/content/posts/:id
 */
export const deleteMomentAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const moment = await Moment.findByIdAndDelete(id);

    if (!moment) {
      res.status(404).json({ success: false, message: 'Moment not found' });
      return;
    }

    if (moment.hashtag) {
      await Hashtag.updateOne(
        { name: moment.hashtag, postsCount: { $gt: 0 } },
        { $inc: { postsCount: -1 } }
      ).catch(() => {});
    }

    res.json({
      success: true,
      message: 'Moment post deleted successfully 🗑️',
    });
  } catch (error: any) {
    console.error('Error in deleteMomentAdmin:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Public Web Preview & Smart Deep Link Redirect
 * GET /moments/:id or GET /api/moments/:id/preview
 * If app is installed -> opens WinLive app.
 * If app is NOT installed -> redirects automatically to Google Play Store!
 */
export const getMomentWebPreview = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.webq.winlive';

    if (!mongoose.isValidObjectId(id)) {
      res.status(404).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Moment Not Found | WinLive</title>
  <style>
    body { background: #0A0D14; color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; text-align: center; padding: 20px; }
    .btn { display: inline-block; padding: 14px 28px; background: linear-gradient(135deg, #FFB800, #FF6B00); color: #000; border-radius: 24px; font-weight: bold; text-decoration: none; margin-top: 20px; }
  </style>
</head>
<body>
  <h2>Moment Not Found 🔍</h2>
  <p style="color: #9E9E9E; margin-top: 8px;">This moment may have been removed or expired.</p>
  <a class="btn" href="${playStoreUrl}">Download WinLive on Google Play</a>
</body>
</html>`);
      return;
    }

    const moment = await Moment.findById(id);

    if (!moment) {
      res.status(404).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Moment Not Found | WinLive</title>
  <style>
    body { background: #0A0D14; color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; text-align: center; padding: 20px; }
    .btn { display: inline-block; padding: 14px 28px; background: linear-gradient(135deg, #FFB800, #FF6B00); color: #000; border-radius: 24px; font-weight: bold; text-decoration: none; margin-top: 20px; }
  </style>
</head>
<body>
  <h2>Moment Not Found 🔍</h2>
  <p style="color: #9E9E9E; margin-top: 8px;">This moment may have been removed or expired.</p>
  <a class="btn" href="${playStoreUrl}">Download WinLive on Google Play</a>
</body>
</html>`);
      return;
    }

    const creatorUser = await User.findById(moment.creatorId).select('fullName username avatar');
    const authorName = (creatorUser?.fullName || creatorUser?.username || moment.username || 'WinLive Creator').trim();
    const rawCaption = moment.caption || `Check out ${authorName}'s moment on WinLive!`;
    const escapedCaption = rawCaption.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const postImage = (moment.images && moment.images.length > 0)
      ? moment.images[0]
      : (moment.image || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600');

    const appIntentUrl = `intent://moments/${moment._id}#Intent;scheme=winlive;package=com.webq.winlive;S.browser_fallback_url=${encodeURIComponent(playStoreUrl)};end`;
    const deepLinkUrl = `winlive://moments/${moment._id}`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${authorName} on WinLive</title>

  <!-- OpenGraph Meta Tags for WhatsApp, Facebook, Telegram -->
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${authorName} on WinLive" />
  <meta property="og:description" content="${escapedCaption}" />
  <meta property="og:image" content="${postImage}" />
  <meta property="og:image:width" content="600" />
  <meta property="og:image:height" content="600" />
  <meta property="og:site_name" content="WinLive" />

  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${authorName} on WinLive" />
  <meta name="twitter:description" content="${escapedCaption}" />
  <meta name="twitter:image" content="${postImage}" />

  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
    body { background: #0A0D14; color: #FFFFFF; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
    .card { background: #161A26; border: 1px solid rgba(255,255,255,0.1); border-radius: 24px; max-width: 440px; width: 100%; overflow: hidden; box-shadow: 0 20px 50px rgba(0,0,0,0.7); }
    .header { padding: 16px 20px; display: flex; align-items: center; gap: 12px; border-bottom: 1px solid rgba(255,255,255,0.06); }
    .avatar { width: 46px; height: 46px; border-radius: 50%; object-fit: cover; border: 2px solid #FFB800; }
    .user-info { text-align: left; }
    .user-name { font-weight: 700; font-size: 15px; color: #FFFFFF; display: flex; align-items: center; gap: 6px; }
    .badge { background: #FFB800; color: #000; font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 6px; }
    .user-sub { font-size: 12px; color: #9E9E9E; margin-top: 2px; }
    .media-container { width: 100%; aspect-ratio: 1/1; background: #000; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    .media-img { width: 100%; height: 100%; object-fit: cover; }
    .caption-box { padding: 16px 20px; text-align: left; font-size: 14px; line-height: 1.5; color: #E0E0E0; }
    .actions { padding: 0 20px 24px; display: flex; flex-direction: column; gap: 12px; }
    .btn-open { background: linear-gradient(135deg, #FF9800, #FF5722); color: #FFFFFF; padding: 14px; border-radius: 14px; font-size: 15px; font-weight: bold; text-decoration: none; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 6px 20px rgba(255,107,0,0.4); }
    .btn-playstore { background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.15); color: #FFFFFF; padding: 13px; border-radius: 14px; font-size: 14px; font-weight: 600; text-decoration: none; display: flex; align-items: center; justify-content: center; gap: 8px; }
    .btn-playstore:hover { background: rgba(255,255,255,0.12); }
  </style>

  <script>
    // Smart app redirection
    window.addEventListener('DOMContentLoaded', () => {
      const isAndroid = /Android/i.test(navigator.userAgent);
      const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);

      if (isAndroid) {
        // Direct intent: launches WinLive if installed, else opens Google Play Store directly!
        window.location.href = "${appIntentUrl}";
      } else if (isIOS) {
        const start = Date.now();
        window.location.href = "${deepLinkUrl}";
        setTimeout(() => {
          if (Date.now() - start < 2500) {
            window.location.href = "${playStoreUrl}";
          }
        }, 1500);
      }
    });
  </script>
</head>
<body>
  <div class="card">
    <div class="header">
      <img class="avatar" src="${creatorUser?.avatar || moment.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200'}" alt="${authorName}" />
      <div class="user-info">
        <div class="user-name">${authorName} <span class="badge">WinLive</span></div>
        <div class="user-sub">Moment on WinLive</div>
      </div>
    </div>
    ${postImage ? '<div class="media-container"><img class="media-img" src="' + postImage + '" alt="Moment" /></div>' : ''}
    <div class="caption-box">
      ${escapedCaption}
    </div>
    <div class="actions">
      <a class="btn-open" href="${appIntentUrl}">
        🚀 Open in WinLive App
      </a>
      <a class="btn-playstore" href="${playStoreUrl}" target="_blank">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3.609 1.814L13.793 12 3.61 22.186c-.368-.382-.61-.95-.61-1.636V3.45c0-.686.242-1.254.61-1.636zM15.207 13.414l2.75 2.75-13.313 7.697 10.563-10.447zm0-2.828L4.644.139l13.313 7.697-2.75 2.75zm1.414 1.414l3.774 2.18c.954.551.954 1.455 0 2.006l-3.774 2.18-2.121-2.121 2.121-2.245z"/></svg>
        Download on Google Play
      </a>
    </div>
  </div>
</body>
</html>`);
  } catch (error: any) {
    console.error('Error in getMomentWebPreview:', error);
    res.status(500).send('Server Error');
  }
};


import { Request, Response } from 'express';
import { Message } from '../models/Message';
import { Conversation } from '../models/Conversation';
import { User } from '../models/User';
import { Room } from '../models/Room';

// Helper to get user's display VIP
const getVipLabel = (vipStatus?: string) => {
  if (!vipStatus || vipStatus === 'none') return null;
  return `VIP ${vipStatus.toUpperCase()}`;
};

const isValidObjectId = (id: any) => typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id);

function buildUserQueryOr(identifiers: (string | number | undefined | null)[]): any[] {
  const filtered = identifiers.filter(Boolean) as (string | number)[];
  const queryOr: any[] = [];
  const objectIds = filtered.filter((id): id is string => isValidObjectId(id));
  const numericIds = filtered
    .map((id) => (typeof id === 'number' ? id : Number(id)))
    .filter((n) => !isNaN(n));
  const usernames = filtered.map(String).filter((s) => s.trim().length > 0);

  if (objectIds.length > 0) {
    queryOr.push({ _id: { $in: objectIds } });
  }
  if (numericIds.length > 0) {
    queryOr.push({ userId: { $in: numericIds } });
  }
  if (usernames.length > 0) {
    queryOr.push({ username: { $in: usernames } });
  }
  return queryOr;
}

export const getHomeCounters = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = (req as Request & { user?: { id: string } }).user?.id;
    const user = id && isValidObjectId(id)
      ? await User.findById(id).select('coins userId username').lean()
      : null;
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }
    const identifiers = [String(user._id), user.userId?.toString(), user.username]
      .filter((value): value is string => Boolean(value));
    const conversations = await Conversation.find({ participants: { $in: identifiers } })
      .select('unreadCounts').lean();
    const unread = conversations.reduce((sum, conversation) => {
      const counts = conversation.unreadCounts as unknown as Map<string, number> | Record<string, number> | undefined;
      return sum + Math.max(0, ...identifiers.map((key) =>
        (counts instanceof Map ? counts.get(key) : counts?.[key]) ?? 0));
    }, 0);
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { coins: user.coins ?? 0, unread } });
  } catch (error) {
    console.error('Error fetching Home counters:', error);
    res.status(500).json({ success: false, message: 'Could not load Home counters' });
  }
};

export const getConversations = async (req: Request, res: Response): Promise<void> => {
  try {
    const rawUserId = (req.query.userId as string) || (req as any).user?.id || 'guest';
    
    // Resolve user identifiers (both _id and numeric userId)
    let userDoc: any = null;
    try {
      const userQuery = buildUserQueryOr([rawUserId]);
      if (userQuery.length > 0) {
        userDoc = await User.findOne({ $or: userQuery }).lean();
      }
    } catch (_) {}

    const userIdentifiers = Array.from(new Set([
      rawUserId,
      userDoc?._id?.toString(),
      userDoc?.userId !== undefined ? String(userDoc.userId) : null,
      userDoc?.username,
    ].filter(Boolean) as string[]));

    let conversations = await Conversation.find({
      $or: [
        { participants: { $in: userIdentifiers } },
        { type: 'system' },
        { type: 'group' },
      ],
    }).sort({ lastMessageTime: -1 });

    // If no conversations found, create standard default official channels & seed chats
    if (conversations.length === 0) {
      const systemConv = await Conversation.create({
        conversationId: `conv_system_${rawUserId}`,
        type: 'system',
        participants: [rawUserId, 'system'],
        participantDetails: [
          {
            userId: 'system',
            name: 'WinLive Official Team',
            avatar: '',
            isOfficial: true,
          },
        ],
        name: 'WinLive Official Team',
        avatar: '',
        lastMessage: '🎁 Claim your daily 10,000 Coins login bonus!',
        lastMessageType: 'system_card',
        lastMessageTime: new Date(),
        isOfficial: true,
        unreadCounts: { [rawUserId]: 1 },
      });

      await Message.create({
        conversationId: systemConv.conversationId,
        senderId: 'system',
        senderName: 'WinLive Official Team',
        senderAvatar: '',
        recipientId: rawUserId,
        recipientName: 'User',
        type: 'reward_card',
        text: '🎁 Claim your daily 10,000 Coins login bonus!',
        metadata: {
          title: 'Daily Login Reward',
          coins: '10,000',
          claimed: false,
        },
      });

      conversations = await Conversation.find({
        $or: [
          { participants: { $in: userIdentifiers } },
          { type: 'system' },
        ],
      }).sort({ lastMessageTime: -1 });
    }

    // Format conversations for mobile app
    // Extract all other participant IDs to fetch fresh user details
    const allOtherIds = new Set<string>();
    for (const c of conversations) {
      if (c.type === 'system') continue;
      for (const p of c.participants || []) {
        if (!userIdentifiers.includes(p) && p !== 'system') {
          allOtherIds.add(p);
        }
      }
      for (const p of c.participantDetails || []) {
        if (p.userId && !userIdentifiers.includes(p.userId) && p.userId !== 'system') {
          allOtherIds.add(p.userId);
        }
      }
    }

    const otherParticipantIds = Array.from(allOtherIds);
    let fetchedUsersMap: Record<string, any> = {};
    if (otherParticipantIds.length > 0) {
      try {
        const queryOr = buildUserQueryOr(otherParticipantIds);
        if (queryOr.length > 0) {
          const fetchedUsers = await User.find({ $or: queryOr }).lean();

          for (const u of fetchedUsers) {
            if (u._id) fetchedUsersMap[u._id.toString()] = u;
            if (u.userId !== undefined) fetchedUsersMap[String(u.userId)] = u;
            if (u.username) fetchedUsersMap[u.username] = u;
          }
        }
      } catch (err) {
        console.warn('Error fetching fresh participant users:', err);
      }
    }

    // Fetch active live rooms to detect if any chat partner is currently streaming live
    const activeRooms = await Room.find({ status: 'active' }).select('roomId host hostInfo').lean();
    const activeRoomMap = new Map<string, any>();
    for (const r of activeRooms) {
      if (r.host) activeRoomMap.set(r.host.toString(), r);
      if (r.hostInfo?.displayId) activeRoomMap.set(String(r.hostInfo.displayId), r);
    }

    const twentyMinsAgo = new Date(Date.now() - 20 * 60 * 1000);

    const formatted = conversations.map((c) => {
      // Find the other participant
      let targetUser: any = null;
      let otherId: string | null = null;

      // Check participants array first
      for (const p of c.participants || []) {
        if (!userIdentifiers.includes(p) && p !== 'system') {
          otherId = p;
          if (fetchedUsersMap[p]) {
            targetUser = fetchedUsersMap[p];
            break;
          }
        }
      }

      // Check participantDetails if not found yet
      const otherParticipant = (c.participantDetails || []).find((p: any) => !userIdentifiers.includes(p.userId)) || c.participantDetails?.[0];
      if (!targetUser && otherParticipant?.userId && fetchedUsersMap[otherParticipant.userId]) {
        targetUser = fetchedUsersMap[otherParticipant.userId];
      }
      if (!otherId && otherParticipant?.userId) {
        otherId = otherParticipant.userId;
      }

      const unread = userIdentifiers.reduce((max, uId) => {
        const u = (c.unreadCounts as any)?.get?.(uId) ?? (c.unreadCounts as any)?.[uId] ?? 0;
        return Math.max(max, u);
      }, 0);
      const clearedForCurrentUser = (c.clearedFor || []).some((id: string) =>
        userIdentifiers.includes(String(id))
      );

      let convName = c.name;
      if (c.type === 'system') {
        convName = c.name || 'WinLive Official Team';
      } else {
        const resolvedName = targetUser?.fullName || targetUser?.username || targetUser?.name;
        if (resolvedName) {
          convName = resolvedName;
        } else if (otherParticipant?.name && otherParticipant.name !== 'User' && otherParticipant.name !== 'Me') {
          convName = otherParticipant.name;
        } else if (c.name && c.name !== 'User' && c.name !== 'Direct Chat') {
          convName = c.name;
        } else if (targetUser?.userId) {
          convName = `User_${targetUser.userId}`;
        } else if (otherId && otherId !== 'recipient' && otherId !== 'user') {
          convName = `User_${otherId.substring(0, 6)}`;
        } else {
          convName = 'WinLive User';
        }
      }

      const targetRoom = targetUser
        ? (activeRoomMap.get(targetUser._id.toString()) ||
           (targetUser.userId !== undefined ? activeRoomMap.get(String(targetUser.userId)) : null))
        : null;
      const isTargetLive = !!targetRoom || targetUser?.hasActiveRoom === true;
      const targetRoomId = targetRoom?.roomId || targetUser?.activeRoomId || null;
      const isTargetOnline = isTargetLive || (targetUser?.lastActive && new Date(targetUser.lastActive) >= twentyMinsAgo);

      const convAvatar = c.type === 'system'
        ? 'assets/images/logo.png'
        : (targetUser?.avatar || otherParticipant?.avatar || c.avatar || '');

      return {
        id: c._id,
        conversationId: c.conversationId,
        type: c.type,
        name: convName,
        avatar: convAvatar,
        badge: targetUser ? `Lv.${targetUser.level || 1}` : (c.badge || otherParticipant?.badge || 'Lv.1'),
        vip: targetUser ? getVipLabel(targetUser.vipStatus) : (c.vip || otherParticipant?.vip),
        flag: targetUser ? (targetUser.country === 'Bangladesh' ? '🇧🇩' : '👑') : (c.flag || otherParticipant?.flag || '👑'),
        isOfficial: c.isOfficial || otherParticipant?.isOfficial || c.type === 'system',
        isOnline: c.type === 'system' ? true : !!isTargetOnline,
        isLive: isTargetLive,
        roomId: targetRoomId,
        lastMessage: clearedForCurrentUser ? '' : c.lastMessage,
        lastMessageType: c.lastMessageType,
        time: formatMessageTime(c.lastMessageTime),
        lastMessageTime: c.lastMessageTime,
        unreadCount: clearedForCurrentUser ? 0 : unread,
        recipientId: targetUser?._id?.toString() || (targetUser?.userId !== undefined ? String(targetUser.userId) : null) || otherId,
      };
    });

    res.json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error fetching conversations:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getOnlineFriendsAndStreamers = async (req: Request, res: Response): Promise<void> => {
  try {
    const rawUserId = (req.query.userId as string) || (req as any).user?.id || 'guest';

    let userDoc: any = null;
    try {
      const userQuery = buildUserQueryOr([rawUserId]);
      if (userQuery.length > 0) {
        userDoc = await User.findOne({ $or: userQuery }).lean();
      }
    } catch (_) {}

    const userIdentifiers = Array.from(new Set([
      rawUserId,
      userDoc?._id?.toString(),
      userDoc?.userId !== undefined ? String(userDoc.userId) : null,
      userDoc?.username,
    ].filter(Boolean) as string[]));

    const botItem = {
      id: 'system_bot',
      conversationId: `conv_system_${rawUserId}`,
      name: 'WinLive Official Team',
      avatar: 'assets/images/logo.png',
      isOfficial: true,
      isOnline: true,
      isLive: false,
      type: 'system',
    };

    // 1. Fetch user's friends (mutual following or followers/following list)
    const userFollowing: string[] = Array.isArray(userDoc?.followingList)
      ? userDoc.followingList.map(String)
      : [];
    const userFollowers: string[] = Array.isArray(userDoc?.followersList)
      ? userDoc.followersList.map(String)
      : [];

    const followerSet = new Set(userFollowers);
    const friendIds = new Set<string>();

    // Mutual followers are Friends
    for (const id of userFollowing) {
      if (followerSet.has(id)) {
        friendIds.add(id);
      }
    }

    // Also check if users in followingList follow back in DB
    if (userFollowing.length > 0) {
      const mutualUsers = await User.find({
        $or: buildUserQueryOr(userFollowing),
        followingList: { $in: userIdentifiers },
      })
        .select('_id userId username')
        .lean();

      for (const mu of mutualUsers) {
        friendIds.add(mu._id.toString());
        if (mu.userId !== undefined) friendIds.add(String(mu.userId));
      }
    }

    // Include following connections so user sees their followed friends
    for (const id of userFollowing) {
      friendIds.add(id);
    }

    // 2. Fetch users with 2-way messaging (user sent message to them AND received message from them)
    const userSentRecipients = await Message.distinct('recipientId', {
      senderId: { $in: userIdentifiers },
      type: { $ne: 'system_card' },
    });

    const userReceivedSenders = await Message.distinct('senderId', {
      recipientId: { $in: userIdentifiers },
      senderId: { $ne: 'system' },
      type: { $ne: 'system_card' },
    });

    const userSentSet = new Set(userSentRecipients.map(String));
    const twoWayChatUserIds = new Set<string>();
    for (const sender of userReceivedSenders) {
      const sStr = String(sender);
      if (userSentSet.has(sStr) && !userIdentifiers.includes(sStr)) {
        twoWayChatUserIds.add(sStr);
      }
    }

    // Also check direct conversations where both sides exchanged messages
    const directConvs = await Conversation.find({
      participants: { $in: userIdentifiers },
      type: 'direct',
    }).lean();

    for (const conv of directConvs) {
      const others = conv.participants.filter((p) => !userIdentifiers.includes(p));
      for (const otherId of others) {
        if (twoWayChatUserIds.has(otherId)) continue;
        const [sentByMe, sentByOther] = await Promise.all([
          Message.exists({
            conversationId: conv.conversationId,
            senderId: { $in: userIdentifiers },
          }),
          Message.exists({
            conversationId: conv.conversationId,
            senderId: { $nin: userIdentifiers },
          }),
        ]);
        if (sentByMe && sentByOther) {
          twoWayChatUserIds.add(otherId);
        }
      }
    }

    // 3. Strictly combine only Friends & 2-way message contacts
    const targetUserIds = Array.from(
      new Set([...Array.from(friendIds), ...Array.from(twoWayChatUserIds)])
    ).filter((id) => !userIdentifiers.includes(id));

    let users: any[] = [];
    if (targetUserIds.length > 0) {
      const targetQueryOr = buildUserQueryOr(targetUserIds);
      if (targetQueryOr.length > 0) {
        users = await User.find({
          $or: targetQueryOr,
          status: 'active',
        }).lean();
      }
    }

    // 4. Fetch active live streaming rooms to check if any of these friends/contacts are live
    const liveRooms = await Room.find({ status: 'active' }).lean();
    const liveRoomMap = new Map<string, any>();
    for (const room of liveRooms) {
      if (room.host) {
        liveRoomMap.set(room.host.toString(), room);
      }
      if (room.hostInfo?.displayId) {
        liveRoomMap.set(String(room.hostInfo.displayId), room);
      }
      if (room.roomId) {
        liveRoomMap.set(String(room.roomId), room);
      }
    }

    const twentyMinsAgo = new Date(Date.now() - 20 * 60 * 1000);
    const mappedList: any[] = [];
    const seenIds = new Set<string>();

    for (const u of users) {
      const uIdStr = u._id.toString();
      if (seenIds.has(uIdStr)) continue;
      seenIds.add(uIdStr);

      const room =
        liveRoomMap.get(uIdStr) ||
        (u.userId !== undefined ? liveRoomMap.get(String(u.userId)) : null);

      const isLive = !!room || u.hasActiveRoom === true;
      const roomId = room?.roomId || u.activeRoomId || null;
      const isOnline =
        isLive || (u.lastActive ? new Date(u.lastActive) >= twentyMinsAgo : true);

      mappedList.push({
        id: u._id,
        name: u.fullName || u.username || 'WinLive Friend',
        avatar: u.avatar || '',
        gender: u.gender || '',
        equippedFrame: u.equippedFrame || null,
        isLive,
        roomId: isLive ? (roomId || '1001') : null,
        isOnline,
        isOfficial: false,
        level: u.level || 1,
        vip: getVipLabel(u.vipStatus),
        country: u.country || 'Bangladesh',
        flag: u.country === 'Bangladesh' ? '🇧🇩' : '👑',
      });
    }

    // Sort: Live contacts first, then online contacts, then others
    mappedList.sort((a, b) => {
      if (a.isLive && !b.isLive) return -1;
      if (!a.isLive && b.isLive) return 1;
      if (a.isOnline && !b.isOnline) return -1;
      if (!a.isOnline && b.isOnline) return 1;
      return 0;
    });

    const onlineList = [botItem, ...mappedList];

    res.json({
      success: true,
      data: onlineList,
    });
  } catch (error: any) {
    console.error('Error fetching online friends:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMessages = async (req: Request, res: Response): Promise<void> => {
  try {
    const { conversationId } = req.params;
    const callerId = (req as any).user?.id || (req as any).user?._id;
    if (!callerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const caller = await User.findOne({ $or: buildUserQueryOr([String(callerId)]) })
      .select('_id userId username').lean();
    const callerIds = Array.from(new Set([
      String(callerId),
      caller?._id?.toString(),
      caller?.userId !== undefined ? String(caller.userId) : null,
      caller?.username,
    ].filter(Boolean) as string[]));
    const conversation = await Conversation.findOne({ conversationId }).select('participants').lean();
    let isParticipant = Array.isArray(conversation?.participants) &&
      conversation.participants.some((participant: string) => callerIds.includes(String(participant)));

    if (!isParticipant) {
      isParticipant = Boolean(await Message.exists({
        conversationId,
        $or: [
          { senderId: { $in: callerIds } },
          { recipientId: { $in: callerIds } },
        ],
      }));
    }
    if (!isParticipant) {
      res.status(403).json({ success: false, message: 'Not a participant of this conversation' });
      return;
    }

    const allMessages = await Message.find({ conversationId }).sort({ createdAt: 1 });
    let messages = allMessages.filter((message) =>
      !(message.hiddenFor || []).some((userId) => callerIds.includes(String(userId)))
    );

    if (allMessages.length === 0 && (conversationId.startsWith('conv_system') || conversationId.includes('official'))) {
      const welcome1 = await Message.create({
        conversationId,
        senderId: 'system',
        senderName: 'WinLive Official Team',
        senderAvatar:
          'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=200&auto=format&fit=crop&q=80',
        recipientId: 'user',
        recipientName: 'User',
        type: 'system_card',
        text: 'Welcome to the WinLive family! 🎉\nExplore vibrant voice party rooms, join thrilling PK battles, send luxury animated gifts, connect with top creators worldwide, and enjoy exclusive VIP perks.',
        metadata: {
          title: '👑 Welcome to WinLive Live Streaming!',
        },
      });

      const welcome2 = await Message.create({
        conversationId,
        senderId: 'system',
        senderName: 'WinLive Official Team',
        senderAvatar:
          'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=200&auto=format&fit=crop&q=80',
        recipientId: 'user',
        recipientName: 'User',
        type: 'reward_card',
        text: '🎁 Claim your daily 10,000 Coins login bonus!',
        metadata: {
          title: 'Daily Login Bonus',
          coins: '10,000',
          claimed: false,
        },
      });

      const welcome3 = await Message.create({
        conversationId,
        senderId: 'system',
        senderName: 'WinLive Official Team',
        senderAvatar:
          'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=200&auto=format&fit=crop&q=80',
        recipientId: 'user',
        recipientName: 'User',
        type: 'system_card',
        text: 'Official WinLive staff will never ask for your password, verification codes, or personal payment details. Maintain respectful communication in chat rooms for a safe and fun experience.',
        metadata: {
          title: '🛡️ Security & Safety Guidelines',
        },
      });

      messages = [welcome1, welcome2, welcome3];
    }

    const formatted = messages.map((m) => ({
      id: m._id,
      conversationId: m.conversationId,
      senderId: m.senderId,
      senderName: m.senderName,
      senderAvatar: m.senderAvatar,
      recipientId: m.recipientId,
      type: m.type,
      title: m.metadata?.title,
      coins: m.metadata?.coins,
      giftName: m.metadata?.giftName,
      giftIcon: m.metadata?.giftIcon,
      imageUrl: m.metadata?.imageUrl,
      audioUrl: m.metadata?.audioUrl,
      duration: m.metadata?.duration,
      text: m.text,
      metadata: m.metadata,
      time: formatMessageTime(m.createdAt),
      createdAt: m.createdAt,
      read: m.read,
      status: m.status || (m.read ? 'read' : 'sent'),
    }));

    res.json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error fetching messages:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const sendMessage = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      conversationId,
      senderId: bodySenderId,
      senderName,
      senderAvatar,
      recipientId,
      recipientName,
      recipientAvatar,
      type = 'text',
      text,
      metadata,
    } = req.body;

    const authUserId = (req as any).user?.id || (req as any).user?._id;
    const senderId = authUserId || bodySenderId;

    if (!conversationId || !senderId || !recipientId) {
      res.status(400).json({
        success: false,
        message: 'conversationId, senderId, and recipientId are required',
      });
      return;
    }

    // Find sender and recipient details in DB
    let senderUser: any = null;
    let recipientUser: any = null;
    try {
      const senderQuery = buildUserQueryOr([senderId]);
      if (senderQuery.length > 0) {
        senderUser = await User.findOne({ $or: senderQuery }).lean();
      }

      const recipientQuery = buildUserQueryOr([recipientId]);
      if (recipientQuery.length > 0) {
        recipientUser = await User.findOne({ $or: recipientQuery }).lean();
      }
    } catch (e) {
      console.warn('Could not find user details for conversation upsert:', e);
    }

    const resolvedSenderName = (senderName && senderName !== 'User' && senderName !== 'Me')
      ? senderName
      : (senderUser?.fullName || senderUser?.username || 'WinLive User');

    const resolvedRecipientName = (recipientName && recipientName !== 'User' && recipientName !== 'Recipient')
      ? recipientName
      : (recipientUser?.fullName || recipientUser?.username || 'WinLive User');

    if (type === 'gift') {
      const giftCoins = parseInt(String(metadata?.coins || '0').replace(/,/g, ''), 10) || 0;
      if (!senderUser || giftCoins <= 0) {
        res.status(400).json({ success: false, message: 'Valid sender and gift coin amount are required' });
        return;
      }
      // Atomic coin deduction so concurrent DM gifts cannot double-spend
      const deducted = await User.findOneAndUpdate(
        { _id: senderUser._id, coins: { $gte: giftCoins } },
        { $inc: { coins: -giftCoins, wealthExp: giftCoins } },
        { new: true }
      );
      if (!deducted) {
        res.status(400).json({
          success: false,
          message: 'Insufficient coins balance to send this gift',
        });
        return;
      }
      if (recipientUser) {
        await User.findByIdAndUpdate(recipientUser._id, { $inc: { beans: giftCoins, charmExp: giftCoins } });
      }
    }

    const newMessage = await Message.create({
      conversationId,
      senderId,
      senderName: resolvedSenderName,
      senderAvatar: senderAvatar || senderUser?.avatar || '',
      recipientId,
      recipientName: resolvedRecipientName,
      recipientAvatar: recipientAvatar || recipientUser?.avatar || '',
      type,
      text: text || '',
      metadata,
      read: false,
      status: 'sent',
    });

    let displayLastMsg = text || '';
    if (type === 'gift') {
      displayLastMsg = `🎁 Sent ${metadata?.giftName || 'Gift'} (${metadata?.coins || 0} Coins)`;
    } else if (type === 'image') {
      displayLastMsg = '📷 Photo';
    } else if (type === 'voice') {
      displayLastMsg = `🎵 Voice Message (${metadata?.duration || '0:15'})`;
    }

    const sId = senderUser?._id?.toString() || senderId;
    const rId = recipientUser?._id?.toString() || recipientId;
    const participantsList = Array.from(new Set([
      sId,
      rId,
      senderId,
      recipientId,
      senderUser?.userId ? String(senderUser.userId) : null,
      recipientUser?.userId ? String(recipientUser.userId) : null,
    ].filter(Boolean) as string[]));

    const participantDetails = [
      {
        userId: sId,
        name: resolvedSenderName,
        avatar: senderAvatar || senderUser?.avatar || '',
        badge: `Lv.${senderUser?.level || 1}`,
        vip: getVipLabel(senderUser?.vipStatus),
        flag: senderUser?.country === 'Bangladesh' ? '🇧🇩' : '🌍',
        isOfficial: false,
      },
      {
        userId: rId,
        name: resolvedRecipientName,
        avatar: recipientAvatar || recipientUser?.avatar || '',
        badge: `Lv.${recipientUser?.level || 1}`,
        vip: getVipLabel(recipientUser?.vipStatus),
        flag: recipientUser?.country === 'Bangladesh' ? '🇧🇩' : '🌍',
        isOfficial: false,
      },
    ];

    // Update or create conversation
    await Conversation.findOneAndUpdate(
      { conversationId },
      {
        $set: {
          type: 'direct',
          participants: participantsList,
          participantDetails: participantDetails,
          lastMessage: displayLastMsg,
          lastMessageType: type,
          lastMessageTime: new Date(),
        },
        $inc: {
          [`unreadCounts.${rId}`]: 1,
          [`unreadCounts.${recipientId}`]: 1,
        },
        $pull: { clearedFor: { $in: participantsList } },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const formattedPayload = {
      id: newMessage._id,
      conversationId: newMessage.conversationId,
      senderId: newMessage.senderId,
      senderName: newMessage.senderName,
      senderAvatar: newMessage.senderAvatar,
      recipientId: newMessage.recipientId,
      type: newMessage.type,
      text: newMessage.text,
      metadata: newMessage.metadata,
      giftName: newMessage.metadata?.giftName,
      giftIcon: newMessage.metadata?.giftIcon,
      coins: newMessage.metadata?.coins,
      imageUrl: newMessage.metadata?.imageUrl,
      audioUrl: newMessage.metadata?.audioUrl,
      duration: newMessage.metadata?.duration,
      time: formatMessageTime(newMessage.createdAt),
      createdAt: newMessage.createdAt,
      read: newMessage.read,
      status: newMessage.status || 'sent',
    };

    // Real-time socket broadcast to both participants
    try {
      const socketService = (global as any).socketService;
      if (socketService) {
        socketService.emitDirectMessage(conversationId, formattedPayload);
      }
      req.app.get('socketService')?.emitHomeCountersChanged(String(rId));
    } catch (sockErr) {
      console.warn('Socket broadcast error for direct message:', sockErr);
    }

    res.status(201).json({
      success: true,
      data: formattedPayload,
    });
  } catch (error: any) {
    console.error('Error sending message:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const markAsRead = async (req: Request, res: Response): Promise<void> => {
  try {
    const { conversationId } = req.params;
    const { userId } = req.body;

    if (userId) {
      await Conversation.findOneAndUpdate(
        { conversationId },
        {
          $set: {
            [`unreadCounts.${userId}`]: 0,
          },
        }
      );

      await Message.updateMany(
        { conversationId, recipientId: userId, read: false },
        { $set: { read: true, status: 'read' } }
      );

      try {
        const socketService = (global as any).socketService;
        if (socketService) {
          socketService.emitMessageRead(conversationId, {
            conversationId,
            readerId: userId,
            timestamp: new Date(),
          });
        }
      } catch (sockErr) {
        console.warn('Socket broadcast error for mark-as-read:', sockErr);
      }
    }

    res.json({
      success: true,
      message: 'Marked as read',
    });
  } catch (error: any) {
    console.error('Error marking as read:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const markAllAsRead = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id || req.body?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const user = await User.findOne({ $or: buildUserQueryOr([String(userId)]) }).select('_id userId username').lean();
    const idCandidates = Array.from(
      new Set(
        [
          String(userId),
          user?._id?.toString(),
          user?.userId ? String(user.userId) : null,
          user?.username,
        ].filter(Boolean) as string[]
      )
    );

    const setZero: Record<string, number> = {};
    for (const id of idCandidates) {
      setZero[`unreadCounts.${id}`] = 0;
    }

    await Conversation.updateMany(
      { participants: { $in: idCandidates } },
      { $set: setZero }
    );

    await Message.updateMany(
      { recipientId: { $in: idCandidates }, read: false },
      { $set: { read: true, status: 'read' } }
    );

    res.json({ success: true, message: 'All conversations marked as read' });
  } catch (error: any) {
    console.error('Error marking all messages as read:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const clearChat = async (req: Request, res: Response): Promise<void> => {
  try {
    const { conversationId } = req.params;
    const callerId = (req as any).user?.id || (req as any).user?._id;
    if (!callerId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    const caller = await User.findOne({ $or: buildUserQueryOr([String(callerId)]) })
      .select('_id userId username').lean();
    const callerIds = Array.from(new Set([
      String(callerId),
      caller?._id?.toString(),
      caller?.userId !== undefined ? String(caller.userId) : null,
      caller?.username,
    ].filter(Boolean) as string[]));
    const conversation = await Conversation.findOne({ conversationId }).select('participants').lean();
    let isParticipant = Array.isArray(conversation?.participants) &&
      conversation.participants.some((participant: string) => callerIds.includes(String(participant)));
    if (!isParticipant) {
      isParticipant = Boolean(await Message.exists({
        conversationId,
        $or: [
          { senderId: { $in: callerIds } },
          { recipientId: { $in: callerIds } },
        ],
      }));
    }
    if (!isParticipant) {
      res.status(403).json({ success: false, message: 'Not a participant of this conversation' });
      return;
    }

    await Message.updateMany(
      { conversationId, hiddenFor: { $nin: callerIds } },
      { $addToSet: { hiddenFor: { $each: callerIds } } },
    );
    await Conversation.findOneAndUpdate(
      { conversationId },
      {
        $addToSet: { clearedFor: { $each: callerIds } },
        $set: Object.fromEntries(callerIds.map((id) => [`unreadCounts.${id}`, 0])),
      },
    );
    res.json({
      success: true,
      message: 'Chat history cleared for this user',
    });
  } catch (error: any) {
    console.error('Error clearing chat:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleMuteConversation = async (req: Request, res: Response): Promise<void> => {
  try {
    const { conversationId } = req.params;
    const userId = (req.body.userId as string) || (req as any).user?.id || 'guest';

    let conv = await Conversation.findOne({ conversationId });
    if (!conv) {
      conv = await Conversation.create({
        conversationId,
        type: 'direct',
        participants: [userId],
        participantDetails: [],
        lastMessage: '',
        lastMessageType: 'text',
        mutedBy: [userId],
      });
      res.json({
        success: true,
        message: 'Notifications muted',
        data: { isMuted: true },
      });
      return;
    }

    const mutedList: string[] = Array.isArray(conv.mutedBy) ? conv.mutedBy : [];
    const isCurrentlyMuted = mutedList.includes(userId);
    let newMuted = false;

    if (isCurrentlyMuted) {
      conv.mutedBy = mutedList.filter((id) => id !== userId);
      newMuted = false;
    } else {
      conv.mutedBy = [...mutedList, userId];
      newMuted = true;
    }

    await conv.save();

    res.json({
      success: true,
      message: newMuted ? 'Notifications muted' : 'Notifications unmuted',
      data: { isMuted: newMuted },
    });
  } catch (error: any) {
    console.error('Error toggling mute status:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getConversationStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { conversationId } = req.params;
    const userId = (req.query.userId as string) || (req as any).user?.id || 'guest';

    const conv = await Conversation.findOne({ conversationId }).lean();
    const mutedList: string[] = Array.isArray(conv?.mutedBy) ? conv.mutedBy : [];
    const isMuted = mutedList.includes(userId);

    res.json({
      success: true,
      data: { isMuted },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

function formatMessageTime(date: Date): string {
  if (!date) return 'Just now';
  const d = new Date(date);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMinutes = Math.floor(diffMs / (1000 * 60));

  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const formattedHours = hours % 12 === 0 ? 12 : hours % 12;

  if (diffMs < 24 * 60 * 60 * 1000 && d.getDate() === now.getDate()) {
    return `${formattedHours}:${minutes} ${ampm}`;
  }

  const daysDiff = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (daysDiff === 1) return 'Yesterday';
  if (daysDiff < 7) return `${daysDiff} days ago`;

  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
}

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

      const convAvatar = c.type === 'system'
        ? (c.avatar || '')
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
        isOnline: true,
        lastMessage: c.lastMessage,
        lastMessageType: c.lastMessageType,
        time: formatMessageTime(c.lastMessageTime),
        lastMessageTime: c.lastMessageTime,
        unreadCount: unread,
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
      avatar: '',
      isOfficial: true,
      isOnline: true,
      isLive: false,
      type: 'system',
    };

    // Find direct conversations current user has participated in
    const userConvs = await Conversation.find({
      participants: { $in: userIdentifiers },
      type: 'direct',
    });

    const chattedUserIds: string[] = [];
    for (const conv of userConvs) {
      for (const p of conv.participants) {
        if (!userIdentifiers.includes(p) && !chattedUserIds.includes(p)) {
          chattedUserIds.push(p);
        }
      }
    }

    if (chattedUserIds.length === 0) {
      res.json({
        success: true,
        data: [botItem],
      });
      return;
    }

    // Get live rooms
    const liveRooms = await Room.find({ status: 'active' }).limit(10);
    const liveHostIds = new Set(liveRooms.map((r) => r.host?.toString()));

    // Get only users with whom the current user has chats
    const chattedQueryOr = buildUserQueryOr(chattedUserIds);
    let users: any[] = [];
    if (chattedQueryOr.length > 0) {
      users = await User.find({
        $or: chattedQueryOr,
        status: 'active',
      }).lean();
    }

    const onlineList = [
      botItem,
      ...users.map((u) => {
        const isLive = liveHostIds.has(u._id.toString());
        const room = liveRooms.find((r) => r.host?.toString() === u._id.toString());

        return {
          id: u._id,
          name: u.fullName || u.username,
          avatar: u.avatar || '',
          isLive,
          roomId: room?.roomId,
          isOnline: true,
          level: u.level || 1,
          vip: getVipLabel(u.vipStatus),
          country: u.country || 'Bangladesh',
          flag: u.country === 'Bangladesh' ? '🇧🇩' : '👑',
        };
      }),
    ];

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
    let messages = await Message.find({ conversationId }).sort({ createdAt: 1 });

    if (messages.length === 0 && (conversationId.startsWith('conv_system') || conversationId.includes('official'))) {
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
      text: m.text,
      metadata: m.metadata,
      time: formatMessageTime(m.createdAt),
      createdAt: m.createdAt,
      read: m.read,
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
      senderId,
      senderName,
      senderAvatar,
      recipientId,
      recipientName,
      recipientAvatar,
      type = 'text',
      text,
      metadata,
    } = req.body;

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
    });

    let displayLastMsg = text || '';
    if (type === 'gift') {
      displayLastMsg = `🎁 Sent ${metadata?.giftName || 'Gift'} (${metadata?.coins || 0} Coins)`;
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
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({
      success: true,
      data: {
        id: newMessage._id,
        conversationId: newMessage.conversationId,
        senderId: newMessage.senderId,
        senderName: newMessage.senderName,
        senderAvatar: newMessage.senderAvatar,
        recipientId: newMessage.recipientId,
        type: newMessage.type,
        text: newMessage.text,
        metadata: newMessage.metadata,
        time: formatMessageTime(newMessage.createdAt),
        createdAt: newMessage.createdAt,
        read: newMessage.read,
      },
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
        { $set: { read: true } }
      );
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

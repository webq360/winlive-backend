import { Server as HTTPServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import mongoose from 'mongoose';
import { Room } from '../models/Room';
import { User } from '../models/User';
import { CommissionService } from './commissionService';
import { verifyAccessToken } from '../utils/jwt';
import { RtcTokenBuilder, RtcRole } from 'agora-token';

// Store active socket connections
const userSockets = new Map<string, string>(); // userId -> socketId
const roomSockets = new Map<string, Set<string>>(); // roomId -> Set of socketIds
const broadcasterSockets = new Map<string, string>(); // roomId -> broadcaster socketId
const userRoomState = new Map<string, 'joined' | 'left'>(); // roomId_userId -> 'joined' | 'left'
const roomActiveViewers = new Map<string, Map<string, any>>(); // roomId -> Map<userId/socketId, viewerData>
const activePkSessions = new Map<string, any>(); // pkId -> { pkId, hostA, hostB, durationSeconds, startedAt }
const pkRandomQueue = new Map<string, any>(); // userId -> { userId, roomId, name, avatar, frameUrl, agoraUid, durationSeconds, socketId }

const buildPkToken = (channelName: string, uid: number): string => {
  const appId = process.env.AGORA_APP_ID || '';
  const appCertificate = process.env.AGORA_APP_CERTIFICATE || '';
  if (!appId || !appCertificate || !channelName) return '';
  try {
    const privilegeExpiredTs = Math.floor(Date.now() / 1000) + 3600;
    return RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      channelName,
      uid,
      RtcRole.PUBLISHER,
      privilegeExpiredTs,
      privilegeExpiredTs
    );
  } catch {
    return '';
  }
};

export class SocketService {
  private io: SocketIOServer;

  /**
   * Get active viewers in memory for a given room
   */
  public getRoomActiveViewers(roomId: string): any[] {
    const viewersMap = roomActiveViewers.get(roomId);
    if (!viewersMap) return [];
    return Array.from(viewersMap.values());
  }

  constructor(server: HTTPServer) {
    const allowedOrigins: (string | RegExp)[] = [
      'https://winlive-admin.vercel.app',
      'https://winlive-backend.vercel.app',
      process.env.ADMIN_DASHBOARD_URL || 'http://localhost:3000',
      process.env.MOBILE_APP_URL || 'http://localhost:8081',
      'http://localhost:3000',
      'http://localhost:5000',
      ...(process.env.NODE_ENV !== 'production'
        ? [/^http:\/\/192\.168\.\d+\.\d+:\d+$/, /^http:\/\/10\.0\.2\.\d+:\d+$/, /^http:\/\/localhost:\d+$/]
        : []),
    ];

    this.io = new SocketIOServer(server, {
      cors: {
        origin: (origin: any, callback: any) => {
          // Native mobile apps omit Origin header; web clients must match allowlist
          if (!origin) return callback(null, true);
          const allowed = allowedOrigins.some((pattern) =>
            pattern instanceof RegExp ? pattern.test(origin) : pattern === origin
          );
          return callback(allowed ? null : new Error('Origin not allowed by CORS'), allowed);
        },
        credentials: true,
      },
      transports: ['websocket', 'polling'],
      allowEIO3: true,
    });

    // Setup middleware
    this.setupMiddleware();
    
    // Setup connection handlers
    this.setupConnections();
  }

  private setupMiddleware() {
    // Authentication middleware (tags verified JWT sockets; guests remain unprivileged)
    this.io.use(async (socket, next) => {
      const token = socket.handshake.auth?.token;

      if (token && typeof token === 'string') {
        try {
          const decoded: any = verifyAccessToken(token);
          const resolvedId = String(decoded.id || decoded.userId || decoded._id || '');
          if (resolvedId) {
            socket.data.isAuthenticated = true;
            socket.data.role = decoded.role || 'user';
            socket.data.userId = resolvedId;
            // Enrich display name from DB if available
            const userDoc = await User.findById(resolvedId).select('username fullName userId').lean().catch(() => null);
            socket.data.userName =
              userDoc?.fullName ||
              userDoc?.username ||
              decoded.username ||
              decoded.name ||
              'User';
            socket.data.numericUserId = userDoc?.userId ? String(userDoc.userId) : undefined;
            return next();
          }
        } catch (error) {
          console.warn('Socket token verification failed:', error);
        }
      }

      // Unauthenticated / read-only fallback (cannot send gifts, DMs, or host/admin commands)
      socket.data.isAuthenticated = false;
      socket.data.role = 'guest';
      socket.data.userId = `guest_${socket.id.substring(0, 8)}`;
      socket.data.userName = 'Guest User';
      next();
    });
  }

  private setupConnections() {
    this.io.on('connection', (socket: Socket) => {
      const userId = socket.data.userId;
      const userName = socket.data.userName;

      console.log(`📱 User connected: ${userName} (${userId}) - Socket: ${socket.id}`);
      
      // Store socket mapping
      userSockets.set(userId, socket.id);

      // Join room handler (supports string roomId or object payload, both 'join-room' and 'room-join')
      const handleJoinRoom = async (data: any) => {
        const roomId = typeof data === 'string' ? data : data?.roomId;
        if (!roomId) return;

        // Authenticated sockets bind only their verified user IDs; prevent spoofing another user's or host's socket
        const effectiveUserId = socket.data.isAuthenticated ? String(socket.data.userId) : String(userId);
        const effectiveUserName = socket.data.isAuthenticated ? userName : (data?.userName || userName);

        if (effectiveUserId) {
          userSockets.set(effectiveUserId, socket.id);
        }
        if (socket.data.isAuthenticated && socket.data.numericUserId) {
          userSockets.set(String(socket.data.numericUserId), socket.id);
        }
        if (data?.isBroadcaster && socket.data.isAuthenticated) {
          try {
            const roomDoc = await Room.findOne({ roomId }).select('owner host');
            const isVerifiedHost =
              roomDoc &&
              (String(roomDoc.owner) === effectiveUserId || String(roomDoc.host) === effectiveUserId);
            if (isVerifiedHost) {
              broadcasterSockets.set(roomId, socket.id);
              if (roomDoc?.owner) userSockets.set(String(roomDoc.owner), socket.id);
              if (roomDoc?.host) userSockets.set(String(roomDoc.host), socket.id);
            }
          } catch (_) {}
        }

        socket.join(roomId);
        
        if (!roomSockets.has(roomId)) {
          roomSockets.set(roomId, new Set());
        }
        roomSockets.get(roomId)?.add(socket.id);

        const currentViewerCount = roomSockets.get(roomId)?.size || 1;
        const effectiveAvatar = data?.avatar || data?.userAvatar || null;

        socket.data.effectiveUserId = effectiveUserId;
        socket.data.effectiveUserName = effectiveUserName;
        socket.data.effectiveAvatar = effectiveAvatar;
        socket.data.currentRoomId = roomId;

        // Register in active viewers map
        if (!roomActiveViewers.has(roomId)) {
          roomActiveViewers.set(roomId, new Map());
        }

        // Sync active PK session to late-joining viewers/sockets
        for (const session of activePkSessions.values()) {
          if (session?.hostA?.roomId === roomId || session?.hostB?.roomId === roomId) {
            socket.emit('pk-session-started', session);
            break;
          }
        }
        const viewerKey = String(effectiveUserId || socket.id);
        roomActiveViewers.get(roomId)?.set(viewerKey, {
          userId: effectiveUserId || viewerKey,
          userName: effectiveUserName,
          avatar: effectiveAvatar,
          socketId: socket.id,
          joinedAt: new Date(),
        });

        // Sync MongoDB room.viewers & viewerCount
        if (effectiveUserId) {
          Room.updateOne(
            { roomId },
            {
              $addToSet: { viewers: String(effectiveUserId) },
              $set: { viewerCount: currentViewerCount },
            }
          ).catch((e) => console.error('Error updating room.viewers on join:', e));
        }

        console.log(`✅ User ${effectiveUserName} (${effectiveUserId}) joined room ${roomId}. Viewers: ${currentViewerCount}`);
        
        // Notify others in room
        this.io.to(roomId).emit('user-joined', {
          userId: effectiveUserId,
          userName: effectiveUserName,
          avatar: effectiveAvatar,
          roomId,
          viewerCount: currentViewerCount,
          timestamp: new Date(),
        });

        // Broadcast updated viewer count
        this.io.to(roomId).emit('viewer-count-updated', {
          roomId,
          viewerCount: currentViewerCount,
        });

        const stateKey = `${roomId}_${effectiveUserId || effectiveUserName}`;
        const lastState = userRoomState.get(stateKey);

        // Emit join if user was not in 'joined' state
        if (lastState !== 'joined') {
          userRoomState.set(stateKey, 'joined');

          const joinMsg = {
            id: `join-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            user: effectiveUserName,
            userId: effectiveUserId,
            avatar: effectiveAvatar,
            userAvatar: effectiveAvatar,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            text: 'joined the room 🎉',
            type: 'join',
            messageType: 'system',
            createdAt: new Date(),
          };

          this.io.to(roomId).emit('system-message', {
            ...joinMsg,
            roomId,
            userName: effectiveUserName,
            avatar: effectiveAvatar,
            userAvatar: effectiveAvatar,
            viewerCount: currentViewerCount,
            timestamp: new Date(),
          });

          Room.updateOne(
            { roomId },
            {
              $push: {
                messages: {
                  $each: [joinMsg],
                  $slice: -100,
                },
              },
            }
          ).catch((err) => console.error('Error persisting join message:', err));
        }
      };

      socket.on('join-room', handleJoinRoom);

      // Leave room handler (supports string roomId or object payload, both 'leave-room' and 'room-leave')
      const handleLeaveRoom = (data: any) => {
        const roomId = typeof data === 'string' ? data : data?.roomId;
        if (!roomId) return;

        const effectiveUserId = data?.userId || userId;
        const effectiveUserName = data?.userName || userName;
        const effectiveAvatar = data?.avatar || data?.userAvatar || null;

        socket.leave(roomId);
        roomSockets.get(roomId)?.delete(socket.id);

        // Remove from active viewers map
        if (roomActiveViewers.has(roomId)) {
          const viewerKey = String(effectiveUserId || socket.id);
          roomActiveViewers.get(roomId)?.delete(viewerKey);
          if (roomActiveViewers.get(roomId)?.size === 0) {
            roomActiveViewers.delete(roomId);
          }
        }

        if (broadcasterSockets.get(roomId) === socket.id) {
          broadcasterSockets.delete(roomId);
          Room.updateOne(
            { roomId },
            {
              $set: {
                isLive: false,
                status: 'ended',
                endedAt: new Date(),
                viewers: [],
                viewerCount: 0,
              },
            }
          ).catch((e) => console.error('Error auto-ending room on broadcaster leave:', e));

          this.io.to(roomId).emit('stream-ended', {
            roomId,
            timestamp: new Date(),
          });
          this.io.emit('live-stream-ended', {
            roomId,
            timestamp: new Date(),
          });
        }

        // Delegate to centralized single-source-of-truth leave handler
        this.handleUserLeave(roomId, effectiveUserId, effectiveUserName, effectiveAvatar);
      };

      socket.on('leave-room', handleLeaveRoom);

      // Real-time Chat Messages (handles send-chat-message, chat-message, send-message)
      const handleChatMessage = async (data: any) => {
        try {
          const roomId = typeof data === 'object' ? data?.roomId : null;
          const message = typeof data === 'object' ? (data?.message || data?.text) : null;
          if (!roomId || !message) {
            console.warn(`⚠️ [Socket] Received invalid chat payload:`, data);
            return;
          }

          const msgId = data?.id || `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
          const effectiveUser = data?.userName || data?.user || userName || 'User';
          const effectiveId = data?.userId || userId;
          const msgText = String(message).trim();
          const nowIso = new Date().toISOString();

          const chatPayload = {
            id: msgId,
            roomId,
            userId: effectiveId,
            userName: effectiveUser,
            user: effectiveUser,
            avatar: data?.avatar || null,
            avatarFrame: data?.avatarFrame || null,
            gender: data?.gender || null,
            message: msgText,
            text: msgText,
            type: 'public',
            messageType: 'public',
            isVerified: data?.isVerified === true,
            userType: data?.userType || data?.userRole || data?.badge || null,
            userRole: data?.userRole || data?.userType || null,
            badge: data?.badge || null,
            badgeType: data?.badgeType || 'star',
            time: nowIso,
            timestamp: nowIso,
          };

          this.io.to(roomId).emit('chat-message', chatPayload);
          console.log(`💬 [Room ${roomId}] ${chatPayload.userName} (${chatPayload.userId}): ${chatPayload.message}`);

          // Persist message to Room if exists
          await Room.updateOne(
            { roomId },
            {
              $push: {
                messages: {
                  $each: [{
                    id: msgId,
                    user: chatPayload.userName,
                    userId: chatPayload.userId,
                    avatar: chatPayload.avatar,
                    isVerified: chatPayload.isVerified,
                    userType: chatPayload.userType,
                    userRole: chatPayload.userRole,
                    badge: chatPayload.badge,
                    badgeType: chatPayload.badgeType,
                    time: nowIso,
                    text: msgText,
                    type: 'public',
                    messageType: 'public',
                    createdAt: new Date(),
                  }],
                  $slice: -100,
                },
              },
            }
          );
        } catch (err) {
          console.error('Error handling chat message:', err);
        }
      };

      socket.on('send-chat-message', handleChatMessage);

      // Real-time Virtual Gifts (Strict JWT + coin check & atomic deduction — zero guest bypass)
      socket.on('send-gift', async (data: any) => {
        const roomId = data?.roomId;
        if (!roomId) return;

        if (!socket.data.isAuthenticated || !socket.data.userId) {
          socket.emit('gift-error', {
            code: 'UNAUTHORIZED',
            message: 'Authentication required to send gifts',
          });
          return;
        }

        const effectiveSenderId = String(socket.data.userId);
        const count = Math.max(1, parseInt(data?.count || data?.quantity || 1, 10) || 1);
        const unitCoins = Math.max(1, parseInt(data?.coins, 10) || 10);
        const totalCoins = unitCoins * count;

        try {
          const sender = await User.findOneAndUpdate(
            {
              _id: mongoose.Types.ObjectId.isValid(effectiveSenderId) ? effectiveSenderId : undefined,
              coins: { $gte: totalCoins },
            },
            { $inc: { coins: -totalCoins, wealthExp: totalCoins } },
            { new: true }
          );

          if (!sender) {
            socket.emit('gift-error', {
              code: 'INSUFFICIENT_COINS',
              message: 'Insufficient coins to send this gift',
              requiredCoins: totalCoins,
            });
            return;
          }

          // Sync updated coin balance back to sender
          socket.emit('balance-updated', { coins: sender.coins });

          const giftIdMsg = data?.id || data?.clientMessageId || `gift-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
          const giftPayload = {
            id: giftIdMsg,
            clientMessageId: data?.clientMessageId,
            roomId,
            senderId: effectiveSenderId,
            senderName: data?.senderName || data?.userName || userName,
            senderAvatar: data?.senderAvatar || data?.avatar || null,
            giftId: data?.giftId || 'gift',
            giftName: data?.giftName || 'Gift',
            giftImage: data?.giftImage || data?.image || null,
            fileType: data?.fileType || 'image',
            animationUrl: data?.animationUrl || null,
            icon: data?.icon || '🎁',
            soundUrl: data?.soundUrl || '',
            duration: Math.max(1, Math.min(60, Number(data?.duration) || 5)),
            recipientId: data?.recipientId || data?.receiverId || null,
            recipientName: data?.recipientName || null,
            targetSeatIndices: Array.isArray(data?.targetSeatIndices) ? data.targetSeatIndices : [],
            coins: unitCoins,
            count: count,
            quantity: count,
            timestamp: new Date(),
          };

          this.io.to(roomId).emit('gift-sent', giftPayload);
          console.log(`🎁 [Room ${roomId}] Gift ${giftPayload.giftName} sent by ${giftPayload.senderName} (${totalCoins} coins)`);

          // Automatically distribute real-time commissions across Host -> Agency -> BD -> BDM
          const targetHostId = data?.receiverId || data?.hostId;
          if (targetHostId) {
            CommissionService.distributeGiftCommission(
              targetHostId,
              totalCoins,
              `Gift: ${giftPayload.giftName} x${giftPayload.count} in Room ${roomId}`
            );
          } else {
            Room.findOne({ roomId }).select('host').then((r) => {
              if (r?.host) {
                CommissionService.distributeGiftCommission(
                  r.host,
                  totalCoins,
                  `Gift: ${giftPayload.giftName} x${giftPayload.count} in Room ${roomId}`
                );
              }
            }).catch((err) => console.error('Failed to resolve room host for commission:', err));
          }
        } catch (err) {
          console.error('Error handling socket gift transaction:', err);
          socket.emit('gift-error', { message: 'Failed to process gift transaction' });
        }
      });

      // Broadcaster End Stream Event (Host/Owner/Admin only)
      socket.on('end-stream', async (data: any) => {
        const roomId = typeof data === 'string' ? data : data?.roomId;
        if (!roomId || !socket.data.isAuthenticated) return;

        try {
          const roomDoc = await Room.findOne({ roomId }).select('owner host');
          const callerId = String(socket.data.userId || '');
          const isHostOrAdmin =
            socket.data.role === 'admin' ||
            socket.data.role === 'superadmin' ||
            (roomDoc && (String(roomDoc.owner) === callerId || String(roomDoc.host) === callerId));
          if (!isHostOrAdmin) return;

          broadcasterSockets.delete(roomId);
          await Room.updateOne(
            { roomId },
            {
              $set: {
                isLive: false,
                status: 'ended',
                endedAt: new Date(),
                viewers: [],
                viewerCount: 0,
              },
            }
          );
        } catch (dbErr) {
          console.error(`Error updating room on end-stream:`, dbErr);
        }

        this.io.to(roomId).emit('stream-ended', {
          roomId,
          timestamp: new Date(),
        });
        this.io.emit('live-stream-ended', {
          roomId,
          timestamp: new Date(),
        });
        console.log(`🛑 [Room ${roomId}] Stream ended by broadcaster`);
      });

      // Real-time Reaction (Hearts/Likes/Emojis)
      socket.on('send-reaction', (data: any) => {
        const roomId = data?.roomId;
        if (!roomId) return;

        this.io.to(roomId).emit('reaction-received', {
          roomId,
          userId: data?.userId || userId,
          userName: data?.userName || userName,
          type: data?.type || 'heart',
          timestamp: new Date(),
        });
      });

      // Room sound effect (Applause, Cheer, Laugh, Drumroll, Buzzer, Countdown)
      socket.on('send-sound-effect', (data: any) => {
        const roomId = data?.roomId;
        if (!roomId) return;
        this.io.to(roomId).emit('room-sound-effect', {
          roomId,
          soundKey: data?.soundKey || 'applause',
          label: data?.label || 'Applause',
          icon: data?.icon || '👏',
          senderName: data?.senderName || userName || 'Host',
          timestamp: new Date(),
        });
      });

      // PK Voice Battle events (start, end)
      socket.on('start-pk-battle', (data: any) => {
        const roomId = data?.roomId;
        if (!roomId) return;
        this.io.to(roomId).emit('pk-battle-started', {
          roomId,
          durationSeconds: Number(data?.durationSeconds) || 300,
          startTime: new Date(),
          redUserId: data?.redUserId,
          blueUserId: data?.blueUserId,
        });
      });

      socket.on('end-pk-battle', (data: any) => {
        const roomId = data?.roomId;
        if (!roomId) return;
        this.io.to(roomId).emit('pk-battle-ended', {
          roomId,
          winnerTeam: data?.winnerTeam || 'draw', // 'red', 'blue', 'draw'
          redScore: Number(data?.redScore) || 0,
          blueScore: Number(data?.blueScore) || 0,
          mvpName: data?.mvpName,
          mvpAvatar: data?.mvpAvatar,
        });
      });

      // Cross-Room 1v1 Video PK Battle Events
      socket.on('pk-invite-send', (data: any) => {
        const targetUserId = String(data?.targetUserId || '');
        const targetRoomId = String(data?.targetRoomId || '');
        const inviteId = String(data?.inviteId || `pk_inv_${Date.now()}`);
        const payload = {
          inviteId,
          senderUserId: String(data?.senderUserId || userId),
          senderRoomId: String(data?.senderRoomId || ''),
          senderName: data?.senderName || userName || 'Host',
          senderAvatar: data?.senderAvatar || null,
          senderFrameUrl: data?.senderFrameUrl || null,
          senderAgoraUid: Number(data?.senderAgoraUid) || 0,
          targetUserId,
          targetRoomId,
          durationSeconds: Number(data?.durationSeconds) || 180,
        };
        const targetSocketId =
          (targetUserId ? userSockets.get(targetUserId) : undefined) ||
          (targetRoomId ? broadcasterSockets.get(targetRoomId) : undefined);
        if (targetSocketId) {
          this.io.to(targetSocketId).emit('pk-invite-received', payload);
        } else if (targetRoomId) {
          this.io.to(targetRoomId).emit('pk-invite-received', payload);
        }
      });

      socket.on('pk-invite-cancel', (data: any) => {
        const targetUserId = String(data?.targetUserId || '');
        const targetRoomId = String(data?.targetRoomId || '');
        const payload = { inviteId: data?.inviteId, targetUserId };
        const targetSocketId =
          (targetUserId ? userSockets.get(targetUserId) : undefined) ||
          (targetRoomId ? broadcasterSockets.get(targetRoomId) : undefined);
        if (targetSocketId) {
          this.io.to(targetSocketId).emit('pk-invite-cancelled', payload);
        } else if (targetRoomId) {
          this.io.to(targetRoomId).emit('pk-invite-cancelled', payload);
        }
      });

      socket.on('pk-invite-respond', (data: any) => {
        const accepted = data?.accepted === true;
        const senderUserId = String(data?.senderUserId || '');
        const senderRoomId = String(data?.senderRoomId || '');
        const responderRoomId = String(data?.responderRoomId || '');

        if (!accepted) {
          const senderSocketId = senderUserId ? userSockets.get(senderUserId) : undefined;
          const declinePayload = {
            inviteId: data?.inviteId,
            responderName: data?.responderName || userName || 'Host',
          };
          if (senderSocketId) {
            this.io.to(senderSocketId).emit('pk-invite-declined', declinePayload);
          } else if (senderRoomId) {
            this.io.to(senderRoomId).emit('pk-invite-declined', declinePayload);
          }
          return;
        }

        const pkId = `pk_${Date.now()}`;
        const durationSeconds = Number(data?.durationSeconds) || 180;
        const agoraUidA = Number(data?.senderAgoraUid) || 0;
        const agoraUidB = Number(data?.responderAgoraUid) || 0;
        const session = {
          pkId,
          durationSeconds,
          startedAt: new Date().toISOString(),
          hostA: {
            userId: senderUserId,
            roomId: senderRoomId,
            name: data?.senderName || 'Host A',
            avatar: data?.senderAvatar || null,
            frameUrl: data?.senderFrameUrl || null,
            agoraUid: agoraUidA,
            relaySrcToken: buildPkToken(senderRoomId, agoraUidA),
            relayDestToken: buildPkToken(responderRoomId, 0),
            score: 0,
          },
          hostB: {
            userId: String(data?.responderUserId || userId),
            roomId: responderRoomId,
            name: data?.responderName || userName || 'Host B',
            avatar: data?.responderAvatar || null,
            frameUrl: data?.responderFrameUrl || null,
            agoraUid: agoraUidB,
            relaySrcToken: buildPkToken(responderRoomId, agoraUidB),
            relayDestToken: buildPkToken(senderRoomId, 0),
            score: 0,
          },
        };
        activePkSessions.set(pkId, session);
        if (senderRoomId) this.io.to(senderRoomId).emit('pk-session-started', session);
        if (responderRoomId && responderRoomId !== senderRoomId) {
          this.io.to(responderRoomId).emit('pk-session-started', session);
        }
      });

      socket.on('pk-random-join', (data: any) => {
        const myId = String(data?.userId || userId);
        const myRoomId = String(data?.roomId || '');
        if (!myRoomId) return;

        let matched: any = null;
        for (const [qId, qEntry] of pkRandomQueue.entries()) {
          if (qId !== myId && qEntry.roomId !== myRoomId) {
            matched = qEntry;
            pkRandomQueue.delete(qId);
            break;
          }
        }

        if (matched) {
          const pkId = `pk_${Date.now()}`;
          const durationSeconds = Number(data?.durationSeconds) || matched.durationSeconds || 180;
          const agoraUidA = Number(matched.agoraUid) || 0;
          const agoraUidB = Number(data?.agoraUid) || 0;
          const session = {
            pkId,
            durationSeconds,
            startedAt: new Date().toISOString(),
            hostA: {
              userId: matched.userId,
              roomId: matched.roomId,
              name: matched.name,
              avatar: matched.avatar,
              frameUrl: matched.frameUrl,
              agoraUid: agoraUidA,
              relaySrcToken: buildPkToken(matched.roomId, agoraUidA),
              relayDestToken: buildPkToken(myRoomId, 0),
              score: 0,
            },
            hostB: {
              userId: myId,
              roomId: myRoomId,
              name: data?.name || userName || 'Host',
              avatar: data?.avatar || null,
              frameUrl: data?.frameUrl || null,
              agoraUid: agoraUidB,
              relaySrcToken: buildPkToken(myRoomId, agoraUidB),
              relayDestToken: buildPkToken(matched.roomId, 0),
              score: 0,
            },
          };
          activePkSessions.set(pkId, session);
          this.io.to(matched.roomId).emit('pk-session-started', session);
          this.io.to(myRoomId).emit('pk-session-started', session);
        } else {
          pkRandomQueue.set(myId, {
            userId: myId,
            roomId: myRoomId,
            name: data?.name || userName || 'Host',
            avatar: data?.avatar || null,
            frameUrl: data?.frameUrl || null,
            agoraUid: Number(data?.agoraUid) || 0,
            durationSeconds: Number(data?.durationSeconds) || 180,
            socketId: socket.id,
          });
          socket.emit('pk-random-waiting', { roomId: myRoomId });
        }
      });

      socket.on('pk-random-leave', (data: any) => {
        const myId = String(data?.userId || userId);
        pkRandomQueue.delete(myId);
      });

      socket.on('pk-score-update', (data: any) => {
        const pkId = String(data?.pkId || '');
        const session = activePkSessions.get(pkId);
        if (!session) return;
        const delta = Math.max(0, Number(data?.deltaCoins) || 0);
        const side = data?.targetSide === 'B' ? 'B' : 'A';
        if (side === 'A') {
          session.hostA.score += delta;
        } else {
          session.hostB.score += delta;
        }
        const updatePayload = {
          pkId,
          scoreA: session.hostA.score,
          scoreB: session.hostB.score,
          deltaCoins: delta,
          targetSide: side,
          senderName: data?.senderName || 'Viewer',
        };
        if (session.hostA.roomId) this.io.to(session.hostA.roomId).emit('pk-score-updated', updatePayload);
        if (session.hostB.roomId && session.hostB.roomId !== session.hostA.roomId) {
          this.io.to(session.hostB.roomId).emit('pk-score-updated', updatePayload);
        }
      });

      socket.on('pk-end', (data: any) => {
        const pkId = String(data?.pkId || '');
        const session = pkId ? activePkSessions.get(pkId) : undefined;
        if (session) {
          activePkSessions.delete(pkId);
        }
        const scoreA = Number(session?.hostA?.score ?? data?.scoreA) || 0;
        const scoreB = Number(session?.hostB?.score ?? data?.scoreB) || 0;
        const winnerSide = scoreA > scoreB ? 'A' : (scoreB > scoreA ? 'B' : 'draw');
        const endPayload = {
          pkId,
          scoreA,
          scoreB,
          winnerSide,
          reason: data?.reason || 'completed',
        };
        const roomA = session?.hostA?.roomId || data?.roomId;
        const roomB = session?.hostB?.roomId || data?.oppRoomId;
        if (roomA) this.io.to(String(roomA)).emit('pk-session-ended', endPayload);
        if (roomB && String(roomB) !== String(roomA)) {
          this.io.to(String(roomB)).emit('pk-session-ended', endPayload);
        }
      });


      // Mic request from viewer
      const handleMicRequest = async (data: any) => {
        try {
          const roomId = data?.roomId;
          if (!roomId) return;

          const reqUserId = String(data?.userId || socket.data.userId || userId);
          const reqUserName = data?.name || data?.userName || socket.data.userName || userName;
          const reqAvatar = data?.avatar || null;
          const seatNumber = data?.seatNumber ?? null;

          const requestPayload = {
            roomId,
            userId: reqUserId,
            name: reqUserName,
            userName: reqUserName,
            avatar: reqAvatar,
            seatNumber,
            requestedAt: new Date(),
            timestamp: new Date(),
          };

          console.log(`📢 [Room ${roomId}] Mic request from ${reqUserName} (${reqUserId}) for seat ${seatNumber}`);

          // Persist to Room speakRequests
          const room = await Room.findOne({ roomId });
          if (room) {
            if (!room.speakRequests) room.speakRequests = [];
            const existingIdx = room.speakRequests.findIndex((r: any) => String(r.userId) === reqUserId);
            if (existingIdx >= 0) {
              room.speakRequests[existingIdx].requestedAt = new Date();
              room.speakRequests[existingIdx].name = reqUserName;
              room.speakRequests[existingIdx].avatar = reqAvatar;
            } else {
              room.speakRequests.push({
                userId: reqUserId,
                name: reqUserName,
                avatar: reqAvatar,
                requestedAt: new Date(),
              });
            }
            await room.save();
          }

          // Broadcast mic-request to room so streamer and audience receive it immediately
          this.io.to(roomId).emit('mic-request', requestPayload);
        } catch (err) {
          console.error('Error handling mic-request in socket:', err);
        }
      };

      socket.on('mic-request', handleMicRequest);
      socket.on('request-mic', handleMicRequest);

      // Leave seat event from user (only seated occupant or room host)
      socket.on('leave-seat', async (data: any) => {
        try {
          const roomId = data?.roomId;
          const seatNumber = Number(data?.seatNumber);
          if (!roomId || isNaN(seatNumber) || !socket.data.isAuthenticated) return;
          const callerId = String(socket.data.userId || '');

          const room = await Room.findOne({ roomId });
          if (room && room.seats) {
            const isRoomHost = String(room.owner) === callerId || String(room.host) === callerId;
            const seat = room.seats.find((s: any) => s.seatNumber === seatNumber);
            if (seat && (String(seat.userId) === callerId || (isRoomHost && seat.userId))) {
              seat.isEmpty = true;
              seat.userId = null;
              seat.name = `Seat ${seatNumber}`;
              seat.avatar = null;
              seat.isMicOn = false;
              await room.save();

              this.broadcastToRoom(roomId, 'seats-updated', {
                roomId,
                seats: room.seats,
              });
              console.log(`🪑 User ${seat.userId || callerId} left seat ${seatNumber} in room ${roomId}`);
            }
          }
        } catch (err) {
          console.error('Error handling leave-seat in socket:', err);
        }
      });

      // Listen for mic-request acknowledgment
      socket.on('mic-request-received', (data: any) => {
        console.log(`📢 Owner ${userName} acknowledged mic request from ${data?.userId}`);
      });

      // Listen for mic-approved acknowledgment
      socket.on('mic-approved-received', () => {
        console.log(`✅ User ${userName} acknowledged mic approval`);
      });

      // Listen for mic-rejected acknowledgment
      socket.on('mic-rejected-received', () => {
        console.log(`❌ User ${userName} acknowledged mic rejection`);
      });

      // Update room settings event from host/admin only
      socket.on('update-room-settings', async (data: any) => {
        try {
          const roomId = data?.roomId;
          if (!roomId || !socket.data.isAuthenticated) return;
          const callerId = String(socket.data.userId || '');
          const roomDoc = await Room.findOne({ roomId }).select('owner host roomAdmins');
          if (!roomDoc) return;
          const isHostOrRoomAdmin =
            socket.data.role === 'admin' ||
            socket.data.role === 'superadmin' ||
            String(roomDoc.owner) === callerId ||
            String(roomDoc.host) === callerId ||
            (Array.isArray(roomDoc.roomAdmins) && roomDoc.roomAdmins.some((a: any) => String(a.userId) === callerId));
          if (!isHostOrRoomAdmin) return;

          console.log(`⚙️ [Socket] Received update-room-settings for room ${roomId}:`, data);

          // Broadcast immediately to everyone in room for 0ms latency
          this.broadcastToRoom(roomId, 'room-settings-updated', {
            roomId,
            title: data.title,
            announcements: data.announcements,
            cover: data.cover || data.settings?.cover,
            settings: data.settings || {},
            timestamp: new Date().toISOString(),
          });

          // Also persist updates to MongoDB in background
          const updateFields: any = {};
          if (data.title) updateFields.title = data.title;
          if (data.announcements !== undefined) updateFields.announcements = data.announcements;
          if (data.cover) {
            updateFields.image = data.cover;
            updateFields['settings.cover'] = data.cover;
          }
          if (data.settings?.autoApproveMicRequests !== undefined) {
            updateFields['settings.autoApproveMicRequests'] = data.settings.autoApproveMicRequests;
          }
          if (Object.keys(updateFields).length > 0) {
            await Room.updateOne({ roomId }, { $set: updateFields });
            console.log(`💾 [Socket] Room settings persisted to MongoDB for ${roomId}`);
          }
        } catch (err) {
          console.error('Error handling update-room-settings in socket:', err);
        }
      });

      // [TASK] Invite user to specific seat from Host / Admin only
      socket.on('invite-to-seat', async (data: any) => {
        try {
          const roomId = data?.roomId;
          const targetUserId = String(data?.targetUserId || '');
          const seatNumber = Number(data?.seatNumber ?? 1);
          if (!roomId || !targetUserId || !socket.data.isAuthenticated) return;
          const callerId = String(socket.data.userId || '');
          const roomDoc = await Room.findOne({ roomId }).select('owner host roomAdmins');
          if (!roomDoc) return;
          const isHostOrRoomAdmin =
            socket.data.role === 'admin' ||
            socket.data.role === 'superadmin' ||
            String(roomDoc.owner) === callerId ||
            String(roomDoc.host) === callerId ||
            (Array.isArray(roomDoc.roomAdmins) && roomDoc.roomAdmins.some((a: any) => String(a.userId) === callerId));
          if (!isHostOrRoomAdmin) return;

          console.log(`✉️ [Socket] Invite to seat #${seatNumber} sent to user ${targetUserId} in room ${roomId}`);

          const invitationPayload = {
            roomId,
            seatNumber,
            targetUserId,
            targetUserName: data?.targetUserName || 'Viewer',
            inviterId: String(data?.inviterId || userId),
            inviterName: data?.inviterName || userName,
            inviterAvatar: data?.inviterAvatar || '',
            timestamp: new Date().toISOString(),
          };

          const targetSocketId = userSockets.get(targetUserId);
          if (targetSocketId) {
            this.io.to(targetSocketId).emit('seat-invitation', invitationPayload);
          }
          // Broadcast to room as fallback so user receives it reliably
          this.io.to(roomId).emit('seat-invitation', invitationPayload);
        } catch (err) {
          console.error('Error handling invite-to-seat in socket:', err);
        }
      });

      // [TASK] User declines seat invitation
      socket.on('decline-seat-invitation', (data: any) => {
        try {
          const roomId = data?.roomId;
          const inviterId = String(data?.inviterId || '');
          if (!roomId) return;

          console.log(`🚫 [Socket] Seat invitation declined by ${data?.targetUserName || userId}`);

          const declinePayload = {
            roomId,
            seatNumber: data?.seatNumber,
            targetUserId: String(data?.targetUserId || userId),
            targetUserName: data?.targetUserName || userName,
            inviterId,
            timestamp: new Date().toISOString(),
          };

          const inviterSocketId = inviterId ? userSockets.get(inviterId) : null;
          if (inviterSocketId) {
            this.io.to(inviterSocketId).emit('seat-invitation-declined', declinePayload);
          }
          this.io.to(roomId).emit('seat-invitation-declined', declinePayload);
        } catch (err) {
          console.error('Error handling decline-seat-invitation in socket:', err);
        }
      });

      // [TASK] User accepts seat invitation
      socket.on('accept-seat-invitation', async (data: any) => {
        try {
          const roomId = data?.roomId;
          const seatNumber = Number(data?.seatNumber);
          const acceptUserId = String(data?.userId || userId);
          const acceptUserName = data?.userName || userName;
          const acceptUserAvatar = data?.avatar || data?.userAvatar || null;

          if (!roomId || isNaN(seatNumber)) return;

          console.log(`✅ [Socket] User ${acceptUserName} (${acceptUserId}) accepted seat #${seatNumber} invitation in room ${roomId}`);

          const room = await Room.findOne({ roomId });
          if (room && room.seats) {
            // Free any previous seat of this user in this room
            room.seats.forEach((s: any) => {
              if (String(s.userId) === acceptUserId) {
                s.isEmpty = true;
                s.userId = null;
                s.name = `Seat ${s.seatNumber}`;
                s.avatar = null;
                s.isMicOn = false;
              }
            });

            // Sit in the invited seat
            const seat = room.seats.find((s: any) => s.seatNumber === seatNumber);
            if (seat) {
              seat.isEmpty = false;
              seat.userId = acceptUserId;
              seat.name = acceptUserName;
              seat.avatar = acceptUserAvatar;
              seat.isMicOn = true;
            }

            await room.save();

            this.broadcastToRoom(roomId, 'seats-updated', {
              roomId,
              seats: room.seats,
            });
          }
        } catch (err) {
          console.error('Error handling accept-seat-invitation in socket:', err);
        }
      });

      // Disconnect event
      socket.on('disconnect', () => {
        for (const [key, sId] of userSockets.entries()) {
          if (sId === socket.id) {
            userSockets.delete(key);
          }
        }
        for (const [qId, qEntry] of pkRandomQueue.entries()) {
          if (qEntry?.socketId === socket.id) {
            pkRandomQueue.delete(qId);
          }
        }
        console.log(`🔴 User disconnected: ${userName} (${userId})`);

        // Remove from all rooms
        roomSockets.forEach((sockets, roomId) => {
          if (sockets.has(socket.id)) {
            sockets.delete(socket.id);

            // Remove from roomActiveViewers
            let disconnectedViewer: any = null;
            if (roomActiveViewers.has(roomId)) {
              for (const [vKey, vData] of roomActiveViewers.get(roomId)!.entries()) {
                if (vData.socketId === socket.id || (userId && vKey === String(userId))) {
                  disconnectedViewer = vData;
                  roomActiveViewers.get(roomId)!.delete(vKey);
                }
              }
              if (roomActiveViewers.get(roomId)?.size === 0) {
                roomActiveViewers.delete(roomId);
              }
            }

            const effectiveLeavingId = disconnectedViewer?.userId || (socket.data as any)?.effectiveUserId || userId;
            const effectiveLeavingName = disconnectedViewer?.userName || (socket.data as any)?.effectiveUserName || userName || 'Guest';
            const effectiveLeavingAvatar = disconnectedViewer?.avatar || (socket.data as any)?.effectiveAvatar || null;

            // Delegate to centralized leave handler (with duplicate protection)
            this.handleUserLeave(roomId, effectiveLeavingId, effectiveLeavingName, effectiveLeavingAvatar);
          }
        });

        // Check if broadcaster disconnected and auto-close room in DB
        for (const [rId, bSocketId] of broadcasterSockets.entries()) {
          if (bSocketId === socket.id) {
            broadcasterSockets.delete(rId);
            Room.updateOne(
              { roomId: rId },
              {
                $set: {
                  isLive: false,
                  status: 'ended',
                  endedAt: new Date(),
                  viewers: [],
                  viewerCount: 0,
                },
              }
            ).catch((e) => console.error('Error auto-ending room on broadcaster disconnect:', e));

            this.io.to(rId).emit('stream-ended', {
              roomId: rId,
              timestamp: new Date(),
            });
            this.io.emit('live-stream-ended', {
              roomId: rId,
              timestamp: new Date(),
            });
            console.log(`🛑 [Room ${rId}] Broadcaster disconnected, live stream ended in DB`);
          }
        }
      // Direct 1-on-1 Conversation Handlers (authenticated participants only)
      socket.on('join-conversation', (data: any) => {
        if (!socket.data.isAuthenticated) return;
        const conversationId = typeof data === 'string' ? data : data?.conversationId;
        const myUserId = String(socket.data.userId);
        if (myUserId) {
          userSockets.set(myUserId, socket.id);
        }
        if (conversationId) {
          const parts = String(conversationId).split('_');
          const matchesConv = parts.length < 3 || parts.includes(myUserId) || (socket.data.numericUserId && parts.includes(String(socket.data.numericUserId)));
          if (matchesConv) {
            socket.join(conversationId);
            console.log(`💬 Socket ${socket.id} (${userName}) joined conversation: ${conversationId}`);
          }
        }
      });

      socket.on('leave-conversation', (data: any) => {
        const conversationId = typeof data === 'string' ? data : data?.conversationId;
        if (conversationId) {
          socket.leave(conversationId);
          console.log(`💬 Socket ${socket.id} (${userName}) left conversation: ${conversationId}`);
        }
      });

      // Typing Indicator
      socket.on('typing', (data: any) => {
        const { conversationId, senderId, recipientId, isTyping } = data || {};
        const payload = {
          conversationId,
          senderId: senderId || userId,
          recipientId,
          isTyping: !!isTyping,
          timestamp: new Date(),
        };

        if (conversationId) {
          socket.to(conversationId).emit('typing', payload);
        }
        if (recipientId) {
          const recSocket = userSockets.get(String(recipientId));
          if (recSocket && recSocket !== socket.id) {
            this.io.to(recSocket).emit('typing', payload);
          }
        }
      });

      // Read Receipts
      socket.on('mark-as-read', (data: any) => {
        const { conversationId, userId: readerId } = data || {};
        if (conversationId) {
          socket.to(conversationId).emit('messages-read', {
            conversationId,
            readerId: readerId || userId,
            timestamp: new Date(),
          });
        }
      });
    });

      // Error handler
      socket.on('error', (error) => {
        console.error(`⚠️ Socket error for user ${userName}:`, error);
      });
    });
  }

  /**
   * Emit mic request to room owner
   */
  public emitMicRequest(roomId: string, ownerId: string, requestData: any) {
    const ownerSocketId = userSockets.get(ownerId);
    
    if (ownerSocketId) {
      this.io.to(ownerSocketId).emit('mic-request', {
        roomId,
        ...requestData,
        timestamp: new Date(),
      });
      console.log(`📢 Mic request sent to owner socket ${ownerSocketId} (${ownerId})`);
    } else {
      console.log(`⚠️ Owner ${ownerId} socket mapping not found, broadcasting to room`);
      console.log(`📢 Mic request delivered via room broadcast (${roomId})`);
    }

    // Also broadcast to the room so streamer in live room receives it immediately
    this.io.to(roomId).emit('mic-request', {
      roomId,
      ...requestData,
      timestamp: new Date(),
    });
  }

  /**
   * Emit mic approval to user
   */
  public emitMicApproved(roomId: string, userId: string, seatData: any) {
    const seatNumber = typeof seatData === 'number' ? seatData : (seatData?.seatNumber ?? 1);
    const userSocketId = userSockets.get(String(userId));
    
    const payload = {
      roomId,
      userId: String(userId),
      seatNumber,
      timestamp: new Date(),
      ...(typeof seatData === 'object' ? seatData : {}),
    };

    if (userSocketId) {
      this.io.to(userSocketId).emit('mic-approved', payload);
      console.log(`✅ Mic approved sent to user socket ${userSocketId} (${userId})`);
    } else {
      console.log(`⚠️ User ${userId} direct socket not found, broadcasting to room ${roomId}`);
    }

    // Also broadcast to room with userId for guaranteed receipt
    this.io.to(roomId).emit('mic-approved', payload);
  }

  /**
   * Emit mic rejection to user
   */
  public emitMicRejected(roomId: string, userId: string, reason?: string) {
    const userSocketId = userSockets.get(String(userId));
    
    if (userSocketId) {
      this.io.to(userSocketId).emit('mic-rejected', {
        roomId,
        userId: String(userId),
        reason: reason || 'Your mic request was rejected',
        timestamp: new Date(),
      });
      console.log(`❌ Mic rejected sent to user socket ${userSocketId} (${userId})`);
    }

    this.io.to(roomId).emit('mic-rejected', {
      roomId,
      userId: String(userId),
      reason: reason || 'Your mic request was rejected',
      timestamp: new Date(),
    });
  }

  /**
   * Emit user kicked from room
   */
  public emitUserKicked(
    roomId: string,
    userId: string,
    reason?: string,
    extraUserIds: string[] = []
  ) {
    const candidateIds = Array.from(
      new Set(
        [userId, userId.replace(/^user_/, ''), ...extraUserIds]
          .map((id) => (id || '').toString().trim())
          .filter(Boolean)
      )
    );

    const payload = {
      roomId,
      userId,
      candidateIds,
      reason: reason || 'You have been removed from the room',
      timestamp: new Date(),
    };

    let emittedDirect = false;
    for (const candidateId of candidateIds) {
      const userSocketId = userSockets.get(candidateId);
      if (userSocketId) {
        this.io.to(userSocketId).emit('user-kicked', payload);
        const targetSocket = this.io.sockets.sockets.get(userSocketId);
        if (targetSocket) {
          targetSocket.leave(roomId);
        }
        roomSockets.get(roomId)?.delete(userSocketId);
        emittedDirect = true;
      }
    }

    // Always broadcast to the room as fallback in case userSockets is keyed by a different ID format
    this.broadcastToRoom(roomId, 'user-kicked', payload);
    console.log(
      `🔴 User ${userId} kicked from room ${roomId} (direct=${emittedDirect}, candidates=${candidateIds.join(',')})`
    );
  }

  /**
   * Emit gift sent notification to room
   */
  public emitGiftSent(roomId: string, giftData: any) {
    this.io.to(roomId).emit('gift-sent', {
      roomId,
      ...giftData,
      timestamp: new Date(),
    });
    console.log(`🎁 Gift sent in room ${roomId}: ${giftData.giftName} from ${giftData.senderName}`);
  }

  /**
   * Centralized single-source-of-truth leave handler
   * Guarantees that for any exit (socket 'leave-room', HTTP leave, or disconnect),
   * exactly ONE leave event and system message is ever sent to the room.
   */
  public handleUserLeave(
    roomId: string,
    leavingUserId?: string,
    leavingUserName?: string,
    leavingAvatar?: string | null
  ) {
    if (!roomId) return;
    const effectiveId = leavingUserId ? String(leavingUserId) : '';
    const effectiveName = leavingUserName || 'User';
    const stateKey = `${roomId}_${effectiveId || effectiveName}`;
    const lastState = userRoomState.get(stateKey);

    // If user has already left, completely ignore duplicate leave calls
    if (lastState === 'left') {
      return;
    }
    userRoomState.set(stateKey, 'left');

    const currentViewerCount = roomSockets.get(roomId)?.size || 0;

    const leaveMsg = {
      id: `leave_${effectiveId || effectiveName}_${Date.now()}`,
      user: effectiveName,
      userName: effectiveName,
      userId: effectiveId,
      avatar: leavingAvatar || null,
      userAvatar: leavingAvatar || null,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text: 'left the room 👋',
      type: 'leave',
      messageType: 'system',
      createdAt: new Date(),
    };

    console.log(`👋 [SocketService] User ${effectiveName} (${effectiveId}) left room ${roomId} (1x broadcast)`);

    // 1. Emit single system message for live room chat
    this.io.to(roomId).emit('system-message', {
      ...leaveMsg,
      roomId,
      viewerCount: currentViewerCount,
      timestamp: new Date(),
    });

    // 2. Emit user-left for viewer presence & avatar lists
    this.io.to(roomId).emit('user-left', {
      userId: effectiveId,
      userName: effectiveName,
      avatar: leavingAvatar || null,
      userAvatar: leavingAvatar || null,
      roomId,
      viewerCount: currentViewerCount,
      timestamp: new Date(),
    });

    // 3. Emit live viewer count updated
    this.io.to(roomId).emit('viewer-count-updated', {
      roomId,
      viewerCount: currentViewerCount,
    });

    // 4. Update MongoDB room document exactly once
    Room.updateOne(
      { roomId },
      {
        $pull: { viewers: effectiveId },
        $set: { viewerCount: currentViewerCount },
        $push: {
          messages: {
            $each: [leaveMsg],
            $slice: -100,
          },
        },
      }
    ).catch((err) => console.error('Error persisting leave message:', err));

    // 5. Free seat if user was seated
    if (effectiveId) {
      Room.findOne({ roomId }).then(async (room) => {
        if (room && room.seats) {
          let seatFreed = false;
          room.seats = room.seats.map((seat: any) => {
            if (seat.userId && String(seat.userId) === effectiveId) {
              seatFreed = true;
              return {
                ...seat,
                userId: null,
                name: `Seat ${seat.seatNumber}`,
                avatar: null,
                score: null,
                isMicOn: false,
                isEmpty: true,
              };
            }
            return seat;
          });
          if (seatFreed) {
            await room.save();
            this.broadcastToRoom(roomId, 'seats-updated', {
              roomId,
              seats: room.seats,
            });
          }
        }
      }).catch((err) => console.error('Error freeing seat on leave:', err));
    }
  }

  /**
   * Emit system message (join/leave/seat events/alerts) to room
   */
  public emitSystemMessage(roomId: string, messageType: string, userData: any) {
    const msgId = userData?.id || `sys_${messageType}_${userData?.userId || 'u'}_${Date.now()}`;
    this.io.to(roomId).emit('system-message', {
      id: msgId,
      roomId,
      type: messageType,
      messageType: 'system',
      ...userData,
      timestamp: new Date(),
    });
    console.log(`📨 System message (${messageType}) in room ${roomId}: ${userData?.userName || userData?.text} (ID: ${msgId})`);
  }

  /**
   * Emit host welcome message to room
   */
  public emitHostWelcomeMessage(roomId: string, hostData: any) {
    this.io.to(roomId).emit('host-welcome', {
      roomId,
      hostName: hostData.hostName,
      hostImage: hostData.hostImage,
      message: hostData.message || 'Welcome to the live voice chat party! 🎙️✨',
      timestamp: new Date(),
    });
    console.log(`👑 Host welcome message in room ${roomId}`);
  }

  /**
   * Emit mute state change to room
   */
  public emitMuteStateChange(roomId: string, userId: string, isMuted: boolean) {
    this.io.to(roomId).emit('mute-state-changed', {
      roomId,
      userId,
      isMuted,
      timestamp: new Date(),
    });
    console.log(`🔇 Mute state changed for user ${userId} in room ${roomId}: ${isMuted ? 'muted' : 'unmuted'}`);
  }

  /**
   * Broadcast to all users in a room
   */
  public broadcastToRoom(roomId: string, event: string, data: any) {
    this.io.to(roomId).emit(event, {
      ...data,
      timestamp: new Date(),
    });
  }

  /**
   * Get IO instance
   */
  public getIO(): SocketIOServer {
    return this.io;
  }

  /**
   * Get user count in room
   */
  public getRoomUserCount(roomId: string): number {
    return roomSockets.get(roomId)?.size || 0;
  }

  /**
   * Check if user is connected
   */
  public isUserConnected(userId: string): boolean {
    return userSockets.has(userId);
  }

  /**
   * Emit direct 1-to-1 message in real-time
   */
  public emitDirectMessage(conversationId: string, messageData: any) {
    this.io.to(conversationId).emit('direct-message', messageData);
    this.io.to(conversationId).emit('new-message', messageData);
    this.io.to(conversationId).emit('receive_message', messageData);

    if (messageData.recipientId) {
      const recipientSocket = userSockets.get(String(messageData.recipientId));
      if (recipientSocket) {
        this.io.to(recipientSocket).emit('direct-message', messageData);
        this.io.to(recipientSocket).emit('new-message', messageData);
        this.io.to(recipientSocket).emit('receive_message', messageData);
      }
    }
  }

  /**
   * Emit read receipt in real-time
   */
  public emitMessageRead(conversationId: string, readData: any) {
    this.io.to(conversationId).emit('messages-read', readData);
    this.io.to(conversationId).emit('message-read', readData);
    if (readData.senderId) {
      const senderSocket = userSockets.get(String(readData.senderId));
      if (senderSocket) {
        this.io.to(senderSocket).emit('messages-read', readData);
        this.io.to(senderSocket).emit('message-read', readData);
      }
    }
  }
}

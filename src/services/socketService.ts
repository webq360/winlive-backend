import { randomUUID, randomInt } from 'crypto';
import { activeEntryEffect } from '../utils/entryEffect';
import { postRoomMessage } from './roomChatService';
import { isRoomOwner, loadRoomIdentity, roomAccessDenial, roomAccessQuery, canManageRoom } from '../utils/roomAccess';
import { Server as HTTPServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { Room } from '../models/Room';
import { invalidateRankingsPreview } from '../controllers/rankingController';
import { User } from '../models/User';
import { verifyAccessToken } from '../utils/jwt';
import { RtcTokenBuilder, RtcRole } from 'agora-token';

// Store active socket connections
const userSockets = new Map<string, string>(); // userId -> socketId
const roomSockets = new Map<string, Set<string>>(); // roomId -> Set of socketIds
const disconnectGraceMs = 15_000;
const pendingRoomLeaves = new Map<string, NodeJS.Timeout>();
const recentEntryEffects = new Set<string>();
const broadcasterSockets = new Map<string, string>(); // roomId -> broadcaster socketId
const userRoomState = new Map<string, 'joined' | 'left'>(); // roomId_userId -> 'joined' | 'left'
const roomActiveViewers = new Map<string, Map<string, any>>(); // roomId -> Map<userId/socketId, viewerData>
const activePkSessions = new Map<string, any>(); // pkId -> { pkId, hostA, hostB, durationSeconds, startedAt }
const pkEndTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pkRandomQueue = new Map<string, any>(); // userId -> { userId, roomId, name, avatar, frameUrl, agoraUid, durationSeconds, socketId }
const pendingPkInvites = new Map<string, any>();

function pkSessionPayload(session: any, roomId: string, hostCredentials: boolean) {
  const host = (entry: any) => {
    const { relaySrcToken, relayDestToken, ...visible } = entry;
    return hostCredentials && entry.roomId === roomId
      ? { ...visible, relaySrcToken, relayDestToken }
      : visible;
  };
  return { ...session, hostA: host(session.hostA), hostB: host(session.hostB) };
}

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
  private homeRoomStats = new Map<string, Record<string, unknown>>();
  private homeRoomStatsTimer?: ReturnType<typeof setTimeout>;
  private homeRankingTimer?: ReturnType<typeof setTimeout>;

  public isBroadcasterConnected(roomId: string): boolean {
    if (broadcasterSockets.has(roomId)) return true;
    const roomSockets = this.io?.sockets.adapter.rooms.get(roomId);
    return Boolean(roomSockets && roomSockets.size > 0);
  }

  private endPkSession(pkId: string, reason: string) {
    const session = activePkSessions.get(pkId);
    if (!session) return;
    activePkSessions.delete(pkId);
    const timer = pkEndTimers.get(pkId);
    if (timer) clearTimeout(timer);
    pkEndTimers.delete(pkId);
    const scoreA = Number(session.hostA.score) || 0;
    const scoreB = Number(session.hostB.score) || 0;
    const payload = { pkId, scoreA, scoreB, winnerSide: scoreA > scoreB ? 'A' : scoreB > scoreA ? 'B' : 'draw', reason };
    this.io.to(String(session.hostA.roomId)).emit('pk-session-ended', payload);
    if (session.hostB.roomId !== session.hostA.roomId) {
      this.io.to(String(session.hostB.roomId)).emit('pk-session-ended', payload);
    }
  }

  private schedulePkEnd(session: any) {
    const timeout = Math.max(0, new Date(session.startedAt).getTime() + session.durationSeconds * 1000 - Date.now());
    pkEndTimers.set(session.pkId, setTimeout(() => this.endPkSession(session.pkId, 'timeout'), timeout));
  }

  private emitPkStarted(session: any) {
    for (const roomId of [session.hostA.roomId, session.hostB.roomId]) {
      const broadcaster = broadcasterSockets.get(roomId);
      if (broadcaster) {
        this.io.to(roomId).except(broadcaster).emit('pk-session-started', pkSessionPayload(session, roomId, false));
        this.io.to(broadcaster).emit('pk-session-started', pkSessionPayload(session, roomId, true));
      } else {
        this.io.to(roomId).emit('pk-session-started', pkSessionPayload(session, roomId, false));
      }
    }
  }

  /**
   * Get active viewers in memory for a given room
   */
  public getRoomActiveViewers(roomId: string): any[] {
    const viewersMap = roomActiveViewers.get(roomId);
    if (!viewersMap) return [];
    return Array.from(viewersMap.values()).filter(viewer =>
      this.io.sockets.sockets.get(viewer.socketId)?.rooms.has(roomId)
    );
  }

  public endVoiceRoom(roomId: string) {
    this.broadcastToRoom(roomId, 'room-terminated-by-admin', {
      roomId,
      message: 'The host ended the voice broadcast.',
      closedByAdmin: false,
    });
    for (const socketId of roomSockets.get(roomId) ?? []) {
      this.io.sockets.sockets.get(socketId)?.data.roomGrants?.delete(roomId);
    }
    this.io.in(roomId).socketsLeave(roomId);
    roomSockets.delete(roomId);
    roomActiveViewers.delete(roomId);
    broadcasterSockets.delete(roomId);
    this.homeRoomStats.delete(roomId);
    for (const [key, timer] of pendingRoomLeaves) {
      if (!key.startsWith(roomId + '_')) continue;
      clearTimeout(timer);
      pendingRoomLeaves.delete(key);
    }
    for (const key of userRoomState.keys()) {
      if (key.startsWith(roomId + '_')) userRoomState.delete(key);
    }
    this.emitHomeFeedChanged('room-list');
  }

  constructor(server: HTTPServer) {
    const allowedOrigins: (string | RegExp)[] = [
      'https://admin.winlive.tech',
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
      socket.on('subscribe-home-feed', () => socket.join('feed:home-chat'));
      socket.on('unsubscribe-home-feed', () => socket.leave('feed:home-chat'));
      const userId = socket.data.userId;
      const userName = socket.data.userName;
      const identity = { id: String(userId), displayId: socket.data.numericUserId, role: socket.data.role };
      const roomGrants = new Map<string, string>();
      socket.data.roomGrants = roomGrants;
      const protectedEvents = new Set([
        'send-chat-message', 'send-gift', 'mic-request', 'request-mic',
        'leave-seat', 'invite-to-seat', 'accept-seat-invitation', 'decline-seat-invitation',
        'update-room-settings', 'send-reaction', 'send-sound-effect', 'live-effect-changed', 'live-sticker-changed', 'live-visual-effect-changed',
      ]);
      socket.use(async ([event, data], next) => {
        if (!protectedEvents.has(event)) return next();
        const roomId = data?.roomId;
        if (!socket.data.isAuthenticated || !socket.rooms.has(roomId)) return next(new Error('Join the room first'));
        const room = await roomAccessQuery(roomId).catch(() => null);
        const viewer = room?.liveAudience === 'followers' || room?.liveMinimumAge
          ? await loadRoomIdentity(identity.id, identity.role).catch(() => identity)
          : identity;
        if (!room || roomAccessDenial(room, viewer, roomGrants.get(roomId))) {
          socket.emit('room-access-denied', { roomId, message: 'Room access has changed' });
          return next(new Error('Room access denied'));
        }
        next();
      });

      console.log(`📱 User connected: ${userName} (${userId}) - Socket: ${socket.id}`);
      
      // Store socket mapping
      userSockets.set(userId, socket.id);

      // Join room handler (supports string roomId or object payload, both 'join-room' and 'room-join')
      const handleJoinRoom = async (data: any) => {
        const roomId = typeof data === 'string' ? data : data?.roomId;
        if (typeof roomId !== 'string' || !roomId || socket.rooms.has(roomId)) return;
        const room = await roomAccessQuery(roomId).catch(() => null);
        const viewer = socket.data.isAuthenticated && (room?.liveAudience === 'followers' || room?.liveMinimumAge)
          ? await loadRoomIdentity(identity.id, identity.role).catch(() => identity)
          : identity;
        const denial = room ? roomAccessDenial(room, viewer, data?.roomAccess) : { message: 'Room not found' };
        if (denial || !socket.connected || socket.rooms.has(roomId)) {
          if (denial) socket.emit('room-access-denied', { roomId, ...denial });
          return;
        }
        roomGrants.set(roomId, data?.roomAccess);
        const leaveKey = roomId + '_' + userId;
        const pendingLeave = pendingRoomLeaves.get(leaveKey);
        if (pendingLeave) clearTimeout(pendingLeave);
        pendingRoomLeaves.delete(leaveKey);

        // Authenticated sockets bind only their verified user IDs; prevent spoofing another user's or host's socket
        const effectiveUserId = socket.data.isAuthenticated ? String(socket.data.userId) : String(userId);
        const effectiveUserName = socket.data.isAuthenticated ? userName : (data?.userName || userName);

        if (effectiveUserId) {
          userSockets.set(effectiveUserId, socket.id);
        }
        if (socket.data.isAuthenticated && socket.data.numericUserId) {
          userSockets.set(String(socket.data.numericUserId), socket.id);
        }
        if (data?.isBroadcaster && room?.isLive && isRoomOwner(room, identity)) {
          broadcasterSockets.set(roomId, socket.id);
        }

        socket.join(roomId);
        if (room?.isLive) {
          socket.emit('live-room-state', {
            roomId, seats: room.seats, effect: room.liveEffect || 'none', announcement: room.description || '',
            intensity: room.liveEffectIntensity ?? 0.5,
            visualEffect: room.liveVisualEffect || 'none',
            sticker: room.liveSticker || 'none', stickerX: room.liveStickerX ?? 0.5,
            stickerY: room.liveStickerY ?? 0.225, stickerScale: room.liveStickerScale ?? 1,
            stickerRotation: room.liveStickerRotation ?? 0, imageUrl: room.liveImageUrl ?? null,
            imageX: room.liveImageX ?? 0.78, imageY: room.liveImageY ?? 0.36,
            imageScale: room.liveImageScale ?? 1,
          });
        }
        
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
            socket.emit('pk-session-started', pkSessionPayload(session, roomId, broadcasterSockets.get(roomId) === socket.id));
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
            { roomId, status: 'active' },
            {
              $addToSet: { viewers: String(effectiveUserId) },
              $set: { viewerCount: currentViewerCount },
            }
          ).then(result => {
            if (result.matchedCount || !socket.rooms.has(roomId)) return;
            socket.emit('room-access-denied', { roomId, message: 'Room has ended' });
            socket.leave(roomId);
            roomGrants.delete(roomId);
            roomSockets.get(roomId)?.delete(socket.id);
            const viewers = roomActiveViewers.get(roomId);
            if (viewers?.get(viewerKey)?.socketId === socket.id) viewers?.delete(viewerKey);
            userRoomState.delete(leaveKey);
          }).catch((e) => console.error('Error updating room.viewers on join:', e));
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
        this.broadcastToRoom(roomId, 'viewer-count-updated', {
          roomId,
          viewerCount: currentViewerCount,
        });

        const stateKey = `${roomId}_${effectiveUserId || effectiveUserName}`;
        const lastState = userRoomState.get(stateKey);

        // Emit join if user was not in 'joined' state
        if (lastState !== 'joined') {
          userRoomState.set(stateKey, 'joined');

          const joinedAt = new Date();
          const joinMsg = {
            id: randomUUID(),
            user: effectiveUserName,
            userId: effectiveUserId,
            avatar: effectiveAvatar,
            userAvatar: effectiveAvatar,
            time: joinedAt.toISOString(),
            text: 'joined the room ??',
            type: 'join',
            messageType: 'system',
            createdAt: joinedAt,
          };
          let effect: ReturnType<typeof activeEntryEffect> = null;
          let avatar = effectiveAvatar;
          if (socket.data.isAuthenticated) {
            try {
              const joiningUser = await User.findById(effectiveUserId)
                .select('avatar equippedEntryEffect inventory preferences.entryEffect preferences.showOwnEntryEffect')
                .lean();
              avatar = joiningUser?.avatar || effectiveAvatar || null;
              const publish = joiningUser?.preferences?.showOwnEntryEffect ??
                joiningUser?.preferences?.entryEffect ?? true;
              if (publish && joiningUser && room?.settings?.entryEffect !== false &&
                  !recentEntryEffects.has(stateKey)) {
                const equipped = joiningUser.equippedEntryEffect;
                const inventory = [...(joiningUser.inventory ?? [])];
                if (equipped?.id && !inventory.some(item => item.itemId === equipped.id)) {
                  inventory.push({
                    itemId: equipped.id,
                    name: equipped.name || 'Entry effect',
                    category: 'entry_effect',
                    image: equipped.image || '',
                    previewUrl: equipped.previewUrl || '',
                    entryMedia: equipped.entryMedia,
                    purchasedAt: new Date(),
                    expiresAt: null,
                  });
                }
                effect = activeEntryEffect(equipped?.id, inventory);
              }
              if (effect) {
                const currentRoom = await Room.findById(room?._id).select('settings.entryEffect status').lean();
                if (!currentRoom || currentRoom.status === 'ended' || currentRoom.settings?.entryEffect === false) {
                  effect = null;
                }
              }
            } catch (error) {
              effect = null;
              console.error('Could not resolve room entry effect:', error);
            }
          }
          if (!socket.connected || !socket.rooms.has(roomId) || userRoomState.get(stateKey) !== 'joined') return;
          if (recentEntryEffects.has(stateKey)) effect = null;
          const event = {
            roomId, id: joinMsg.id, userId: effectiveUserId, userName: effectiveUserName,
            avatar, timestamp: joinedAt.toISOString(),
          };
          this.io.to(roomId).emit('system-message', {
            ...joinMsg, ...event, viewerCount: currentViewerCount,
            // Legacy clients consume this copy. New clients use the dedicated event.
            entryEffect: effect ? { ...effect, mediaUrl: effect.entryMedia.url } : null,
          });
          if (effect) {
            recentEntryEffects.add(stateKey);
            const cooldown = setTimeout(() => recentEntryEffects.delete(stateKey), 20_000);
            cooldown.unref();
          }
          // Always publish the entry event. The client renders a lightweight
          // default animation when the joining user has no equipped effect.
          this.io.to(roomId).emit('room-entry-effect', {
            ...event, effect, expiresAt: new Date(joinedAt.getTime() + 90_000).toISOString(),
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
      socket.on('live-effect-changed', async (payload: any = {}, ack?: (result: any) => void) => {
        const { roomId, effect, intensity, sticker } = payload;
        const respond = (success: boolean, message?: string) =>
          ack?.({ success, ...(message ? { message } : {}) });
        if (typeof roomId !== 'string' || typeof effect !== 'string' ||
            (!['none', 'warm', 'cool', 'vivid', 'noir', 'golden'].includes(effect) && !/^nature([1-9]|[12][0-9]|30)$/.test(effect))) {
          respond(false, 'Invalid video effect');
          return;
        }
        try {
          const room = await roomAccessQuery(roomId);
          if (!room?.isLive || !isRoomOwner(room, identity)) {
            respond(false, 'Only the live host can change video effects');
            return;
          }
          const nextIntensity = typeof intensity === 'number' && Number.isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : (room.liveEffectIntensity ?? 0.5);
          const stickers = ['none', 'hearts', 'heart', 'heart_eyes', 'kiss', 'love_letter', 'rose', 'gift_heart', 'couple', 'butterfly', 'bear', 'rabbit', 'cat', 'panda', 'unicorn', 'chick', 'paw', 'stars', 'sparkles', 'star', 'moon', 'rainbow', 'sun', 'comet', 'diamond', 'crown', 'party', 'fire', 'balloon', 'confetti', 'trophy', 'cake', 'music', 'flowers', 'flower', 'tulip', 'hibiscus', 'leaf', 'sunflower', 'cherry', 'strawberry', 'smile', 'laugh', 'cool', 'wink', 'wow', 'clap', 'thumbs', 'peace'];
          if (sticker != null && !stickers.includes(sticker)) {
            respond(false, 'Invalid sticker');
            return;
          }
          const updated = await Room.updateOne(
            { _id: room._id, isLive: true },
            { $set: { liveEffect: effect, liveEffectIntensity: nextIntensity } },
          );
          if (!updated.matchedCount) {
            respond(false, 'The live room has ended');
            return;
          }
          socket.to(roomId).emit('live-effect-changed', { effect, intensity: nextIntensity });
          respond(true);
        } catch (error) {
          console.error('Could not update live effect:', error);
          respond(false, 'Could not update the video effect');
        }
      });

      socket.on('live-sticker-changed', async (payload: any = {}, ack?: (result: any) => void) => {
        try {
          const { roomId, sticker, x, y, scale, rotation } = payload;
          const stickers = ['none', 'hearts', 'heart', 'heart_eyes', 'kiss', 'love_letter', 'rose', 'gift_heart', 'couple', 'butterfly', 'bear', 'rabbit', 'cat', 'panda', 'unicorn', 'chick', 'paw', 'stars', 'sparkles', 'star', 'moon', 'rainbow', 'sun', 'comet', 'diamond', 'crown', 'party', 'fire', 'balloon', 'confetti', 'trophy', 'cake', 'music', 'flowers', 'flower', 'tulip', 'hibiscus', 'leaf', 'sunflower', 'cherry', 'strawberry', 'smile', 'laugh', 'cool', 'wink', 'wow', 'clap', 'thumbs', 'peace'];
          if (typeof roomId !== 'string' || !stickers.includes(sticker) || ![x, y, scale, rotation].every((v: unknown) => typeof v === 'number' && Number.isFinite(v))) {
            ack?.({ success: false }); return;
          }
          const room = await roomAccessQuery(roomId);
          if (!room?.isLive || !isRoomOwner(room, identity)) { ack?.({ success: false }); return; }
          const state = { sticker, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)), scale: Math.max(.5, Math.min(2.5, scale)), rotation: Math.max(-Math.PI, Math.min(Math.PI, rotation)) };
          const updated = await Room.updateOne({ _id: room._id, isLive: true }, { $set: { liveSticker: state.sticker, liveStickerX: state.x, liveStickerY: state.y, liveStickerScale: state.scale, liveStickerRotation: state.rotation } });
          if (!updated.matchedCount) { ack?.({ success: false }); return; }
          socket.to(roomId).emit('live-sticker-changed', state);
          ack?.({ success: true });
        } catch (error) { console.error('Could not update live sticker:', error); ack?.({ success: false }); }
      });

      socket.on('live-visual-effect-changed', async (payload: any = {}, ack?: (result: any) => void) => {
        try {
          const { roomId, effect } = payload;
          if (typeof roomId !== 'string' || !['none', 'sparkle', 'hearts', 'snow', 'bubbles', 'fire', 'party', 'flowers'].includes(effect)) { ack?.({ success: false }); return; }
          const room = await roomAccessQuery(roomId);
          if (!room?.isLive || !isRoomOwner(room, identity)) { ack?.({ success: false }); return; }
          const updated = await Room.updateOne({ _id: room._id, isLive: true }, { $set: { liveVisualEffect: effect } });
          if (!updated.matchedCount) { ack?.({ success: false }); return; }
          socket.to(roomId).emit('live-visual-effect-changed', { effect });
          ack?.({ success: true });
        } catch (error) { console.error('Could not update visual effect:', error); ack?.({ success: false }); }
      });

      socket.on('live-image-changed', async (payload: any = {}, ack?: (result: any) => void) => {
        const { roomId, imageUrl, x, y, scale } = payload;
        const respond = (success: boolean, message?: string) =>
          ack?.({ success, ...(message ? { message } : {}) });
        if (typeof roomId !== 'string' ||
            (imageUrl != null && (typeof imageUrl !== 'string' || imageUrl.length > 2048))) {
          respond(false, 'Invalid image data');
          return;
        }
        let normalizedUrl: string | null = null;
        if (imageUrl != null) {
          try {
            const parsed = new URL(imageUrl);
            if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
              throw new Error('Invalid URL');
            }
            normalizedUrl = parsed.toString();
          } catch {
            respond(false, 'Upload the image before sharing it');
            return;
          }
        }
        const numberOr = (value: unknown, fallback: number) =>
          typeof value === 'number' && Number.isFinite(value) ? value : fallback;
        const nextX = Math.max(0, Math.min(1, numberOr(x, 0.78)));
        const nextY = Math.max(0, Math.min(1, numberOr(y, 0.36)));
        const nextScale = Math.max(0.65, Math.min(1.6, numberOr(scale, 1)));
        try {
          const room = await roomAccessQuery(roomId);
          if (!room?.isLive || !isRoomOwner(room, identity)) {
            respond(false, 'Only the live host can change the shared image');
            return;
          }
          const result = await Room.updateOne(
            { _id: room._id, isLive: true },
            { $set: {
              liveImageUrl: normalizedUrl,
              liveImageX: nextX,
              liveImageY: nextY,
              liveImageScale: nextScale,
            } },
          );
          if (!result.modifiedCount && room.liveImageUrl !== normalizedUrl) {
            respond(false, 'Could not update the shared image');
            return;
          }
          socket.to(roomId).emit('live-image-changed', {
            imageUrl: normalizedUrl,
            x: nextX,
            y: nextY,
            scale: nextScale,
          });
          respond(true);
        } catch (error) {
          console.error('Could not update shared live image:', error);
          respond(false, 'Could not update the shared image');
        }
      });

      socket.on('join-room', handleJoinRoom);

      // Leave room handler (supports string roomId or object payload, both 'leave-room' and 'room-leave')
      const handleLeaveRoom = (data: any) => {
        const roomId = typeof data === 'string' ? data : data?.roomId;
        if (!roomId || !socket.rooms.has(roomId)) return;
        roomGrants.delete(roomId);

        const effectiveUserId = userId;
        const effectiveUserName = userName;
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
                'seats.$[].beansReceived': 0,
                broadcastBeanEarnings: [],
              },
            }
          ).then((result) => {
            if (result.modifiedCount) this.emitHomeFeedChanged('room-list');
          }).catch((e) => console.error('Error auto-ending room on broadcaster leave:', e));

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

      socket.on('send-chat-message', async (data: any) => {
        try {
          await postRoomMessage(data.roomId, identity, { id: data.id, text: data.message ?? data.text });
        } catch (error) {
          socket.emit('chat-error', { message: error instanceof Error ? error.message : 'Could not send message' });
        }
      });

      socket.on('send-gift', () => {
        socket.emit('gift-error', { message: 'Use the room gift API to send gifts' });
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
                'seats.$[].beansReceived': 0,
                broadcastBeanEarnings: [],
              },
            }
          );
          this.emitHomeFeedChanged('room-list');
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
      socket.on('pk-invite-send', async (data: any = {}, ack?: (result: any) => void) => {
        const respond = (success: boolean, message?: string) =>
          ack?.({ success, ...(message ? { message } : {}) });
        const targetRoomId = String(data?.targetRoomId || '');
        const senderRoomId = String(data?.senderRoomId || '');
        const inviteId = String(data?.inviteId || `pk_inv_${Date.now()}`);
        if (!targetRoomId || !senderRoomId || !socket.data.isAuthenticated) {
          respond(false, 'Sign in and open both live rooms before challenging');
          return;
        }
        try {
          const [senderRoom, targetRoom] = await Promise.all([
            roomAccessQuery(senderRoomId),
            roomAccessQuery(targetRoomId),
          ]);
          if (!senderRoom?.isLive || !isRoomOwner(senderRoom, identity)) {
            respond(false, 'Only the live host can send a PK challenge');
            return;
          }
          if (!targetRoom?.isLive || targetRoomId === senderRoomId) {
            respond(false, 'That host is no longer live');
            return;
          }
          if ([...activePkSessions.values()].some((session) => [senderRoomId, targetRoomId].includes(session.hostA.roomId) || [senderRoomId, targetRoomId].includes(session.hostB.roomId))) {
            respond(false, 'A host is already in a PK battle');
            return;
          }
          const targetUserId = String(targetRoom.host || targetRoom.owner || '');
          const targetSocketId = broadcasterSockets.get(targetRoomId);
          if (!targetSocketId || !targetUserId) {
            respond(false, 'That host is not available for PK right now');
            return;
          }
        const senderProfile = await User.findById(senderRoom.host || senderRoom.owner).select('fullName avatar equippedFrame').lean();
        const payload = {
          inviteId,
          senderUserId: String(identity.id),
          senderRoomId,
          senderName: senderProfile?.fullName || userName || 'Host',
          senderAvatar: senderProfile?.avatar || null,
          senderFrameUrl: senderProfile?.equippedFrame?.image || null,
          senderAgoraUid: Number(data?.senderAgoraUid) || 0,
          targetUserId,
          targetRoomId,
          durationSeconds: Number(data?.durationSeconds) || 180,
        };
          pendingPkInvites.set(inviteId, {
            ...payload,
            expiresAt: Date.now() + 60_000,
          });
          setTimeout(() => {
            if (pendingPkInvites.get(inviteId)?.expiresAt <= Date.now()) {
              pendingPkInvites.delete(inviteId);
            }
          }, 60_000).unref?.();
          this.io.to(targetSocketId).emit('pk-invite-received', payload);
          respond(true);
        } catch (error) {
          console.error('Could not send PK challenge:', error);
          respond(false, 'Could not send the PK challenge');
        }
      });

      socket.on('pk-invite-cancel', async (data: any) => {
        const inviteId = String(data?.inviteId || '');
        const invite = pendingPkInvites.get(inviteId);
        if (!invite || invite.senderUserId !== String(identity.id || '')) return;
        pendingPkInvites.delete(inviteId);
        const targetUserId = String(invite.targetUserId || '');
        const targetRoomId = String(invite.targetRoomId || '');
        const payload = { inviteId, targetUserId };
        const targetSocketId =
          (targetUserId ? userSockets.get(targetUserId) : undefined) ||
          (targetRoomId ? broadcasterSockets.get(targetRoomId) : undefined);
        if (targetSocketId) {
          this.io.to(targetSocketId).emit('pk-invite-cancelled', payload);
        } else if (targetRoomId) {
          this.io.to(targetRoomId).emit('pk-invite-cancelled', payload);
        }
      });

      socket.on('pk-invite-respond', async (data: any) => {
        const accepted = data?.accepted === true;
        const inviteId = String(data?.inviteId || '');
        const invite = pendingPkInvites.get(inviteId);
        const responderRoomId = String(data?.responderRoomId || '');
        if (!socket.data.isAuthenticated || !invite || invite.expiresAt < Date.now() ||
            invite.targetUserId !== String(identity.id || '') || invite.targetRoomId !== responderRoomId) {
          return;
        }
        const [senderRoom, responderRoom] = await Promise.all([
          roomAccessQuery(invite.senderRoomId),
          roomAccessQuery(responderRoomId),
        ]);
        if (!senderRoom?.isLive || !responderRoom?.isLive || !isRoomOwner(responderRoom, identity)) {
          pendingPkInvites.delete(inviteId);
          return;
        }
        if ([...activePkSessions.values()].some((session) => [invite.senderRoomId, responderRoomId].includes(session.hostA.roomId) || [invite.senderRoomId, responderRoomId].includes(session.hostB.roomId))) {
          pendingPkInvites.delete(inviteId);
          return;
        }
        pendingPkInvites.delete(inviteId);
        const senderUserId = invite.senderUserId;
        const senderRoomId = invite.senderRoomId;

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

        const responderProfile = await User.findById(responderRoom.host || responderRoom.owner).select('fullName avatar equippedFrame').lean();
        const pkId = `pk_${Date.now()}`;
        const durationSeconds = Number(invite.durationSeconds) || 180;
        const agoraUidA = Number(invite.senderAgoraUid) || 0;
        const agoraUidB = Number(data?.responderAgoraUid) || 0;
        let relayUidA = randomInt(1000000000, 2000000000);
        while (relayUidA === agoraUidB) relayUidA = randomInt(1000000000, 2000000000);
        let relayUidB = randomInt(1000000000, 2000000000);
        while (relayUidB === relayUidA || relayUidB === agoraUidA) relayUidB = randomInt(1000000000, 2000000000);
        const session = {
          pkId,
          durationSeconds,
          startedAt: new Date().toISOString(),
          hostA: {
            userId: senderUserId,
            roomId: senderRoomId,
            name: invite.senderName || 'Host A',
            avatar: invite.senderAvatar || null,
            frameUrl: invite.senderFrameUrl || null,
            agoraUid: agoraUidA,
            relayUid: relayUidA,
            seats: senderRoom.seats,
            relaySrcToken: buildPkToken(senderRoomId, 0),
            relayDestToken: buildPkToken(responderRoomId, relayUidA),
            score: 0,
          },
          hostB: {
            userId: String(identity.id || userId),
            roomId: responderRoomId,
            name: responderProfile?.fullName || userName || 'Host B',
            avatar: responderProfile?.avatar || null,
            frameUrl: responderProfile?.equippedFrame?.image || null,
            agoraUid: agoraUidB,
            relayUid: relayUidB,
            seats: responderRoom.seats,
            relaySrcToken: buildPkToken(responderRoomId, 0),
            relayDestToken: buildPkToken(senderRoomId, relayUidB),
            score: 0,
          },
        };
        activePkSessions.set(pkId, session);
        this.schedulePkEnd(session);
        this.emitPkStarted(session);
      });

      socket.on('pk-random-join', async (data: any = {}, ack?: (result: any) => void) => {
        const respond = (success: boolean, message?: string) =>
          ack?.({ success, ...(message ? { message } : {}) });
        const myId = String(identity.id || '');
        const myRoomId = String(data?.roomId || '');
        if (!myRoomId || !socket.data.isAuthenticated) {
          respond(false, 'Sign in before searching for a PK opponent');
          return;
        }
        try {
          const myRoom = await roomAccessQuery(myRoomId);
          if (!myRoom?.isLive || !isRoomOwner(myRoom, identity)) {
            respond(false, 'Only the live host can join random PK matching');
            return;
          }
          if ([...activePkSessions.values()].some((session) => session.hostA.roomId === myRoomId || session.hostB.roomId === myRoomId)) {
            respond(false, 'You are already in a PK battle');
            return;
          }
          const profile = await User.findById(myRoom.host || myRoom.owner).select('fullName avatar equippedFrame').lean();

          let matched: any = null;
          for (const [qId, qEntry] of pkRandomQueue.entries()) {
            if (qId !== myId && qEntry.roomId !== myRoomId &&
                this.io.sockets.sockets.get(qEntry.socketId)?.connected) {
              matched = qEntry;
              pkRandomQueue.delete(qId);
              break;
            }
          }

          if (matched) {
          const matchedRoom = await roomAccessQuery(matched.roomId);
          if (!matchedRoom?.isLive) { respond(false, 'Opponent is no longer live. Please try again.'); return; }
          const pkId = `pk_${Date.now()}`;
          const durationSeconds = Number(data?.durationSeconds) || matched.durationSeconds || 180;
          const agoraUidA = Number(matched.agoraUid) || 0;
          const agoraUidB = Number(data?.agoraUid) || 0;
          let relayUidA = randomInt(1000000000, 2000000000);
          while (relayUidA === agoraUidB) relayUidA = randomInt(1000000000, 2000000000);
          let relayUidB = randomInt(1000000000, 2000000000);
          while (relayUidB === relayUidA || relayUidB === agoraUidA) relayUidB = randomInt(1000000000, 2000000000);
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
              relayUid: relayUidA,
              seats: matchedRoom.seats,
              relaySrcToken: buildPkToken(matched.roomId, 0),
              relayDestToken: buildPkToken(myRoomId, relayUidA),
              score: 0,
            },
            hostB: {
              userId: myId,
              roomId: myRoomId,
              name: profile?.fullName || userName || 'Host',
              avatar: profile?.avatar || null,
              frameUrl: profile?.equippedFrame?.image || null,
              agoraUid: agoraUidB,
              relayUid: relayUidB,
              seats: myRoom.seats,
              relaySrcToken: buildPkToken(myRoomId, 0),
              relayDestToken: buildPkToken(matched.roomId, relayUidB),
              score: 0,
            },
          };
          activePkSessions.set(pkId, session);
          this.schedulePkEnd(session);
          this.emitPkStarted(session);
          respond(true);
          } else {
          pkRandomQueue.set(myId, {
            userId: myId,
            roomId: myRoomId,
            name: profile?.fullName || userName || 'Host',
            avatar: profile?.avatar || null,
            frameUrl: profile?.equippedFrame?.image || null,
            agoraUid: Number(data?.agoraUid) || 0,
            durationSeconds: Number(data?.durationSeconds) || 180,
            socketId: socket.id,
          });
          socket.emit('pk-random-waiting', { roomId: myRoomId });
          respond(true);
          }
        } catch (error) {
          console.error('Could not join random PK matchmaking:', error);
          respond(false, 'Could not start random PK search. Please retry.');
        }
      });

      socket.on('pk-random-leave', async (data: any = {}, ack?: (result: any) => void) => {
        const myId = String(identity.id || '');
        const entry = pkRandomQueue.get(myId);
        const roomId = String(data?.roomId || '');
        let room: any = null;
        try {
          room = roomId ? await roomAccessQuery(roomId) : null;
        } catch (error) {
          console.error('Could not validate PK search cancellation:', error);
          ack?.({ success: false, message: 'Could not cancel PK search. Please retry.' });
          return;
        }
        if (!socket.data.isAuthenticated || !room?.isLive || !isRoomOwner(room, identity)) {
          ack?.({ success: false, message: 'Only the live host can cancel PK search' });
          return;
        }
        if (entry?.socketId !== socket.id || entry?.roomId !== roomId) {
          ack?.({ success: false, message: 'No active PK search to cancel' });
          return;
        }
        pkRandomQueue.delete(myId);
        ack?.({ success: true });
      });

      socket.on('pk-score-update', (data: any) => {
        // Scores are updated only by a committed gift transaction.
        void data;
      });

      socket.on('pk-end', (data: any) => {
        const pkId = String(data?.pkId || '');
        const session = pkId ? activePkSessions.get(pkId) : undefined;
        if (!session || !socket.data.isAuthenticated ||
            ![String(session.hostA.userId), String(session.hostB.userId)].includes(String(identity.id))) return;
        this.endPkSession(pkId, String(data?.reason || 'completed'));
      });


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
            if (data.title || data.cover) this.emitHomeFeedChanged('rooms');
            console.log(`💾 [Socket] Room settings persisted to MongoDB for ${roomId}`);
          }
        } catch (err) {
          console.error('Error handling update-room-settings in socket:', err);
        }
      });

      // [TASK] Invite user to specific seat from Host / Admin only
      socket.on('invite-to-seat', async (data: any, acknowledgement?: (result: { success: boolean }) => void) => {
        const reply = (success: boolean) => {
          if (typeof acknowledgement === 'function') acknowledgement({ success });
        };
        try {
          const roomId = data?.roomId;
          const targetUserId = String(data?.targetUserId || '');
          const seatNumber = Number(data?.seatNumber ?? 1);
          if (!roomId || !targetUserId || !socket.data.isAuthenticated) return reply(false);
          const callerId = String(socket.data.userId || '');
          const room = await Room.findOne({ roomId });
          if (!room || !canManageRoom(room, identity) || !Number.isInteger(seatNumber) || seatNumber <= 0) return reply(false);
          const seat = room.seats.find(s => s.seatNumber === seatNumber && !s.isHost);
          const targetSocketId = userSockets.get(targetUserId);
          const target = targetSocketId ? this.io.sockets.sockets.get(targetSocketId) : undefined;
          if (!seat?.isEmpty || !target?.rooms.has(roomId) || !target.data.isAuthenticated) return reply(false);

          const targetId = String(target.data.userId);
          const expiresAt = new Date(Date.now() + 60_000);
          const saved = await Room.updateOne({
            _id: room._id,
            seats: { $elemMatch: { seatNumber, isEmpty: true, isHost: { $ne: true } } },
          }, {
            $push: { seatInvitations: { $each: [{ userId: targetId, seatNumber, expiresAt }], $slice: -50 } },
            $inc: { __v: 1 },
          });
          if (!saved.modifiedCount || !target.connected || !target.rooms.has(roomId)) return reply(false);
          const invitationPayload = {
            roomId,
            seatNumber,
            targetUserId,
            targetUserName: data?.targetUserName || 'Viewer',
            inviterId: callerId,
            inviterName: userName,
            inviterAvatar: data?.inviterAvatar || '',
            timestamp: new Date().toISOString(),
          };

          target.emit('seat-invitation', invitationPayload);
          reply(true);
        } catch (err) {
          console.error('Error handling invite-to-seat in socket:', err);
          reply(false);
        }
      });

      // [TASK] User declines seat invitation
      socket.on('decline-seat-invitation', async (data: any) => {
        try {
          const { roomId, seatNumber } = data;
          await Room.updateOne({ roomId }, {
            $pull: { seatInvitations: { userId: identity.id, seatNumber } },
            $inc: { __v: 1 },
          });
          this.io.to(roomId).emit('seat-invitation-declined', {
            roomId, seatNumber, targetUserId: identity.id, targetUserName: userName,
          });
        } catch (err) {
          console.error('Error declining seat invitation:', err);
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
            if (this.hasMemberSocket(roomId, effectiveLeavingId)) return;
            const leaveKey = roomId + '_' + effectiveLeavingId;
            const pendingLeave = pendingRoomLeaves.get(leaveKey);
            if (pendingLeave) clearTimeout(pendingLeave);
            const timer = setTimeout(() => {
              pendingRoomLeaves.delete(leaveKey);
              if (!this.hasMemberSocket(roomId, effectiveLeavingId)) {
                this.handleUserLeave(roomId, effectiveLeavingId, effectiveLeavingName, effectiveLeavingAvatar);
              }
            }, disconnectGraceMs);
            timer.unref();
            pendingRoomLeaves.set(leaveKey, timer);
          }
        });

        // Check if broadcaster disconnected and auto-close room in DB
        for (const [rId, bSocketId] of broadcasterSockets.entries()) {
          if (bSocketId === socket.id) {
            broadcasterSockets.delete(rId);
            const timer = setTimeout(async () => {
              if (broadcasterSockets.has(rId)) return;
              try {
                const result = await Room.updateOne(
              { roomId: rId, isLive: true },
              {
                $set: {
                  isLive: false,
                  status: 'ended',
                  endedAt: new Date(),
                  viewers: [],
                  viewerCount: 0,
                  'seats.$[].beansReceived': 0,
                  broadcastBeanEarnings: [],
                },
              }
                );
                if (!result.modifiedCount || broadcasterSockets.has(rId)) return;
                this.emitHomeFeedChanged('room-list');
                this.io.to(rId).emit('stream-ended', { roomId: rId, timestamp: new Date() });
                this.io.emit('live-stream-ended', { roomId: rId, timestamp: new Date() });
              } catch (error) {
                console.error('Error ending disconnected broadcast:', error);
              }
            }, disconnectGraceMs);
            timer.unref();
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
  private hasMemberSocket(roomId: string, userId: string): boolean {
    return [...(roomSockets.get(roomId) ?? [])].some(socketId => {
      const socket = this.io.sockets.sockets.get(socketId);
      return socket?.connected && String(socket.data.userId) === userId;
    });
  }

  public async refreshRoomAdmission(roomId: string) {
    const room = await roomAccessQuery(roomId);
    if (!room) return;
    const denied = new Map<string, string>();
    for (const socketId of roomSockets.get(roomId) ?? []) {
      const socket = this.io.sockets.sockets.get(socketId);
      if (!socket) continue;
      const id = String(socket.data.userId);
      const identity = { id, displayId: socket.data.numericUserId, role: socket.data.role };
      const viewer = socket.data.isAuthenticated && (room.liveAudience === 'followers' || room.liveMinimumAge)
        ? await loadRoomIdentity(id, identity.role).catch(() => identity)
        : identity;
      const denial = roomAccessDenial(room, viewer, socket.data.roomGrants?.get(roomId));
      if (denial) denied.set(id, denial.message);
    }
    for (const [id, message] of denied) this.emitUserKicked(roomId, id, message);
  }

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

    const leaving = new Map<string, string>();
    for (const socketId of roomSockets.get(roomId) ?? []) {
      const socket = this.io.sockets.sockets.get(socketId);
      if (!socket) continue;
      const id = String(socket.data.userId);
      const numericId = String(socket.data.numericUserId || '');
      if (!candidateIds.includes(id) && !candidateIds.includes(numericId)) continue;
      socket.emit('user-kicked', payload);
      socket.leave(roomId);
      socket.data.roomGrants?.delete(roomId);
      roomSockets.get(roomId)?.delete(socketId);
      roomActiveViewers.get(roomId)?.delete(id);
      leaving.set(id, socket.data.userName);
    }
    for (const [id, name] of leaving) this.handleUserLeave(roomId, id, name);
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
    const delta = Number(giftData.pkHostCoins);
    if (Number.isSafeInteger(delta) && delta > 0) {
      for (const session of activePkSessions.values()) {
        const side = session.hostA.roomId === roomId ? 'A' : session.hostB.roomId === roomId ? 'B' : null;
        if (!side) continue;
        const target = side === 'A' ? session.hostA : session.hostB;
        target.score += delta;
        const payload = { pkId: session.pkId, scoreA: session.hostA.score, scoreB: session.hostB.score, deltaCoins: delta, targetSide: side, senderName: giftData.senderName || 'Viewer' };
        this.io.to(session.hostA.roomId).emit('pk-score-updated', payload);
        if (session.hostB.roomId !== session.hostA.roomId) this.io.to(session.hostB.roomId).emit('pk-score-updated', payload);
      }
    }
    if (!this.homeRankingTimer) {
      this.homeRankingTimer = setTimeout(() => {
        this.homeRankingTimer = undefined;
        invalidateRankingsPreview();
        this.emitHomeFeedChanged('rankings');
      }, 5000);
      this.homeRankingTimer.unref();
    }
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
    this.broadcastToRoom(roomId, 'viewer-count-updated', {
      roomId,
      viewerCount: currentViewerCount,
    });

    // 4. Update MongoDB room document exactly once
    Room.updateOne(
      { roomId, status: 'active' },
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

    if (effectiveId) {
      Room.findOneAndUpdate(
        { roomId, status: 'active', 'seats.userId': effectiveId },
        {
          $set: {
            'seats.$[seat].userId': null, 'seats.$[seat].name': 'Empty', 'seats.$[seat].avatar': null,
            'seats.$[seat].avatarFrame': null, 'seats.$[seat].gender': null, 'seats.$[seat].score': '0',
            'seats.$[seat].isMicOn': false, 'seats.$[seat].isEmpty': true, 'seats.$[seat].joinedAt': null,
          },
          $inc: { __v: 1 },
        },
        { arrayFilters: [{ 'seat.userId': effectiveId }], new: true, projection: 'seats' },
      ).then(room => {
        if (room) this.broadcastToRoom(roomId, 'seats-updated', { roomId, seats: room.seats });
      }).catch(error => console.error('Error freeing room seats:', error));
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
  public emitGameCatalogChanged() {
    this.io.emit('games-catalog-changed');
  }

  public emitHomeFeedChanged(section: 'rooms' | 'room-list' | 'banners' | 'countries' | 'rankings') {
    this.io.to('feed:home-chat').emit('home-feed-changed', section);
  }

  public emitHomeCountersChanged(userId: string) {
    const socketId = userSockets.get(userId);
    if (socketId) this.io.to(socketId).emit('home-counters-changed');
  }

  public emitUserStatusUpdated(userId: string, payload?: Record<string, unknown>) {
    const socketId = userSockets.get(String(userId));
    if (socketId) this.io.to(socketId).emit('user-status-updated', payload || {});
  }

  private queueHomeRoomStats(roomId: string, stats: Record<string, unknown>) {
    if (!this.io.sockets.adapter.rooms.get('feed:home-chat')?.size) return;
    this.homeRoomStats.set(roomId, { ...this.homeRoomStats.get(roomId), ...stats, roomId });
    if (this.homeRoomStatsTimer) return;
    this.homeRoomStatsTimer = setTimeout(() => {
      this.homeRoomStatsTimer = undefined;
      const updates = Array.from(this.homeRoomStats.values());
      this.homeRoomStats.clear();
      this.io.to('feed:home-chat').emit('home-room-stats', updates);
    }, 500);
    this.homeRoomStatsTimer.unref();
  }

  public broadcastToRoom(roomId: string, event: string, data: any) {
    this.io.to(roomId).emit(event, {
      ...data,
      timestamp: new Date(),
    });
    if (event === 'viewer-count-updated' && typeof data.viewerCount === 'number') {
      this.queueHomeRoomStats(roomId, { viewerCount: data.viewerCount });
    } else if (event === 'seats-updated' && Array.isArray(data.seats)) {
      for (const session of activePkSessions.values()) {
        const side = session.hostA.roomId === roomId ? session.hostA : session.hostB.roomId === roomId ? session.hostB : null;
        if (!side) continue;
        side.seats = data.seats;
        const opponentRoom = session.hostA.roomId === roomId ? session.hostB.roomId : session.hostA.roomId;
        this.io.to(opponentRoom).emit('pk-seats-updated', { pkId: session.pkId, roomId, seats: data.seats });
      }
      const occupiedSeats = data.seats.filter((seat: any) => !seat.isEmpty || seat.avatar != null || seat.isHost).length;
      const seatAvatars = data.seats.map((seat: any) => seat.avatar)
        .filter((avatar: unknown) => typeof avatar === 'string' && avatar.trim()).slice(0, 3);
      this.queueHomeRoomStats(roomId, { occupiedSeats, seatAvatars });
    }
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
      // A recipient who is already in this conversation room received the
      // room broadcast above. Sending a second targeted copy caused duplicate
      // alerts and duplicate client events while the chat was open.
      const conversationSockets = this.io.sockets.adapter.rooms.get(conversationId);
      if (recipientSocket && !conversationSockets?.has(recipientSocket)) {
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

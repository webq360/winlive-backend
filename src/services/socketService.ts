import { Server as HTTPServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { Room } from '../models/Room';

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';

// Store active socket connections
const userSockets = new Map<string, string>(); // userId -> socketId
const roomSockets = new Map<string, Set<string>>(); // roomId -> Set of socketIds
const broadcasterSockets = new Map<string, string>(); // roomId -> broadcaster socketId

export class SocketService {
  private io: SocketIOServer;

  constructor(server: HTTPServer) {
    this.io = new SocketIOServer(server, {
      cors: {
        origin: (_origin: any, callback: any) => {
          // Allow all origins (mobile apps, web apps, emulators, etc.)
          callback(null, true);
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
    // Authentication middleware (gracefully handles guest / fallback users)
    this.io.use((socket, next) => {
      const token = socket.handshake.auth?.token;
      
      if (token) {
        try {
          const decoded: any = jwt.verify(token, JWT_SECRET);
          socket.data.userId = decoded.id || decoded.userId || decoded._id;
          socket.data.userName = decoded.username || decoded.name || decoded.fullName || 'User';
          return next();
        } catch (error) {
          console.warn('Socket token verification failed, falling back to handshake auth:', error);
        }
      }

      // Guest / Direct fallback identification
      socket.data.userId = socket.handshake.auth?.userId || `user_${socket.id.substring(0, 6)}`;
      socket.data.userName = socket.handshake.auth?.userName || socket.handshake.auth?.name || 'Guest User';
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

        const effectiveUserId = data?.userId || userId;
        const effectiveUserName = data?.userName || userName;

        if (effectiveUserId) {
          userSockets.set(String(effectiveUserId), socket.id);
        }
        if (data?.displayId) {
          userSockets.set(String(data.displayId), socket.id);
        }
        if (data?.hostId) {
          userSockets.set(String(data.hostId), socket.id);
        }
        if (data?.isBroadcaster) {
          broadcasterSockets.set(roomId, socket.id);
          try {
            const roomDoc = await Room.findOne({ roomId });
            if (roomDoc) {
              if (roomDoc.owner) userSockets.set(String(roomDoc.owner), socket.id);
              if (roomDoc.host) userSockets.set(String(roomDoc.host), socket.id);
            }
          } catch (_) {}
        }

        socket.join(roomId);
        
        if (!roomSockets.has(roomId)) {
          roomSockets.set(roomId, new Set());
        }
        roomSockets.get(roomId)?.add(socket.id);

        const currentViewerCount = roomSockets.get(roomId)?.size || 1;
        console.log(`✅ User ${effectiveUserName} (${effectiveUserId}) joined room ${roomId}. Viewers: ${currentViewerCount}`);
        
        // Notify others in room
        this.io.to(roomId).emit('user-joined', {
          userId: effectiveUserId,
          userName: effectiveUserName,
          roomId,
          viewerCount: currentViewerCount,
          timestamp: new Date(),
        });

        // Broadcast updated viewer count
        this.io.to(roomId).emit('viewer-count-updated', {
          roomId,
          viewerCount: currentViewerCount,
        });

        this.io.to(roomId).emit('system-message', {
          roomId,
          type: 'join',
          userId: effectiveUserId,
          userName: effectiveUserName,
          viewerCount: currentViewerCount,
          timestamp: new Date(),
        });
      };

      socket.on('join-room', handleJoinRoom);
      socket.on('room-join', handleJoinRoom);

      // Leave room handler (supports string roomId or object payload, both 'leave-room' and 'room-leave')
      const handleLeaveRoom = (data: any) => {
        const roomId = typeof data === 'string' ? data : data?.roomId;
        if (!roomId) return;

        const effectiveUserId = data?.userId || userId;
        const effectiveUserName = data?.userName || userName;

        socket.leave(roomId);
        roomSockets.get(roomId)?.delete(socket.id);
        const currentViewerCount = roomSockets.get(roomId)?.size || 0;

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

        console.log(`❌ User ${effectiveUserName} left room ${roomId}. Remaining viewers: ${currentViewerCount}`);
        
        this.io.to(roomId).emit('user-left', {
          userId: effectiveUserId,
          userName: effectiveUserName,
          roomId,
          viewerCount: currentViewerCount,
          timestamp: new Date(),
        });

        this.io.to(roomId).emit('viewer-count-updated', {
          roomId,
          viewerCount: currentViewerCount,
        });
      };

      socket.on('leave-room', handleLeaveRoom);
      socket.on('room-leave', handleLeaveRoom);

      // Real-time Chat Messages (handles send-chat-message, chat-message, send-message)
      const handleChatMessage = async (data: any) => {
        try {
          const roomId = typeof data === 'object' ? data?.roomId : null;
          const message = typeof data === 'object' ? (data?.message || data?.text) : null;
          if (!roomId || !message) {
            console.warn(`⚠️ [Socket] Received invalid chat payload:`, data);
            return;
          }

          const chatPayload = {
            roomId,
            userId: data?.userId || userId,
            userName: data?.userName || data?.user || userName,
            avatar: data?.avatar || null,
            message: String(message).trim(),
            timestamp: new Date(),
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
                    id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                    user: chatPayload.userName,
                    userId: chatPayload.userId,
                    avatar: chatPayload.avatar,
                    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                    text: chatPayload.message,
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
      socket.on('chat-message', handleChatMessage);
      socket.on('send-message', handleChatMessage);

      // Real-time Virtual Gifts
      socket.on('send-gift', (data: any) => {
        const roomId = data?.roomId;
        if (!roomId) return;

        const giftPayload = {
          roomId,
          senderId: data?.senderId || userId,
          senderName: data?.senderName || data?.userName || userName,
          senderAvatar: data?.senderAvatar || data?.avatar || null,
          giftId: data?.giftId || 'gift',
          giftName: data?.giftName || 'Gift',
          icon: data?.icon || '🎁',
          coins: data?.coins || 10,
          count: data?.count || 1,
          timestamp: new Date(),
        };

        this.io.to(roomId).emit('gift-received', giftPayload);
        this.io.to(roomId).emit('gift-sent', giftPayload);
        console.log(`🎁 [Room ${roomId}] Gift ${giftPayload.giftName} sent by ${giftPayload.senderName}`);
      });

      // Broadcaster End Stream Event
      socket.on('end-stream', async (data: any) => {
        const roomId = typeof data === 'string' ? data : data?.roomId;
        if (!roomId) return;

        broadcasterSockets.delete(roomId);

        try {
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

      // Leave seat event from user
      socket.on('leave-seat', async (data: any) => {
        try {
          const roomId = data?.roomId;
          const seatNumber = Number(data?.seatNumber);
          const leaveUserId = String(data?.userId || socket.data.userId || userId);
          if (!roomId || isNaN(seatNumber)) return;

          const room = await Room.findOne({ roomId });
          if (room && room.seats) {
            const seat = room.seats.find((s: any) => s.seatNumber === seatNumber);
            if (seat && (String(seat.userId) === leaveUserId || !seat.userId)) {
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
              console.log(`🪑 User ${leaveUserId} left seat ${seatNumber} in room ${roomId}`);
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

      // Disconnect event
      socket.on('disconnect', () => {
        for (const [key, sId] of userSockets.entries()) {
          if (sId === socket.id) {
            userSockets.delete(key);
          }
        }
        console.log(`🔴 User disconnected: ${userName} (${userId})`);

        // Remove from all rooms
        roomSockets.forEach((sockets, roomId) => {
          if (sockets.has(socket.id)) {
            sockets.delete(socket.id);
            const currentViewerCount = sockets.size;
            this.io.to(roomId).emit('user-left', {
              userId,
              userName,
              roomId,
              viewerCount: currentViewerCount,
              timestamp: new Date(),
            });
            this.io.to(roomId).emit('viewer-count-updated', {
              roomId,
              viewerCount: currentViewerCount,
            });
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
  public emitUserKicked(roomId: string, userId: string, reason?: string) {
    const userSocketId = userSockets.get(userId);
    
    if (userSocketId) {
      this.io.to(userSocketId).emit('user-kicked', {
        roomId,
        reason: reason || 'You have been removed from the room',
        timestamp: new Date(),
      });
      console.log(`🔴 User ${userId} kicked from room ${roomId}`);
    }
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
   * Emit system message (join/leave) to room
   */
  public emitSystemMessage(roomId: string, messageType: 'join' | 'leave', userData: any) {
    this.io.to(roomId).emit('system-message', {
      roomId,
      type: messageType,
      ...userData,
      timestamp: new Date(),
    });
    console.log(`📨 System message (${messageType}) in room ${roomId}: ${userData.userName}`);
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
}

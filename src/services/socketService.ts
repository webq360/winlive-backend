import { Server as HTTPServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';

// Store active socket connections
const userSockets = new Map<string, string>(); // userId -> socketId
const roomSockets = new Map<string, Set<string>>(); // roomId -> Set of socketIds

export class SocketService {
  private io: SocketIOServer;

  constructor(server: HTTPServer) {
    this.io = new SocketIOServer(server, {
      cors: {
        origin: [
          process.env.ADMIN_DASHBOARD_URL || 'http://localhost:3000',
          process.env.MOBILE_APP_URL || 'https://winlive-backend.vercel.app',
          'http://localhost:3000',
          'http://localhost:8081',
          'https://winlive-backend.vercel.app',

          /^http:\/\/192\.168\.\d+\.\d+:\d+$/,
        ],
        credentials: true,
      },
      transports: ['websocket', 'polling'],
    });

    // Setup middleware
    this.setupMiddleware();
    
    // Setup connection handlers
    this.setupConnections();
  }

  private setupMiddleware() {
    // Authentication middleware
    this.io.use((socket, next) => {
      const token = socket.handshake.auth.token;
      
      if (!token) {
        return next(new Error('Authentication error: No token provided'));
      }

      try {
        const decoded: any = jwt.verify(token, JWT_SECRET);
        socket.data.userId = decoded.id;
        socket.data.userName = decoded.username;
        next();
      } catch (error) {
        next(new Error('Authentication error: Invalid token'));
      }
    });
  }

  private setupConnections() {
    this.io.on('connection', (socket: Socket) => {
      const userId = socket.data.userId;
      const userName = socket.data.userName;

      console.log(`📱 User connected: ${userName} (${userId}) - Socket: ${socket.id}`);
      
      // Store socket mapping
      userSockets.set(userId, socket.id);

      // Join room event
      socket.on('join-room', (roomId: string) => {
        socket.join(roomId);
        
        if (!roomSockets.has(roomId)) {
          roomSockets.set(roomId, new Set());
        }
        roomSockets.get(roomId)?.add(socket.id);

        console.log(`✅ User ${userName} joined room ${roomId}`);
        
        // Notify others in room
        this.io.to(roomId).emit('user-joined', {
          userId,
          userName,
          roomId,
          timestamp: new Date(),
        });
      });

      // Leave room event
      socket.on('leave-room', (roomId: string) => {
        socket.leave(roomId);
        roomSockets.get(roomId)?.delete(socket.id);

        console.log(`❌ User ${userName} left room ${roomId}`);
        
        this.io.to(roomId).emit('user-left', {
          userId,
          userName,
          roomId,
          timestamp: new Date(),
        });
      });

      // Listen for mic-request acknowledgment
      socket.on('mic-request-received', (data: any) => {
        console.log(`📢 Owner ${userName} acknowledged mic request from ${data.userId}`);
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
        userSockets.delete(userId);
        console.log(`🔴 User disconnected: ${userName} (${userId})`);

        // Remove from all rooms
        roomSockets.forEach((sockets, roomId) => {
          if (sockets.has(socket.id)) {
            sockets.delete(socket.id);
            this.io.to(roomId).emit('user-left', {
              userId,
              userName,
              roomId,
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
      console.log(`📢 Mic request sent to owner ${ownerId}`);
    } else {
      console.log(`⚠️ Owner ${ownerId} not connected`);
    }
  }

  /**
   * Emit mic approval to user
   */
  public emitMicApproved(roomId: string, userId: string, seatNumber: number) {
    const userSocketId = userSockets.get(userId);
    
    if (userSocketId) {
      this.io.to(userSocketId).emit('mic-approved', {
        roomId,
        seatNumber,
        timestamp: new Date(),
      });
      console.log(`✅ Mic approved for user ${userId}`);
    }
  }

  /**
   * Emit mic rejection to user
   */
  public emitMicRejected(roomId: string, userId: string, reason?: string) {
    const userSocketId = userSockets.get(userId);
    
    if (userSocketId) {
      this.io.to(userSocketId).emit('mic-rejected', {
        roomId,
        reason: reason || 'Your mic request was rejected',
        timestamp: new Date(),
      });
      console.log(`❌ Mic rejected for user ${userId}`);
    }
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

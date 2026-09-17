import express, { Application } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import http from 'http';
import { connectDB } from './config/database';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { SocketService } from './services/socketService';
import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import agencyRoutes from './routes/agencyRoutes';
import roomRoutes from './routes/roomRoutes';
import messageRoutes from './routes/messageRoutes';
import momentRoutes from './routes/momentRoutes';
import imageRoutes from './routes/imageRoutes';

// Load environment variables
dotenv.config();

// Create Express app
const app: Application = express();

// Create HTTP server for Socket.io
const httpServer = http.createServer(app);

// Initialize Socket.io
let socketService: SocketService;

// Environment variables
const PORT = process.env.PORT || 5000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// [TASK#8] Middleware for request logging and audit trail
const requestLogger = (req: any, res: any, next: any) => {
  const startTime = Date.now();
  const requestId = `${Date.now()}-${Math.random().toString(36).substring(7)}`;
  
  // Store request metadata in res locals
  res.locals.requestId = requestId;
  res.locals.startTime = startTime;
  res.locals.userId = req.user?.id;
  res.locals.method = req.method;
  res.locals.path = req.path;
  
  // Log sensitive operations
  const sensitiveOperations = ['/api/rooms', '/api/users', '/api/gifts', '/api/gifts'];
  if (sensitiveOperations.some(op => req.path.startsWith(op))) {
    console.log(`[REQ-${requestId}] ${req.method} ${req.path} | User: ${req.user?.id || 'anonymous'}`);
  }
  
  // Log response when finished
  const originalJson = res.json.bind(res);
  res.json = (data: any) => {
    const duration = Date.now() - startTime;
    const statusCode = res.statusCode;
    
    // Log response
    if (sensitiveOperations.some(op => req.path.startsWith(op)) || statusCode >= 400) {
      console.log(`[RES-${requestId}] ${statusCode} in ${duration}ms | Success: ${data?.success}`);
    }
    
    return originalJson(data);
  };
  
  next();
};

// Middleware
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(requestLogger); // [TASK#8] Add request logging BEFORE CORS
app.use(
  cors({
    origin: [
      process.env.ADMIN_DASHBOARD_URL || 'http://localhost:3000',
      process.env.MOBILE_APP_URL || 'https://winlive-backend.vercel.app',
      'http://localhost:3000',
      'http://localhost:8081',
      'http://192.168.0.104:5000',  // Allow device access
      'https://winlive-backend.vercel.app',
      /^http:\/\/192\.168\.\d+\.\d+:\d+$/,  // Allow any local IP
    ],
    credentials: true,
  })
);

// Health check route
app.get('/health', (_req: any, res: any) => {
  res.json({
    success: true,
    message: 'Server is running',
    environment: NODE_ENV,
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/agencies', agencyRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/moments', momentRoutes);
app.use('/api/images', imageRoutes);

// Serve uploaded images statically
app.use('/uploads/images', express.static(path.join(__dirname, '../uploads/images'), {
  maxAge: '1y',
  etag: false,
}));

// 404 Handler
app.use(notFoundHandler);

// Error Handler
app.use(errorHandler);

// Start Server
const startServer = async () => {
  try {
    // Connect to MongoDB
    await connectDB();

    // Initialize Socket.io
    socketService = new SocketService(httpServer);
    
    // Make socket service available globally for controllers
    (global as any).socketService = socketService;

    // Listen on port (0.0.0.0 allows connections from emulators and mobile devices)
    httpServer.listen(Number(PORT), '0.0.0.0', () => {
      console.log(`
╔════════════════════════════════════════╗
║   WinLive Backend Server Started       ║
╠════════════════════════════════════════╣
║ 🌍 Environment: ${NODE_ENV.padEnd(30)} ║
║ 🚀 Server: http://localhost:${PORT.toString().padEnd(28)} ║
║ 📡 API: http://localhost:${PORT.toString().padEnd(25)}/api ║
║ 💾 Database: MongoDB Connected ✅      ║
║ 🔌 WebSocket: Connected ✅             ║
╚════════════════════════════════════════╝
      `);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();

// Handle uncaught exceptions
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

export default app;

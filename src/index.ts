import express, { Application } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { connectDB } from './config/database';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import agencyRoutes from './routes/agencyRoutes';
import roomRoutes from './routes/roomRoutes';
import messageRoutes from './routes/messageRoutes';
import momentRoutes from './routes/momentRoutes';

// Load environment variables
dotenv.config();

// Create Express app
const app: Application = express();

// Environment variables
const PORT = process.env.PORT || 5000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// Middleware
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(
  cors({
    origin: [
      process.env.ADMIN_DASHBOARD_URL || 'http://localhost:3000',
      process.env.MOBILE_APP_URL || 'http://localhost:8081',
      'http://localhost:3000',
      'http://localhost:8081',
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

// 404 Handler
app.use(notFoundHandler);

// Error Handler
app.use(errorHandler);

// Start Server
const startServer = async () => {
  try {
    // Connect to MongoDB
    await connectDB();

    // Listen on port (0.0.0.0 allows connections from emulators and mobile devices)
    app.listen(Number(PORT), '0.0.0.0', () => {
      console.log(`
╔════════════════════════════════════════╗
║   WinLive Backend Server Started       ║
╠════════════════════════════════════════╣
║ 🌍 Environment: ${NODE_ENV.padEnd(30)} ║
║ 🚀 Server: http://localhost:${PORT.toString().padEnd(28)} ║
║ 📡 API: http://localhost:${PORT.toString().padEnd(25)}/api ║
║ 💾 Database: MongoDB Connected ✅      ║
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

import 'dotenv/config';
import express, { Application } from 'express';
import cors from 'cors';
import path from 'path';
import http from 'http';
import { connectDB } from './config/database';
import { startInternationalRateSync } from './services/internationalRates';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createRedisRateLimiting, getTrustProxy } from './middleware/rateLimit';
import { initializeLiveness } from './services/liveness';
import { initializePortalServices, closePortalServices, createPortalRouter, portalMutationNotifications } from './services/portalSession';
import { authMiddleware } from './middleware/auth';
import { SocketService } from './services/socketService';
import { Admin } from './models/Admin';
import { User } from './models/User';
import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import agencyRoutes from './routes/agencyRoutes';
import roomRoutes from './routes/roomRoutes';
import messageRoutes from './routes/messageRoutes';
import momentRoutes from './routes/momentRoutes';
import imageRoutes from './routes/imageRoutes';
import engagementRoutes from './routes/engagementRoutes';
import contentRoutes from './routes/contentRoutes';
import bdRoutes from './routes/bdRoutes';
import bdmRoutes from './routes/bdmRoutes';
import coinSellerRoutes from './routes/coinSellerRoutes';
import gameRoutes from './routes/gameRoutes';
import levelRoutes from './routes/levelRoutes';
import roleRoutes from './routes/roleRoutes';
import vipRoutes from './routes/vipRoutes';
import safetySupportRoutes from './routes/safetySupportRoutes';
import adminProfileRoutes from './routes/adminProfileRoutes';
import coinPlanRoutes from './routes/coinPlanRoutes';
import currencyRoutes from './routes/currencyRoutes';
import withdrawalRoutes from './routes/withdrawalRoutes';
import rechargeRoutes from './routes/rechargeRoutes';
import dashboardRoutes from './routes/dashboardRoutes';
import storeRoutes from './routes/storeRoutes';
import eventRoutes from './routes/eventRoutes';
import walletRoutes from './routes/walletRoutes';
import paymentMethodRoutes from './routes/paymentMethodRoutes';
import hashtagRoutes from './routes/hashtagRoutes';
import countryRoutes from './routes/countryRoutes';
import languageRoutes from './routes/languageRoutes';
import aboutUsRoutes from './routes/aboutUsRoutes';
import dailyTaskRoutes from './routes/dailyTaskRoutes';
import rankingRoutes from './routes/rankingRoutes';
import employeeRoutes from './routes/employeeRoutes';
import userDashboardRoutes from './routes/userDashboardRoutes';
import settingRoutes from './routes/settingRoutes';
import thirdPartyBillRoutes from './routes/thirdPartyBillRoutes';
import screenProofRoutes from './routes/screenProofRoutes';
import salaryRoutes from './routes/salaryRoutes';
import { getMomentWebPreview } from './controllers/momentController';

// Ensure critical environment variables exist
if (!process.env.MONGODB_URI && !process.env.MONGO_URI) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: MONGODB_URI must be configured in production.');
  }
  console.warn('⚠️  MONGODB_URI not found in environment. Using local development database.');
  process.env.MONGODB_URI = 'mongodb://localhost:27017/winlive';
}

if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  throw new Error('FATAL: JWT_SECRET must be configured in production.');
}

// Create Express app
const app: Application = express();
app.set('trust proxy', getTrustProxy());
const rateLimiting = createRedisRateLimiting();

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
app.use(requestLogger); // [TASK#8] Add request logging BEFORE CORS
app.use(
  cors({
    origin: [
      // Production URLs
      'https://admin.winlive.tech',
      'https://winlive-admin.vercel.app',
      'https://winlive-backend.vercel.app',
      
      // Environment variables
      process.env.ADMIN_DASHBOARD_URL || 'http://localhost:3000',
      process.env.MOBILE_APP_URL || 'http://localhost:8081',
      
      // Local development
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:5000',
      'http://localhost:8081',
      'http://localhost:8080',
      
      // Local network access
      'http://10.0.2.2:5000',
      'http://10.0.2.2:3000',
      
      // Allow local development origins, including browsers opened via a loopback IP.
      ...(process.env.NODE_ENV !== 'production'
        ? [
            /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/,
            /^http:\/\/192\.168\.\d+\.\d+:\d+$/,
            /^http:\/\/10\.\d+\.\d+\.\d+:\d+$/,
          ]
        : []),
    ],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Room-Access'],
    exposedHeaders: ['Content-Range', 'X-Content-Range', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
    preflightContinue: false,
    optionsSuccessStatus: 200,
  })
);

// Reject excess requests before parsing potentially large request bodies.
app.use(rateLimiting.middleware);
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(portalMutationNotifications);
app.use('/api/portal', createPortalRouter(authMiddleware));

// Health check route
app.get(['/health', '/api/health'], (_req: any, res: any) => {
  res.json({
    success: true,
    message: 'Server is running',
    environment: NODE_ENV,
  });
});

// Public Moments Deep Link & Web Preview (Direct share link)
app.get('/moments/:id', getMomentWebPreview);

// A browser landing page is needed when the app is not yet installed.
app.get('/live/:roomId', (req, res) => {
  const roomId = String(req.params.roomId || '');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(roomId)) { res.status(400).send('Invalid live link'); return; }
  const referrer = `live_room=${roomId}`;
  const store = `https://play.google.com/store/apps/details?id=com.webq.winlive&referrer=${encodeURIComponent(referrer)}`;
  const appLink = `winlive://live/${encodeURIComponent(roomId)}`;
  const intent = `intent://live/${encodeURIComponent(roomId)}#Intent;scheme=winlive;package=com.webq.winlive;S.browser_fallback_url=${encodeURIComponent(store)};end`;
  res.set('Cache-Control', 'no-store');
  res.type('html').send(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Join a WinLive stream</title><style>body{background:#100d1b;color:#fff;font:16px system-ui;max-width:480px;margin:15vh auto;padding:24px}a{display:block;padding:16px;margin:14px 0;border-radius:14px;text-align:center;text-decoration:none;background:#d32079;color:white;font-weight:700}.secondary{background:#292335}p{color:#ddd;line-height:1.5}</style></head><body><h1>Join the live on WinLive</h1><p>Open WinLive to watch. If you don't have the app, install it and sign in first.</p><a id="open" href="${appLink}">Open WinLive</a><a class="secondary" href="${store}">Install on Google Play</a><script>if (/Android/i.test(navigator.userAgent)) document.getElementById('open').href=${JSON.stringify(intent)};</script></body></html>`);
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/agencies', agencyRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/moments', momentRoutes);
app.use('/api/content/posts', momentRoutes);
app.use('/api/images', imageRoutes);
app.use('/api/engagement', engagementRoutes);
app.use('/api/gifts', engagementRoutes);
app.use('/api/reactions', engagementRoutes);
app.use('/api/content', contentRoutes);
app.use('/api/bd', bdRoutes);
app.use('/api/bdm', bdmRoutes);
app.use('/api/coin-sellers', coinSellerRoutes);
app.use('/api/games', gameRoutes);
app.use('/api/levels', levelRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/vip', vipRoutes);
app.use('/api/safety', safetySupportRoutes);
app.use('/api/support', safetySupportRoutes);
app.use('/api/admin', adminProfileRoutes);
app.use('/api/coin-plans', coinPlanRoutes);
app.use('/api/packages', coinPlanRoutes);
app.use('/api/finance/coin-packages', coinPlanRoutes);
app.use('/api/currencies', currencyRoutes);
app.use('/api/settings/currency', currencyRoutes);
app.use('/api/settings', settingRoutes);
app.use('/api/third-party-bills', thirdPartyBillRoutes);
app.use('/api/screen-proofs', screenProofRoutes);
app.use('/api/withdrawals', withdrawalRoutes);
app.use('/api/finance/withdrawals', withdrawalRoutes);
app.use('/api/recharges', rechargeRoutes);
app.use('/api/finance/recharge', rechargeRoutes);
app.use('/api/topups', rechargeRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/content/events', eventRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/payment-methods', paymentMethodRoutes);
app.use('/api/finance/payment-methods', paymentMethodRoutes);
app.use('/api/content/hashtags', hashtagRoutes);
app.use('/api/hashtags', hashtagRoutes);
app.use('/api/countries', countryRoutes);
app.use('/api/app-management/countries', countryRoutes);
app.use('/api/languages', languageRoutes);
app.use('/api/app-management/languages', languageRoutes);
app.use('/api/about-us', aboutUsRoutes);
app.use('/api/app-management/about-us', aboutUsRoutes);
app.use('/api/daily-tasks', dailyTaskRoutes);
app.use('/api/app-management/daily-tasks', dailyTaskRoutes);
app.use('/api/rankings', rankingRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/employees', employeeRoutes); // Fallback alias
app.use('/api/salary', salaryRoutes);
app.use('/api/user/dashboard', userDashboardRoutes);
app.use('/user/dashboard', userDashboardRoutes); // Fallback alias

// Serve uploaded media directly from local hosting (/uploads/*)
app.use('/uploads', (_req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}, express.static(path.join(__dirname, '../uploads'), {
  maxAge: '1y',
  etag: false,
}));

// 404 Handler
app.use(notFoundHandler);

// Error Handler
app.use(errorHandler);

// Initialize default admin user on startup only when explicitly configured via env
async function initializeDefaultAdmin() {
  try {
    const adminEmail = (process.env.DEFAULT_ADMIN_EMAIL || process.env.ADMIN_EMAIL)?.trim().toLowerCase();
    const adminPassword = (process.env.DEFAULT_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD)?.trim();
    if (!adminEmail || !adminPassword) {
      return;
    }

    const existingAdmin =
      (await Admin.findOne({ email: adminEmail }).select('+password')) ??
      (await Admin.findOne({ role: 'superadmin' }).sort({ createdAt: 1 }).select('+password'));

    if (!existingAdmin) {
      const newAdmin = new Admin({
        name: process.env.DEFAULT_ADMIN_NAME?.trim() || 'Platform Owner',
        email: adminEmail,
        password: adminPassword,
        phone: process.env.DEFAULT_ADMIN_PHONE?.trim() || '',
        role: 'superadmin',
        roleTitle: 'Chief Executive & System Owner',
        bio: 'Platform Owner & Super Administrator at WinLive.',
        permissions: ['all', 'users_manage', 'hosts_manage', 'finance_manage', 'settings_manage', 'moderation_manage'],
        status: 'active',
      });
      await newAdmin.save();
      console.log('✅ Created default superadmin:', adminEmail);
      return;
    }

    const emailChanged = existingAdmin.email !== adminEmail;
    const passwordMatches = await existingAdmin.comparePassword(adminPassword).catch(() => false);
    const needsActivation = existingAdmin.status !== 'active';

    if (emailChanged || !passwordMatches || needsActivation) {
      existingAdmin.email = adminEmail;
      if (!passwordMatches) {
        existingAdmin.password = adminPassword;
      }
      existingAdmin.status = 'active';
      await existingAdmin.save();
      console.log('✅ Synced superadmin credentials from .env:', adminEmail);
    }
  } catch (error) {
    console.error('⚠️ Failed to initialize admin user:', error);
  }
}

async function initializeDefaultOwnerUser() {
  try {
    const ownerEmail = (process.env.DEFAULT_ADMIN_EMAIL || process.env.ADMIN_EMAIL)?.trim().toLowerCase();
    const ownerPassword = (process.env.DEFAULT_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD)?.trim();
    const ownerUserId = Number(process.env.DEFAULT_OWNER_USER_ID || 110000);
    if (!ownerEmail || !ownerPassword || !Number.isFinite(ownerUserId)) {
      return;
    }

    const ownerById = await User.findOne({ userId: ownerUserId }).select('+password');
    const ownerByEmail = await User.findOne({ email: ownerEmail }).select('+password');
    const targetOwner = ownerById ?? ownerByEmail;

    if (!targetOwner) {
      const baseUsername = 'winlive_owner';
      const usernameTaken = await User.exists({ username: baseUsername });
      const newOwner = new User({
        userId: ownerUserId,
        username: usernameTaken ? `${baseUsername}_${ownerUserId}` : baseUsername,
        fullName: process.env.DEFAULT_ADMIN_NAME?.trim() || 'WIN LIVE OWNER',
        email: ownerEmail,
        password: ownerPassword,
        status: 'active',
        isEmailVerified: true,
        isVerifiedHost: true,
        verificationStatus: 'verified',
      });
      await newOwner.save();
      console.log(`✅ Created platform owner app user (${ownerUserId}):`, ownerEmail);
      return;
    }

    // If another user already holds ownerEmail while ownerById is the canonical 110000 owner, skip email overwrite to avoid duplicate-key conflict
    const emailConflict = Boolean(ownerById && ownerByEmail && String(ownerById._id) !== String(ownerByEmail._id));
    const userIdChanged = targetOwner.userId !== ownerUserId && !ownerById;
    const emailChanged = !emailConflict && targetOwner.email !== ownerEmail;
    const passwordMatches = await targetOwner.comparePassword(ownerPassword).catch(() => false);
    const needsStatusOrVerify = targetOwner.status !== 'active' || !targetOwner.isEmailVerified || !targetOwner.isVerifiedHost;

    if (userIdChanged || emailChanged || !passwordMatches || needsStatusOrVerify) {
      if (userIdChanged) targetOwner.userId = ownerUserId;
      if (emailChanged) targetOwner.email = ownerEmail;
      if (!passwordMatches) targetOwner.password = ownerPassword;
      targetOwner.status = 'active';
      targetOwner.isEmailVerified = true;
      targetOwner.isVerifiedHost = true;
      targetOwner.verificationStatus = 'verified';
      await targetOwner.save();
      console.log(`✅ Synced platform owner app user (${targetOwner.userId}) from .env:`, targetOwner.email);
    }
  } catch (error) {
    console.error('⚠️ Failed to initialize platform owner app user:', error);
  }
}

// Start Server
const startServer = async () => {
  try {
    await rateLimiting.initialize();
    // Connect to MongoDB
    await connectDB();
    initializeLiveness(rateLimiting.getClient());
    await initializePortalServices(rateLimiting.getClient());
    startInternationalRateSync();
    
    // Initialize default admin user & platform owner app user
    await initializeDefaultAdmin();
    await initializeDefaultOwnerUser();

    // Initialize Socket.io
    socketService = new SocketService(httpServer);
    app.set('socketService', socketService);
    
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
    closePortalServices();
    rateLimiting.close();
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    closePortalServices();
    rateLimiting.close();
    httpServer.close();
    process.exit(0);
  });
}

// Handle uncaught exceptions
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

export default app;

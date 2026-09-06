# WinLive Backend API

Node.js + TypeScript + MongoDB backend for WinLive social entertainment platform.

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- MongoDB 5+
- npm or yarn

### Installation

1. **Install dependencies**
```bash
npm install
```

2. **Setup environment variables**
```bash
cp .env.example .env
# Edit .env with your configuration
```

3. **Start MongoDB** (if local)
```bash
mongod
```

4. **Run development server**
```bash
npm run dev
```

Server will start at `http://localhost:5000`

### Build & Production

```bash
# Build TypeScript
npm run build

# Run production
npm start

# Lint code
npm run lint

# Format code
npm run format
```

---

## 📁 Project Structure

```
src/
├── config/           # Configuration files (database, etc.)
├── controllers/      # Route handlers
├── middleware/       # Express middleware
├── models/          # Mongoose schemas
├── routes/          # API routes
├── services/        # Business logic (for future)
├── types/           # TypeScript types
├── utils/           # Utility functions
└── index.ts         # Main entry point
```

---

## 🔐 Authentication API

### User Registration
```http
POST /api/auth/user/register
Content-Type: application/json

{
  "username": "john_doe",
  "email": "john@example.com",
  "password": "SecurePass123",
  "phone": "+1-555-0101"
}
```

**Response (201):**
```json
{
  "success": true,
  "message": "User registered successfully",
  "data": {
    "user": {
      "_id": "...",
      "username": "john_doe",
      "email": "john@example.com",
      "level": 1,
      "coins": 0,
      "followers": 0,
      "vipStatus": "none",
      "status": "active",
      "joinedDate": "2024-01-15T10:00:00Z"
    },
    "tokens": {
      "accessToken": "eyJhbGc...",
      "refreshToken": "eyJhbGc..."
    }
  }
}
```

---

### User Login
```http
POST /api/auth/user/login
Content-Type: application/json

{
  "email": "john@example.com",
  "password": "SecurePass123"
}
```

**Response (200):**
```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "user": { ... },
    "tokens": { ... }
  }
}
```

---

### Admin Login
```http
POST /api/auth/admin/login
Content-Type: application/json

{
  "email": "admin@example.com",
  "password": "SecureAdminPass123"
}
```

---

### Get Current User
```http
GET /api/auth/user/me
Authorization: Bearer <accessToken>
```

**Response (200):**
```json
{
  "success": true,
  "message": "User fetched successfully",
  "data": { ... }
}
```

---

### User Logout
```http
POST /api/auth/user/logout
Authorization: Bearer <accessToken>
```

---

## 🔑 JWT Token Usage

All protected routes require:
```http
Authorization: Bearer <accessToken>
```

Token expires in **7 days**. Use `refreshToken` to get new access token.

---

## 📝 Data Models

### User Schema
```typescript
{
  username: string (unique, 3-30 chars)
  email: string (unique, valid email)
  password: string (hashed, min 6 chars)
  phone?: string
  avatar?: string
  level: number (1-99, default: 1)
  coins: number (default: 0)
  followers: number (default: 0)
  vipStatus: 'none' | 'silver' | 'gold' | 'platinum'
  status: 'active' | 'inactive' | 'banned'
  isEmailVerified: boolean
  isPhoneVerified: boolean
  joinedDate: Date
  lastActive: Date
  createdAt: Date
  updatedAt: Date
}
```

### Admin Schema
```typescript
{
  name: string (2-50 chars)
  email: string (unique, valid email)
  password: string (hashed, min 8 chars)
  role: 'superadmin' | 'admin' | 'moderator'
  permissions: string[]
  status: 'active' | 'inactive'
  lastLogin?: Date
  createdAt: Date
  updatedAt: Date
}
```

---

## 🛡️ Security Features

- ✅ Password hashing with bcryptjs
- ✅ JWT authentication
- ✅ Input validation
- ✅ CORS protection
- ✅ SQL injection prevention (via Mongoose)
- ✅ Rate limiting ready (to be added)
- ✅ Environment variables for secrets

---

## 📊 HTTP Status Codes

| Code | Meaning |
|------|---------|
| 200 | OK - Success |
| 201 | Created - Resource created |
| 400 | Bad Request - Validation error |
| 401 | Unauthorized - Invalid token |
| 403 | Forbidden - No permission |
| 404 | Not Found - Resource not found |
| 409 | Conflict - Duplicate entry |
| 500 | Server Error |

---

## 🚧 Future Features

- [ ] Password reset/forgot password
- [ ] Email verification
- [ ] Refresh token rotation
- [ ] Rate limiting
- [ ] API documentation (Swagger)
- [ ] Unit tests
- [ ] Integration tests
- [ ] Payment integration
- [ ] WebSocket for real-time features
- [ ] File upload (images, videos)

---

## 🐛 Troubleshooting

### MongoDB Connection Error
- Ensure MongoDB is running: `mongod`
- Check connection string in `.env`
- Check firewall/network access

### Token Errors
- Ensure token is included in `Authorization: Bearer <token>`
- Check token expiration
- Token format should be: `Bearer eyJ...`

### CORS Errors
- Check frontend URL in `.env`
- Ensure credentials: true in CORS config
- Verify domain is whitelisted

---

## 📞 Support

For issues or questions, please check:
1. Project documentation
2. MongoDB connection
3. Environment variables setup

---

## 📄 License

MIT - See LICENSE file

---

**Backend Ready! Next: Connect to Frontend Apps** 🚀

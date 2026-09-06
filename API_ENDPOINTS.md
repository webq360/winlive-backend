# 🔌 WinLive Backend API Endpoints

## Base URL
```
Development: http://localhost:5000
Production: https://api.winlive.com (to be configured)
```

## Authentication

All protected routes require:
```
Authorization: Bearer <accessToken>
```

---

## 📝 Authentication Endpoints

### 1. User Registration

**Endpoint:** `POST /api/auth/user/register`

**Request Headers:**
```
Content-Type: application/json
```

**Request Body:**
```json
{
  "username": "john_doe",
  "email": "john@example.com",
  "password": "SecurePass123",
  "phone": "+1-555-0101"
}
```

**Response (201 - Created):**
```json
{
  "success": true,
  "message": "User registered successfully",
  "data": {
    "user": {
      "_id": "65a1b2c3d4e5f6g7h8i9j0k1",
      "username": "john_doe",
      "email": "john@example.com",
      "phone": "+1-555-0101",
      "avatar": null,
      "level": 1,
      "coins": 0,
      "followers": 0,
      "vipStatus": "none",
      "status": "active",
      "isEmailVerified": false,
      "isPhoneVerified": false,
      "joinedDate": "2024-01-15T10:30:45.123Z",
      "lastActive": "2024-01-15T10:30:45.123Z",
      "createdAt": "2024-01-15T10:30:45.123Z",
      "updatedAt": "2024-01-15T10:30:45.123Z"
    },
    "tokens": {
      "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    }
  }
}
```

**Validation Rules:**
- `username`: 3-30 characters, alphanumeric + underscore/hyphen only, unique
- `email`: Valid email format, unique
- `password`: Min 6 chars, must contain lowercase, uppercase, and numbers
- `phone`: Optional, valid phone format

**Error Responses:**

| Status | Message |
|--------|---------|
| 400 | Validation failed |
| 409 | Email or username already registered |

---

### 2. User Login

**Endpoint:** `POST /api/auth/user/login`

**Request Body:**
```json
{
  "email": "john@example.com",
  "password": "SecurePass123"
}
```

**Response (200 - OK):**
```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "user": {
      "_id": "65a1b2c3d4e5f6g7h8i9j0k1",
      "username": "john_doe",
      "email": "john@example.com",
      "level": 5,
      "coins": 1500,
      "followers": 250,
      "vipStatus": "gold",
      "status": "active",
      "lastActive": "2024-01-15T15:45:30.123Z"
    },
    "tokens": {
      "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    }
  }
}
```

**Error Responses:**

| Status | Message |
|--------|---------|
| 400 | Validation failed |
| 401 | Invalid email or password |
| 403 | Your account is banned / inactive |

---

### 3. Get Current User

**Endpoint:** `GET /api/auth/user/me`

**Request Headers:**
```
Authorization: Bearer <accessToken>
```

**Response (200 - OK):**
```json
{
  "success": true,
  "message": "User fetched successfully",
  "data": {
    "_id": "65a1b2c3d4e5f6g7h8i9j0k1",
    "username": "john_doe",
    "email": "john@example.com",
    "level": 5,
    "coins": 1500,
    "followers": 250,
    "vipStatus": "gold",
    "status": "active",
    "joinedDate": "2024-01-15T10:30:45.123Z",
    "lastActive": "2024-01-15T15:45:30.123Z"
  }
}
```

**Error Responses:**

| Status | Message |
|--------|---------|
| 401 | No token provided / Invalid or expired token |
| 404 | User not found |

---

### 4. User Logout

**Endpoint:** `POST /api/auth/user/logout`

**Request Headers:**
```
Authorization: Bearer <accessToken>
```

**Response (200 - OK):**
```json
{
  "success": true,
  "message": "Logout successful"
}
```

---

### 5. Admin Login

**Endpoint:** `POST /api/auth/admin/login`

**Request Body:**
```json
{
  "email": "admin@example.com",
  "password": "SecureAdminPass123"
}
```

**Response (200 - OK):**
```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "admin": {
      "_id": "65a1b2c3d4e5f6g7h8i9j0k1",
      "name": "Admin User",
      "email": "admin@example.com",
      "role": "admin",
      "permissions": ["users_view", "users_edit", "rooms_view"],
      "status": "active",
      "lastLogin": "2024-01-15T10:00:00.123Z"
    },
    "tokens": {
      "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    }
  }
}
```

**Validation Rules:**
- `email`: Valid email format
- `password`: Required, min 8 characters

**Error Responses:**

| Status | Message |
|--------|---------|
| 400 | Validation failed |
| 401 | Invalid email or password |
| 403 | Your account is inactive |

---

### 6. Admin Registration (Restricted)

**Endpoint:** `POST /api/auth/admin/register`

**Note:** Currently unrestricted. In production, should require super admin authentication.

**Request Body:**
```json
{
  "name": "New Admin",
  "email": "newadmin@example.com",
  "password": "SecureAdmin@Pass123",
  "role": "admin"
}
```

**Response (201 - Created):**
```json
{
  "success": true,
  "message": "Admin registered successfully",
  "data": {
    "admin": {
      "_id": "65a1b2c3d4e5f6g7h8i9j0k1",
      "name": "New Admin",
      "email": "newadmin@example.com",
      "role": "admin",
      "permissions": [],
      "status": "active",
      "lastLogin": null
    },
    "tokens": {
      "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    }
  }
}
```

**Validation Rules:**
- `name`: 2-50 characters
- `email`: Valid email format, unique
- `password`: Min 8 chars, must contain lowercase, uppercase, numbers, and special chars
- `role`: Optional (admin, moderator)

---

### 7. Get Current Admin

**Endpoint:** `GET /api/auth/admin/me`

**Request Headers:**
```
Authorization: Bearer <accessToken>
```

**Response (200 - OK):**
```json
{
  "success": true,
  "message": "Admin fetched successfully",
  "data": {
    "_id": "65a1b2c3d4e5f6g7h8i9j0k1",
    "name": "Admin User",
    "email": "admin@example.com",
    "role": "admin",
    "permissions": ["users_view", "users_edit"],
    "status": "active",
    "lastLogin": "2024-01-15T10:00:00.123Z"
  }
}
```

---

### 8. Admin Logout

**Endpoint:** `POST /api/auth/admin/logout`

**Request Headers:**
```
Authorization: Bearer <accessToken>
```

**Response (200 - OK):**
```json
{
  "success": true,
  "message": "Logout successful"
}
```

---

## 🏥 Health Check

**Endpoint:** `GET /health`

**Response (200 - OK):**
```json
{
  "success": true,
  "message": "Server is running",
  "environment": "development"
}
```

---

## 📊 Token Information

### Access Token
- **Duration:** 7 days
- **Usage:** Include in `Authorization: Bearer <token>` header for protected routes
- **Contains:** User/Admin ID, email, role

### Refresh Token
- **Duration:** 30 days
- **Usage:** To get new access token when expired (future endpoint)
- **Contains:** User/Admin ID, email, role, token type

---

## 🔐 Error Responses

All error responses follow this format:

```json
{
  "success": false,
  "message": "Error message",
  "error": "Additional error details (optional)"
}
```

### Common HTTP Status Codes

| Code | Meaning |
|------|---------|
| 200 | OK - Success |
| 201 | Created - Resource created successfully |
| 400 | Bad Request - Validation error |
| 401 | Unauthorized - Invalid/missing token |
| 403 | Forbidden - No permission |
| 404 | Not Found - Resource not found |
| 409 | Conflict - Duplicate entry |
| 500 | Server Error - Internal error |

---

## 🧪 Testing with cURL

### Register User
```bash
curl -X POST http://localhost:5000/api/auth/user/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "testuser",
    "email": "test@example.com",
    "password": "Test@Pass123",
    "phone": "+1-555-0101"
  }'
```

### Login User
```bash
curl -X POST http://localhost:5000/api/auth/user/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "test@example.com",
    "password": "Test@Pass123"
  }'
```

### Get Current User
```bash
curl -X GET http://localhost:5000/api/auth/user/me \
  -H "Authorization: Bearer <accessToken>"
```

---

## 🔮 Future Endpoints

- [ ] `POST /api/auth/user/forgot-password` - Request password reset
- [ ] `POST /api/auth/user/reset-password` - Reset password with token
- [ ] `POST /api/auth/user/refresh-token` - Get new access token
- [ ] `POST /api/auth/user/verify-email` - Verify email address
- [ ] `PUT /api/auth/user/profile` - Update user profile
- [ ] `PUT /api/auth/admin/profile` - Update admin profile
- [ ] `DELETE /api/auth/user/account` - Delete account
- [ ] `POST /api/auth/admin/assign-permissions` - Assign permissions to admin

---

**API Version:** 1.0.0  
**Last Updated:** January 15, 2024

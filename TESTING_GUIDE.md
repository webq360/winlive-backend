# 🧪 WinLive Backend - Testing Guide

## Prerequisites

1. **MongoDB Running** - Make sure MongoDB is running on `localhost:27017`
   ```bash
   mongod
   ```

2. **Postman or Thunder Client** - Download either:
   - [Postman](https://www.postman.com/downloads/)
   - [Thunder Client](https://www.thunderclient.com/)

3. **Backend Running** - Start development server
   ```bash
   npm run dev
   ```

   Server should start at `http://localhost:5000`

---

## 🧬 Test Scenarios

### Scenario 1: User Registration & Login

#### Step 1: Register New User
```
POST /api/auth/user/register
```

**Request Body:**
```json
{
  "username": "testuser123",
  "email": "testuser@example.com",
  "password": "Test@Pass123",
  "phone": "+1-555-0101"
}
```

**Expected Response (201):**
```json
{
  "success": true,
  "message": "User registered successfully",
  "data": {
    "user": { /* user object */ },
    "tokens": {
      "accessToken": "eyJ...",
      "refreshToken": "eyJ..."
    }
  }
}
```

**Save tokens** for next requests:
- `accessToken` → use as `Bearer {{userAccessToken}}`
- `refreshToken` → store for later

---

#### Step 2: Login with Same User
```
POST /api/auth/user/login
```

**Request Body:**
```json
{
  "email": "testuser@example.com",
  "password": "Test@Pass123"
}
```

**Expected Response (200):**
Same token structure as registration

---

#### Step 3: Get Current User
```
GET /api/auth/user/me
Authorization: Bearer {{userAccessToken}}
```

**Expected Response (200):**
```json
{
  "success": true,
  "message": "User fetched successfully",
  "data": { /* complete user object */ }
}
```

---

### Scenario 2: Admin Registration & Login

#### Step 1: Register Admin
```
POST /api/auth/admin/register
```

**Request Body:**
```json
{
  "name": "Admin User",
  "email": "admin@example.com",
  "password": "AdminPass@123",
  "role": "admin"
}
```

**Expected Response (201):**
```json
{
  "success": true,
  "message": "Admin registered successfully",
  "data": {
    "admin": { /* admin object */ },
    "tokens": { /* tokens */ }
  }
}
```

**Save admin tokens**

---

#### Step 2: Admin Login
```
POST /api/auth/admin/login
```

**Request Body:**
```json
{
  "email": "admin@example.com",
  "password": "AdminPass@123"
}
```

---

#### Step 3: Get Current Admin
```
GET /api/auth/admin/me
Authorization: Bearer {{adminAccessToken}}
```

---

### Scenario 3: Password Reset Flow

#### Step 1: Request Password Reset
```
POST /api/auth/user/forgot-password
```

**Request Body:**
```json
{
  "email": "testuser@example.com"
}
```

**Expected Response (200):**
```json
{
  "success": true,
  "message": "Password reset link sent to your email"
}
```

**Note:** In development, check MongoDB for the token:
```javascript
// In MongoDB Shell
db.emailtokens.find({ email: "testuser@example.com" })
```

Copy the `token` value.

---

#### Step 2: Reset Password
```
POST /api/auth/user/reset-password
```

**Request Body:**
```json
{
  "email": "testuser@example.com",
  "token": "{{copied_token_from_db}}",
  "newPassword": "NewPass@456"
}
```

**Expected Response (200):**
```json
{
  "success": true,
  "message": "Password updated successfully"
}
```

---

#### Step 3: Login with New Password
```
POST /api/auth/user/login
```

**Request Body:**
```json
{
  "email": "testuser@example.com",
  "password": "NewPass@456"
}
```

Should succeed with new password ✅

---

### Scenario 4: Email Verification

#### Step 1: Generate Verification Token
Get token from MongoDB:
```javascript
db.emailtokens.find({ email: "testuser@example.com", type: "verification" })
```

#### Step 2: Verify Email
```
POST /api/auth/user/verify-email
```

**Request Body:**
```json
{
  "email": "testuser@example.com",
  "token": "{{verification_token}}"
}
```

**Expected Response (200):**
```json
{
  "success": true,
  "message": "Email verified successfully"
}
```

---

### Scenario 5: Error Handling

#### Test Invalid Email
```
POST /api/auth/user/login
```

**Request Body:**
```json
{
  "email": "nonexistent@example.com",
  "password": "Test@Pass123"
}
```

**Expected Response (401):**
```json
{
  "success": false,
  "message": "Invalid email or password"
}
```

---

#### Test Duplicate Email
```
POST /api/auth/user/register
```

**Request Body:**
```json
{
  "username": "newuser",
  "email": "testuser@example.com",  // Already registered
  "password": "Test@Pass123"
}
```

**Expected Response (409):**
```json
{
  "success": false,
  "message": "Email or username already registered"
}
```

---

#### Test Invalid Password
```
POST /api/auth/user/register
```

**Request Body:**
```json
{
  "username": "newuser",
  "email": "newuser@example.com",
  "password": "weak"  // Too short, missing uppercase/numbers
}
```

**Expected Response (400):**
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "msg": "Password must be at least 6 characters",
      "param": "password"
    }
  ]
}
```

---

#### Test Missing Authorization
```
GET /api/auth/user/me
```

(No Authorization header)

**Expected Response (401):**
```json
{
  "success": false,
  "message": "No token provided"
}
```

---

#### Test Invalid Token
```
GET /api/auth/user/me
Authorization: Bearer invalid.token.here
```

**Expected Response (401):**
```json
{
  "success": false,
  "message": "Invalid or expired token"
}
```

---

## 📊 MongoDB Commands for Testing

### Connect to MongoDB
```bash
mongosh  # or mongo for older versions
```

### View Collections
```javascript
// List all collections
show collections

// View users
db.users.find()

// View admins
db.admins.find()

// View email tokens
db.emailtokens.find()
```

### Clear Data (Fresh Start)
```javascript
// Clear all users
db.users.deleteMany({})

// Clear all admins
db.admins.deleteMany({})

// Clear all tokens
db.emailtokens.deleteMany({})
```

### Find Specific User
```javascript
db.users.find({ email: "testuser@example.com" })
```

---

## ✅ Postman Collection Import

1. Import `WinLive_API.postman_collection.json` into Postman
2. Set environment variables:
   - `baseUrl` = `http://localhost:5000`
   - `userAccessToken` = (from user login)
   - `adminAccessToken` = (from admin login)

3. Run requests in sequence

---

## 🔍 Common Issues & Solutions

### Issue: "MongoDB Connection Error"
**Solution:**
- Ensure MongoDB is running: `mongod`
- Check connection string in `.env`
- Verify MongoDB service: `mongosh`

### Issue: "Email sending failed"
**Solution:**
- Email is optional for testing (logs to console)
- Configure SMTP in `.env` for real emails
- Check SMTP credentials

### Issue: "Token invalid/expired"
**Solution:**
- Tokens expire in 7 days
- Get new token by logging in again
- Copy `accessToken` from login response

### Issue: "CORS error"
**Solution:**
- Ensure backend is running on `:5000`
- Frontend URL in `.env` must match
- Check CORS configuration in `src/index.ts`

---

## 📈 Performance Testing

### Test Response Times
Use Postman's built-in response time meter.

### Expected Times:
- Register: <200ms
- Login: <200ms
- Get User: <100ms

### Load Testing
For production, use tools like:
- Apache JMeter
- Locust
- k6

---

## 🐛 Debug Mode

Add to `src/index.ts` for detailed logs:

```typescript
app.use((req, res, next) => {
  console.log(`${req.method} ${req.path}`);
  next();
});
```

---

## ✨ Test Results Checklist

- [ ] User Registration successful
- [ ] User Login successful
- [ ] Get Current User works
- [ ] Admin Registration successful
- [ ] Admin Login successful
- [ ] Password Reset flow complete
- [ ] Email Verification works
- [ ] Error handling correct
- [ ] Invalid tokens rejected
- [ ] Duplicate entries prevented
- [ ] All HTTP status codes correct

---

**Happy Testing! 🚀**

# Mic Model Request API Documentation

## Overview
The Mic Model feature allows room owners to control which users can speak on microphones. When Mic Model is enabled, users must request permission from the owner before joining a microphone seat.

## Endpoints

### 1. Request Microphone Access
**POST** `/api/rooms/:roomId/request-speak`

User requests permission to speak in a room.

**Body:**
```json
{
  "userId": "user123",
  "name": "John Doe",
  "avatar": "https://..."
}
```

**Response (Success):**
```json
{
  "success": true,
  "message": "Request to speak submitted ✋",
  "speakRequestsCount": 3
}
```

---

### 2. Get Pending Mic Requests
**GET** `/api/rooms/:roomId/mic-requests`

Fetch all pending mic requests for a room (Owner only).

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "userId": "user123",
      "name": "John Doe",
      "avatar": "https://...",
      "requestedAt": "2026-09-15T12:30:00Z"
    },
    {
      "userId": "user456",
      "name": "Jane Smith",
      "avatar": "https://...",
      "requestedAt": "2026-09-15T12:32:00Z"
    }
  ],
  "count": 2
}
```

---

### 3. Approve Mic Request
**POST** `/api/rooms/:roomId/mic-requests/approve`

Owner approves a user's mic request.

**Body:**
```json
{
  "userId": "user123",
  "seatNumber": 3
}
```

**Response:**
```json
{
  "success": true,
  "message": "Mic request approved for user user123",
  "seatNumber": 3,
  "userId": "user123"
}
```

---

### 4. Reject Mic Request
**POST** `/api/rooms/:roomId/mic-requests/reject`

Owner rejects a user's mic request.

**Body:**
```json
{
  "userId": "user123"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Mic request rejected for user user123"
}
```

---

## Flow

### User Side (Mic Model Enabled)
1. User clicks on empty seat
2. Permission dialog appears: "Request for Mic"
3. System sends request to backend
4. Modal shows "Waiting for owner approval..."
5. When approved → User joins seat with microphone
6. When rejected → User gets notification

### Owner Side
1. Receives notification when user requests mic
2. Opens pending requests list
3. Can approve/reject each request
4. Approved user gets real-time notification and joins seat

---

## Database Schema

```typescript
speakRequests: Array<{
  userId: string;
  name: string;
  avatar?: string;
  requestedAt: Date;
}>
```

Stored in Room model.

---

## Future Enhancements

### Real-Time Notifications via WebSocket
```typescript
// Server → Client
socket.emit('mic-request', {
  userId: 'user123',
  name: 'John Doe',
  avatar: 'https://...'
});

// Server → Client (Approval)
socket.emit('mic-approved', {
  userId: 'user123',
  seatNumber: 3
});

// Server → Client (Rejection)
socket.emit('mic-rejected', {
  userId: 'user123',
  reason: 'Room is full'
});
```

### Push Notifications
- Send notification to room owner when request arrives
- Notify user when request approved/rejected
- Implement FCM (Firebase Cloud Messaging)

### Advanced Features
- Auto-approve based on user reputation/level
- Whitelist/blacklist users
- Time-based mic access (only during specific hours)
- Queue system for pending requests

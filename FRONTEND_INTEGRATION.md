# 🔗 Frontend Integration Guide

Guide for Admin Dashboard and Mobile App to connect with WinLive Backend API.

---

## 🎯 Quick Start

### Backend URL
```
Development: http://localhost:5000
Production: https://api.winlive.com (to be configured)
```

### Base URL Configuration

#### Admin Dashboard (Next.js)
Create `src/config/api.ts`:
```typescript
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export const apiClient = {
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
};
```

Create `.env.local`:
```
NEXT_PUBLIC_API_URL=http://localhost:5000
```

#### Mobile App (Flutter)
Create `lib/config/api_config.dart`:
```dart
class ApiConfig {
  static const String baseUrl = 'http://localhost:5000';
  static const String apiVersion = '/api';
  
  static String get authUrl => '$baseUrl$apiVersion/auth';
}
```

---

## 📱 User Registration (Mobile App)

### Flutter Implementation

Create `lib/services/auth_service.dart`:

```dart
import 'package:dio/dio.dart';
import '../config/api_config.dart';

class AuthService {
  final Dio _dio = Dio();

  Future<Map<String, dynamic>> registerUser({
    required String username,
    required String email,
    required String password,
    String? phone,
  }) async {
    try {
      final response = await _dio.post(
        '${ApiConfig.authUrl}/user/register',
        data: {
          'username': username,
          'email': email,
          'password': password,
          'phone': phone,
        },
      );

      if (response.statusCode == 201) {
        return response.data['data'];
      } else {
        throw Exception(response.data['message']);
      }
    } catch (e) {
      throw Exception('Registration failed: $e');
    }
  }

  Future<Map<String, dynamic>> loginUser({
    required String email,
    required String password,
  }) async {
    try {
      final response = await _dio.post(
        '${ApiConfig.authUrl}/user/login',
        data: {
          'email': email,
          'password': password,
        },
      );

      if (response.statusCode == 200) {
        final data = response.data['data'];
        
        // Store tokens
        await _saveTokens(
          data['tokens']['accessToken'],
          data['tokens']['refreshToken'],
        );
        
        return data;
      } else {
        throw Exception(response.data['message']);
      }
    } catch (e) {
      throw Exception('Login failed: $e');
    }
  }

  Future<void> _saveTokens(String accessToken, String refreshToken) async {
    // Use shared_preferences to save tokens
    // final prefs = await SharedPreferences.getInstance();
    // await prefs.setString('accessToken', accessToken);
    // await prefs.setString('refreshToken', refreshToken);
  }
}
```

Use in UI:
```dart
final authService = AuthService();

// Registration
final result = await authService.registerUser(
  username: 'john_doe',
  email: 'john@example.com',
  password: 'SecurePass123',
  phone: '+1-555-0101',
);

// Login
final loginResult = await authService.loginUser(
  email: 'john@example.com',
  password: 'SecurePass123',
);
```

---

## 🖥️ Admin Dashboard Registration (Next.js)

### Create API Service

Create `src/services/authService.ts`:

```typescript
import axios, { AxiosInstance } from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const authService = {
  // User Registration
  registerUser: async (userData: {
    username: string;
    email: string;
    password: string;
    phone?: string;
  }) => {
    const response = await api.post('/api/auth/user/register', userData);
    return response.data;
  },

  // User Login
  loginUser: async (credentials: { email: string; password: string }) => {
    const response = await api.post('/api/auth/user/login', credentials);
    return response.data;
  },

  // Admin Login
  loginAdmin: async (credentials: { email: string; password: string }) => {
    const response = await api.post('/api/auth/admin/login', credentials);
    return response.data;
  },

  // Get Current User
  getCurrentUser: async (token: string) => {
    const response = await api.get('/api/auth/user/me', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    return response.data;
  },

  // Get Current Admin
  getCurrentAdmin: async (token: string) => {
    const response = await api.get('/api/auth/admin/me', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    return response.data;
  },

  // Forgot Password
  forgotPassword: async (email: string, type: 'user' | 'admin' = 'user') => {
    const response = await api.post(
      `/api/auth/${type}/forgot-password`,
      { email }
    );
    return response.data;
  },

  // Reset Password
  resetPassword: async (
    data: { email: string; token: string; newPassword: string },
    type: 'user' | 'admin' = 'user'
  ) => {
    const response = await api.post(
      `/api/auth/${type}/reset-password`,
      data
    );
    return response.data;
  },

  // Verify Email
  verifyEmail: async (email: string, token: string) => {
    const response = await api.post('/api/auth/user/verify-email', {
      email,
      token,
    });
    return response.data;
  },
};
```

### Use in Components

Create `app/auth/register/page.tsx`:

```typescript
'use client';

import React, { useState } from 'react';
import { authService } from '@/services/authService';
import { useRouter } from 'next/navigation';

export default function RegisterPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    phone: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await authService.registerUser({
        username: formData.username,
        email: formData.email,
        password: formData.password,
        phone: formData.phone,
      });

      if (response.success) {
        // Store tokens
        localStorage.setItem('accessToken', response.data.tokens.accessToken);
        localStorage.setItem('refreshToken', response.data.tokens.refreshToken);

        // Redirect to dashboard
        router.push('/dashboard');
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-8">
      <h1 className="text-2xl font-bold mb-6">User Registration</h1>
      
      {error && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium">Username</label>
          <input
            type="text"
            value={formData.username}
            onChange={(e) => setFormData({ ...formData, username: e.target.value })}
            className="w-full px-4 py-2 border rounded-lg"
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium">Email</label>
          <input
            type="email"
            value={formData.email}
            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            className="w-full px-4 py-2 border rounded-lg"
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium">Password</label>
          <input
            type="password"
            value={formData.password}
            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
            className="w-full px-4 py-2 border rounded-lg"
            required
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-pink-600 text-white py-2 rounded-lg hover:bg-pink-700 disabled:opacity-50"
        >
          {loading ? 'Registering...' : 'Register'}
        </button>
      </form>
    </div>
  );
}
```

---

## 🔑 Token Management

### Store Tokens

```typescript
// Save tokens
const saveTokens = (accessToken: string, refreshToken: string) => {
  localStorage.setItem('accessToken', accessToken);
  localStorage.setItem('refreshToken', refreshToken);
};

// Get access token
const getAccessToken = (): string | null => {
  return localStorage.getItem('accessToken');
};

// Remove tokens (logout)
const clearTokens = () => {
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
};
```

### Add Token to Requests

```typescript
// Axios interceptor
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle token expiration
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      // Token expired - refresh or redirect to login
      localStorage.removeItem('accessToken');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);
```

---

## 📝 Error Handling

```typescript
try {
  const response = await authService.loginUser({
    email: 'user@example.com',
    password: 'password',
  });
} catch (error: any) {
  const message = error.response?.data?.message || 'An error occurred';
  
  switch (error.response?.status) {
    case 400:
      console.error('Validation error:', message);
      break;
    case 401:
      console.error('Unauthorized:', message);
      break;
    case 409:
      console.error('Conflict:', message);
      break;
    default:
      console.error('Error:', message);
  }
}
```

---

## 🔐 Protected Routes

### Next.js Protected Route

```typescript
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function ProtectedPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('accessToken');
    if (!token) {
      router.push('/login');
    } else {
      setLoading(false);
    }
  }, [router]);

  if (loading) return <div>Loading...</div>;

  return <div>Protected content</div>;
}
```

### Flutter Protected Screen

```dart
class ProtectedScreen extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return FutureBuilder<String?>(
      future: _getToken(),
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Scaffold(body: Center(child: CircularProgressIndicator()));
        }

        if (snapshot.data == null) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            Navigator.of(context).pushReplacementNamed('/login');
          });
        }

        return Scaffold(
          body: Center(child: Text('Protected content')),
        );
      },
    );
  }

  Future<String?> _getToken() async {
    // final prefs = await SharedPreferences.getInstance();
    // return prefs.getString('accessToken');
    return null;
  }
}
```

---

## 🧪 Testing Integration

Before deploying, test:

1. ✅ User registration works
2. ✅ User login returns tokens
3. ✅ Tokens are stored correctly
4. ✅ API requests include token
5. ✅ Token expiration handled
6. ✅ Error messages displayed
7. ✅ Logout clears tokens
8. ✅ Protected routes redirect

---

## 📦 Install Required Packages

### Admin Dashboard (Next.js)
```bash
npm install axios
```

### Mobile App (Flutter)
```bash
flutter pub add dio
flutter pub add shared_preferences
```

---

## 🚀 Deployment Checklist

- [ ] Update API_BASE_URL to production endpoint
- [ ] Setup HTTPS certificates
- [ ] Configure CORS for production domains
- [ ] Setup environment variables
- [ ] Test all endpoints in production
- [ ] Monitor error logs
- [ ] Setup user support channels

---

**Questions?** Check `API_ENDPOINTS.md` for complete endpoint documentation.

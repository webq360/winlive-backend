import admin from 'firebase-admin';
import { User } from '../models/User';

/**
 * Firebase Cloud Messaging Service
 * Handles push notifications for users
 */

// Initialize Firebase Admin safely without throwing
const initializeFirebase = () => {
  if (admin.apps.length > 0) {
    return admin.app();
  }

  try {
    const serviceAccount = require('../../firebase-key.json');
    return admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
  } catch (error: any) {
    console.warn('⚠️ Firebase Admin SDK not configured (firebase-key.json not found). Push notifications disabled.');
    return null;
  }
};

export class FCMService {
  private static initialized = false;

  static initialize() {
    if (!this.initialized) {
      initializeFirebase();
      this.initialized = true;
    }
  }

  static isConfigured(): boolean {
    return admin.apps.length > 0;
  }

  /**
   * Send mic request notification to room owner
   */
  static async sendMicRequestNotification(
    ownerId: string,
    requesterName: string,
    roomId: string,
    seatNumber?: number
  ) {
    if (!this.isConfigured()) return false;
    try {
      // Get user's FCM tokens
      const user = await User.findById(ownerId);
      if (!user || !user.fcmToken) {
        console.log(`⚠️ No FCM token found for user ${ownerId}`);
        return false;
      }

      const message = {
        notification: {
          title: '🎤 Mic Request',
          body: `${requesterName} requested to use microphone`,
        },
        data: {
          type: 'mic-request',
          roomId: roomId,
          seatNumber: seatNumber?.toString() || '',
          timestamp: new Date().toISOString(),
        },
        token: user.fcmToken,
      };

      const response = await admin.messaging().send(message);
      console.log(`✅ Notification sent to owner ${ownerId}:`, response);
      return true;
    } catch (error) {
      console.error(`❌ Error sending mic request notification:`, error);
      return false;
    }
  }

  /**
   * Send mic approval notification to user
   */
  static async sendMicApprovedNotification(
    userId: string,
    seatNumber: number,
    roomId: string
  ) {
    if (!this.isConfigured()) return false;
    try {
      const user = await User.findById(userId);
      if (!user || !user.fcmToken) {
        console.log(`⚠️ No FCM token found for user ${userId}`);
        return false;
      }

      const message = {
        notification: {
          title: '✅ Mic Approved!',
          body: `You can now use microphone on seat ${seatNumber}`,
        },
        data: {
          type: 'mic-approved',
          roomId: roomId,
          seatNumber: seatNumber.toString(),
          timestamp: new Date().toISOString(),
        },
        token: user.fcmToken,
      };

      const response = await admin.messaging().send(message);
      console.log(`✅ Approval notification sent to user ${userId}:`, response);
      return true;
    } catch (error) {
      console.error(`❌ Error sending mic approved notification:`, error);
      return false;
    }
  }

  /**
   * Send mic rejection notification to user
   */
  static async sendMicRejectedNotification(
    userId: string,
    reason: string,
    roomId: string
  ) {
    if (!this.isConfigured()) return false;
    try {
      const user = await User.findById(userId);
      if (!user || !user.fcmToken) {
        console.log(`⚠️ No FCM token found for user ${userId}`);
        return false;
      }

      const message = {
        notification: {
          title: '❌ Mic Request Rejected',
          body: reason || 'Your mic request was rejected',
        },
        data: {
          type: 'mic-rejected',
          roomId: roomId,
          reason: reason,
          timestamp: new Date().toISOString(),
        },
        token: user.fcmToken,
      };

      const response = await admin.messaging().send(message);
      console.log(`✅ Rejection notification sent to user ${userId}:`, response);
      return true;
    } catch (error) {
      console.error(`❌ Error sending mic rejected notification:`, error);
      return false;
    }
  }

  /**
   * Send generic notification to user
   */
  static async sendNotification(
    userId: string,
    title: string,
    body: string,
    data?: Record<string, string>
  ) {
    if (!this.isConfigured()) return false;
    try {
      const user = await User.findById(userId);
      if (!user || !user.fcmToken) {
        console.log(`⚠️ No FCM token found for user ${userId}`);
        return false;
      }

      const message = {
        notification: { title, body },
        data: {
          ...data,
          timestamp: new Date().toISOString(),
        },
        token: user.fcmToken,
      };

      const response = await admin.messaging().send(message);
      console.log(`✅ Notification sent to user ${userId}:`, response);
      return true;
    } catch (error) {
      console.error(`❌ Error sending notification:`, error);
      return false;
    }
  }

  /**
   * Send multicast notification (to multiple users)
   */
  static async sendMulticastNotification(
    userIds: string[],
    title: string,
    body: string,
    data?: Record<string, string>
  ) {
    if (!this.isConfigured()) return { successCount: 0, failureCount: 0 };
    try {
      const users = await User.find({ _id: { $in: userIds } });
      const tokens = users
        .filter((u) => u.fcmToken)
        .map((u) => u.fcmToken as string);

      if (tokens.length === 0) {
        console.log(`⚠️ No FCM tokens found for users`);
        return { successCount: 0, failureCount: 0 };
      }

      const message = {
        notification: { title, body },
        data: {
          ...data,
          timestamp: new Date().toISOString(),
        },
      };

      const response = await admin.messaging().sendMulticast({
        ...message,
        tokens,
      });

      console.log(
        `✅ Multicast notification sent - Success: ${response.successCount}, Failures: ${response.failureCount}`
      );

      return response;
    } catch (error) {
      console.error(`❌ Error sending multicast notification:`, error);
      return { successCount: 0, failureCount: 0 };
    }
  }
}

// Initialize FCM on module load
FCMService.initialize();

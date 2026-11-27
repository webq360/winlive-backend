import mongoose from 'mongoose';
import { User } from '../models/User';

/**
 * Record real host work duration (voice mic or video live) into User.hostMetrics.dailyWorkLogs
 * and automatically recompute current month's validDays, validHours, and todayLiveMinutes.
 */
export async function recordHostWorkMinutes(
  rawUserId: string | mongoose.Types.ObjectId | null | undefined,
  type: 'mic' | 'live',
  minutes: number,
  dateObj: Date = new Date()
): Promise<void> {
  if (!rawUserId || !Number.isFinite(minutes) || minutes <= 0) return;

  // Guard against abnormal/stale durations (cap single session to 16 hours = 960 mins)
  const clampedMins = Math.min(960, Math.max(1, Math.round(minutes)));

  try {
    let user: any = null;
    const idStr = String(rawUserId).trim();
    if (mongoose.Types.ObjectId.isValid(idStr)) {
      user = await User.findById(idStr);
    } else {
      const numId = Number(idStr);
      if (!isNaN(numId) && numId > 0) {
        user = await User.findOne({ userId: numId });
      }
    }
    if (!user) return;

    const dateKey = dateObj.toISOString().split('T')[0]; // YYYY-MM-DD
    const currentMonthPrefix = dateKey.slice(0, 7); // YYYY-MM

    if (!user.hostMetrics || typeof user.hostMetrics !== 'object') {
      user.hostMetrics = {};
    }
    if (!user.hostMetrics.dailyWorkLogs || typeof user.hostMetrics.dailyWorkLogs !== 'object') {
      user.hostMetrics.dailyWorkLogs = {};
    }

    const existingLog = user.hostMetrics.dailyWorkLogs[dateKey] || { micMinutes: 0, liveMinutes: 0 };
    const updatedLog = {
      micMinutes: (Number(existingLog.micMinutes) || 0) + (type === 'mic' ? clampedMins : 0),
      liveMinutes: (Number(existingLog.liveMinutes) || 0) + (type === 'live' ? clampedMins : 0),
    };
    user.hostMetrics.dailyWorkLogs[dateKey] = updatedLog;

    // Recompute current month's real validDays & validHours from dailyWorkLogs
    let totalMonthMinutes = 0;
    let monthValidDays = 0;
    for (const [k, log] of Object.entries(user.hostMetrics.dailyWorkLogs as Record<string, any>)) {
      if (k.startsWith(currentMonthPrefix) && log) {
        const dayTotal = (Number(log.micMinutes) || 0) + (Number(log.liveMinutes) || 0);
        if (dayTotal > 0) {
          totalMonthMinutes += dayTotal;
          monthValidDays += 1;
        }
      }
    }

    user.hostMetrics.todayLiveMinutes = updatedLog.micMinutes + updatedLog.liveMinutes;
    user.hostMetrics.validHours = Math.round((totalMonthMinutes / 60) * 10) / 10;
    user.hostMetrics.validDays = monthValidDays;

    user.markModified('hostMetrics');
    await user.save();
  } catch (err) {
    console.error('Error recording host work minutes:', err);
  }
}

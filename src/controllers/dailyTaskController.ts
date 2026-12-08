import { Request, Response } from 'express';
import { DailyTask, CheckInConfig, TaskTargetRole } from '../models/DailyTask';
import { UserTaskProgress } from '../models/UserTaskProgress';
import { User } from '../models/User';
import { WalletTransaction } from '../models/WalletTransaction';

export const DEFAULT_TASKS = [
  // 1. General & Viewer Tasks
  {
    taskKey: 'stay_room',
    title: 'Watch Room for 30 mins',
    description: 'Stay and listen in any voice or live room for 30 minutes',
    icon: 'tv',
    targetValue: 30,
    unit: 'mins',
    rewardCoins: 50,
    category: 'daily',
    targetRole: 'all',
    sortOrder: 1,
    isActive: true,
    navigationAction: 'explore_rooms',
  },
  {
    taskKey: 'send_gift',
    title: 'Send 1 Lucky Gift',
    description: 'Show love to any host by sending at least 1 gift in room',
    icon: 'gift',
    targetValue: 1,
    unit: 'times',
    rewardCoins: 30,
    category: 'daily',
    targetRole: 'all',
    sortOrder: 2,
    isActive: true,
    navigationAction: 'explore_rooms',
  },
  {
    taskKey: 'share_room',
    title: 'Share Room with Friends',
    description: 'Share any live or voice room link to WhatsApp or social apps',
    icon: 'share',
    targetValue: 1,
    unit: 'times',
    rewardCoins: 20,
    category: 'daily',
    targetRole: 'all',
    sortOrder: 3,
    isActive: true,
    navigationAction: 'explore_rooms',
  },
  {
    taskKey: 'follow_host',
    title: 'Follow 3 Rising Hosts',
    description: 'Follow 3 new streamers or voice room hosts',
    icon: 'people',
    targetValue: 3,
    unit: 'hosts',
    rewardCoins: 20,
    category: 'daily',
    targetRole: 'all',
    sortOrder: 4,
    isActive: true,
    navigationAction: 'explore_rooms',
  },
  {
    taskKey: 'verify_profile',
    title: 'Complete Profile Verification',
    description: 'Upload real avatar & verify your identity',
    icon: 'verify',
    targetValue: 1,
    unit: 'once',
    rewardCoins: 100,
    category: 'one_time',
    targetRole: 'user',
    sortOrder: 5,
    isActive: true,
    navigationAction: 'verify_screen',
  },
  {
    taskKey: 'invite_friends',
    title: 'Huge rewards for inviting friends!',
    description: 'Up to 0.5% of the 2 tier invitee bets & recharge bonus',
    icon: 'people',
    targetValue: 1,
    unit: 'friends',
    rewardCoins: 150,
    category: 'one_time',
    targetRole: 'all',
    sortOrder: 6,
    isActive: true,
    navigationAction: 'invite_screen',
  },

  // 2. Host Exclusive Tasks
  {
    taskKey: 'host_live_30',
    title: 'Go Live for 30 mins',
    description: 'Broadcast live audio or video and entertain fans',
    icon: 'tv',
    targetValue: 30,
    unit: 'mins',
    rewardCoins: 100,
    category: 'daily',
    targetRole: 'host',
    sortOrder: 7,
    isActive: true,
    navigationAction: 'open_live',
  },
  {
    taskKey: 'host_pk_battle',
    title: 'Complete 2 PK Battles',
    description: 'Challenge other hosts in thrilling PK rounds',
    icon: 'game',
    targetValue: 2,
    unit: 'battles',
    rewardCoins: 80,
    category: 'daily',
    targetRole: 'host',
    sortOrder: 8,
    isActive: true,
    navigationAction: 'open_live',
  },

  // 3. Agency Exclusive Tasks
  {
    taskKey: 'agency_support_hosts',
    title: 'Agency Host Supervision',
    description: 'Inspect your Agency Center and manage recruited hosts',
    icon: 'people',
    targetValue: 1,
    unit: 'action',
    rewardCoins: 100,
    category: 'daily',
    targetRole: 'agency',
    sortOrder: 9,
    isActive: true,
    navigationAction: 'agency_screen',
  },

  // 4. BD Exclusive Tasks
  {
    taskKey: 'bd_inspect_agencies',
    title: 'Agency Network Review',
    description: 'Review recruited agencies in BD Dashboard',
    icon: 'check',
    targetValue: 1,
    unit: 'review',
    rewardCoins: 100,
    category: 'daily',
    targetRole: 'bd',
    sortOrder: 10,
    isActive: true,
    navigationAction: 'bd_screen',
  },

  // 5. BDM Exclusive Tasks
  {
    taskKey: 'bdm_regional_growth',
    title: 'Regional KPI Inspection',
    description: 'Inspect regional BD network performance in BDM Dashboard',
    icon: 'check',
    targetValue: 1,
    unit: 'review',
    rewardCoins: 120,
    category: 'daily',
    targetRole: 'bdm',
    sortOrder: 11,
    isActive: true,
    navigationAction: 'bdm_screen',
  },
];

const getTodayDateString = (): string => {
  const now = new Date();
  return now.toISOString().split('T')[0];
};

const getYesterdayDateString = (): string => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().split('T')[0];
};

async function ensureDefaultTasks(): Promise<void> {
  const taskCount = await DailyTask.countDocuments();
  if (taskCount === 0) {
    await DailyTask.insertMany(DEFAULT_TASKS);
  } else {
    // Upsert any missing role-based tasks if existing tasks count is small
    for (const dt of DEFAULT_TASKS) {
      const exists = await DailyTask.findOne({ taskKey: dt.taskKey });
      if (!exists) {
        await DailyTask.create(dt);
      }
    }
  }

  const configCount = await CheckInConfig.countDocuments();
  if (configCount === 0) {
    await CheckInConfig.create({
      dayRewards: [10, 15, 20, 30, 50, 70, 100],
      day7SpecialRewardTitle: 'Golden Luxury Frame (1 Day)',
      isActive: true,
    });
  }
}

/**
 * GET /api/daily-tasks/today
 * Returns today's tasks and check-in status filtered by the user's active roles
 */
export const getTodayTasks = async (req: any, res: Response): Promise<void> => {
  try {
    await ensureDefaultTasks();

    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const todayStr = getTodayDateString();
    const yesterdayStr = getYesterdayDateString();

    const user = await User.findById(userId).select(
      'coins username fullName userId avatar isHost isVerifiedHost isAgencyOwner isBD isBDM'
    );
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    // Determine allowed roles for this user
    const allowedRoles: TaskTargetRole[] = ['all', 'user'];
    if (user.isHost || user.isVerifiedHost) allowedRoles.push('host');
    if (user.isAgencyOwner) allowedRoles.push('agency');
    if (user.isBD) allowedRoles.push('bd');
    if (user.isBDM) allowedRoles.push('bdm');

    // Get or initialize check-in configuration
    let config = await CheckInConfig.findOne();
    if (!config) {
      config = await CheckInConfig.create({
        dayRewards: [10, 15, 20, 30, 50, 70, 100],
        day7SpecialRewardTitle: 'Golden Luxury Frame (1 Day)',
        isActive: true,
      });
    }

    // Find today's progress or previous progress to calculate streak
    let progress = await UserTaskProgress.findOne({ userId, dateString: todayStr });

    if (!progress) {
      const prevProgress = await UserTaskProgress.findOne({ userId }).sort({ createdAt: -1 });

      let currentStreak = 0;
      if (prevProgress) {
        if (prevProgress.lastCheckInDate === yesterdayStr) {
          currentStreak = prevProgress.streakCount;
        } else if (prevProgress.lastCheckInDate === todayStr) {
          currentStreak = prevProgress.streakCount;
        } else {
          currentStreak = 0;
        }
      }

      progress = new UserTaskProgress({
        userId,
        dateString: todayStr,
        checkInClaimed: false,
        streakCount: currentStreak,
        lastCheckInDate: prevProgress?.lastCheckInDate,
        taskProgress: {},
        claimedTaskKeys: [],
      });
      await progress.save();
    }

    // Calculate effective streak display (1-7)
    let displayStreak = progress.streakCount;
    if (displayStreak === 0 || displayStreak > 7) {
      displayStreak = 1;
    }
    const dayRewards = config.dayRewards && config.dayRewards.length === 7
      ? config.dayRewards
      : [10, 15, 20, 30, 50, 70, 100];

    const todayRewardCoins = dayRewards[(displayStreak - 1) % 7];

    // Fetch active tasks tailored to this user's roles
    const tasks = await DailyTask.find({
      isActive: true,
      targetRole: { $in: allowedRoles },
    }).sort({ sortOrder: 1 });

    const progressMap = progress.taskProgress instanceof Map
      ? Object.fromEntries(progress.taskProgress)
      : (progress.taskProgress || {});

    const formattedTasks = tasks.map((t) => {
      const currentVal = Number(progressMap[t.taskKey] || 0);
      const isCompleted = currentVal >= t.targetValue;
      const isClaimed = progress!.claimedTaskKeys.includes(t.taskKey);

      return {
        _id: t._id,
        id: t._id,
        taskKey: t.taskKey,
        title: t.title,
        description: t.description,
        icon: t.icon,
        targetValue: t.targetValue,
        currentValue: currentVal,
        currentProgress: currentVal,
        unit: t.unit,
        rewardCoins: t.rewardCoins,
        category: t.category,
        targetRole: t.targetRole || 'all',
        sortOrder: t.sortOrder,
        navigationAction: t.navigationAction,
        isCompleted,
        isClaimed,
      };
    });

    res.json({
      success: true,
      date: todayStr,
      userCoins: user.coins || 0,
      activeRoles: allowedRoles,
      checkIn: {
        dayRewards,
        streakCount: displayStreak,
        todayRewardCoins,
        isClaimedToday: progress.checkInClaimed,
        day7SpecialRewardTitle: config.day7SpecialRewardTitle,
      },
      data: {
        date: todayStr,
        streakCount: displayStreak,
        checkInClaimed: progress.checkInClaimed,
        todayReward: todayRewardCoins,
        dayRewards,
        day7SpecialRewardTitle: config.day7SpecialRewardTitle,
        tasks: formattedTasks,
      },
      tasks: formattedTasks,
    });
  } catch (error: any) {
    console.error('Error in getTodayTasks:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve daily tasks',
      error: error.message,
    });
  }
};

/**
 * POST /api/daily-tasks/check-in
 * Claims today's daily streak check-in reward
 */
export const claimCheckIn = async (req: any, res: Response): Promise<void> => {
  try {
    await ensureDefaultTasks();

    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const todayStr = getTodayDateString();
    const yesterdayStr = getYesterdayDateString();

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    let config = await CheckInConfig.findOne();
    if (!config) {
      config = await CheckInConfig.create({
        dayRewards: [10, 15, 20, 30, 50, 70, 100],
        day7SpecialRewardTitle: 'Golden Luxury Frame (1 Day)',
        isActive: true,
      });
    }

    let progress = await UserTaskProgress.findOne({ userId, dateString: todayStr });

    if (!progress) {
      const prev = await UserTaskProgress.findOne({ userId }).sort({ createdAt: -1 });
      let currentStreak = 0;
      if (prev && (prev.lastCheckInDate === yesterdayStr || prev.lastCheckInDate === todayStr)) {
        currentStreak = prev.streakCount;
      }

      progress = new UserTaskProgress({
        userId,
        dateString: todayStr,
        checkInClaimed: false,
        streakCount: currentStreak,
        lastCheckInDate: prev?.lastCheckInDate,
        taskProgress: {},
        claimedTaskKeys: [],
      });
    }

    if (progress.checkInClaimed) {
      res.status(400).json({
        success: false,
        message: 'You have already claimed today check-in reward! Come back tomorrow.',
      });
      return;
    }

    // Atomically mark today's check-in claimed BEFORE crediting coins to prevent infinite loops
    const newStreak = (progress.streakCount % 7) + 1;
    const dayRewards = config.dayRewards && config.dayRewards.length === 7
      ? config.dayRewards
      : [10, 15, 20, 30, 50, 70, 100];
    const rewardCoins = dayRewards[newStreak - 1] || 10;

    const claimedProgress = await UserTaskProgress.findOneAndUpdate(
      { _id: progress._id, checkInClaimed: { $ne: true } },
      {
        $set: {
          checkInClaimed: true,
          streakCount: newStreak,
          lastCheckInDate: todayStr,
        },
      },
      { new: true }
    );

    if (!claimedProgress) {
      res.status(400).json({
        success: false,
        message: 'You have already claimed today check-in reward! Come back tomorrow.',
      });
      return;
    }

    // Credit coins atomically to user wallet
    const updatedUser = await User.findByIdAndUpdate(
      user._id,
      { $inc: { coins: rewardCoins } },
      { new: true }
    );
    const newBalance = updatedUser?.coins || ((user.coins || 0) + rewardCoins);

    // Create valid Wallet Transaction
    await WalletTransaction.create({
      userId: user._id,
      userNumericId: String(user.userId || user._id),
      userName: user.fullName || user.username || 'User',
      walletType: 'coin',
      transactionType: 'bonus',
      title: `Daily Streak Day ${newStreak} Check-in Bonus`,
      amount: rewardCoins,
      isPositive: true,
      balanceBefore: newBalance - rewardCoins,
      balanceAfter: newBalance,
      status: 'completed',
      metadata: {
        streakCount: newStreak,
        referenceModel: 'CheckInConfig',
      },
    }).catch((txErr) => console.error('Check-in WalletTransaction log warning:', txErr));

    res.json({
      success: true,
      message: `Day ${newStreak} check-in claimed! +${rewardCoins} Coins added to your wallet.`,
      data: {
        streakCount: newStreak,
        rewardCoins,
        newBalance,
        checkInClaimed: true,
      },
    });
  } catch (error: any) {
    console.error('Error claiming check-in:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to claim daily check-in',
      error: error.message,
    });
  }
};

/**
 * POST /api/daily-tasks/claim/:taskKey
 * Claims reward coins for a completed mission
 */
export const claimTaskReward = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { taskKey } = req.params;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const task = await DailyTask.findOne({ taskKey, isActive: true });
    if (!task) {
      res.status(404).json({ success: false, message: 'Task not found or is currently inactive' });
      return;
    }

    const todayStr = getTodayDateString();
    const progress = await UserTaskProgress.findOne({ userId, dateString: todayStr });

    if (!progress) {
      res.status(400).json({ success: false, message: 'No progress recorded for today' });
      return;
    }

    if (progress.claimedTaskKeys.includes(taskKey)) {
      res.status(400).json({ success: false, message: 'You have already claimed this task reward today' });
      return;
    }

    const progressMap = progress.taskProgress instanceof Map
      ? Object.fromEntries(progress.taskProgress)
      : (progress.taskProgress || {});

    const currentVal = Number(progressMap[taskKey] || 0);
    if (currentVal < task.targetValue) {
      res.status(400).json({
        success: false,
        message: `Task not completed yet (${currentVal}/${task.targetValue} ${task.unit}). Complete the task to claim coins.`,
      });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    // Atomically mark taskKey claimed BEFORE crediting coins to prevent duplicate claim races
    const claimedProgress = await UserTaskProgress.findOneAndUpdate(
      { _id: progress._id, claimedTaskKeys: { $ne: taskKey } },
      { $addToSet: { claimedTaskKeys: taskKey } },
      { new: true }
    );

    if (!claimedProgress) {
      res.status(400).json({ success: false, message: 'You have already claimed this task reward today' });
      return;
    }

    const updatedUser = await User.findByIdAndUpdate(
      user._id,
      { $inc: { coins: task.rewardCoins } },
      { new: true }
    );
    const newBalance = updatedUser?.coins || ((user.coins || 0) + task.rewardCoins);

    // Create valid Wallet Transaction
    await WalletTransaction.create({
      userId: user._id,
      userNumericId: String(user.userId || user._id),
      userName: user.fullName || user.username || 'User',
      walletType: 'coin',
      transactionType: 'bonus',
      title: `Daily Mission Reward: ${task.title}`,
      amount: task.rewardCoins,
      isPositive: true,
      balanceBefore: newBalance - task.rewardCoins,
      balanceAfter: newBalance,
      status: 'completed',
      metadata: {
        taskKey,
        referenceModel: 'DailyTask',
      },
    }).catch((txErr) => console.error('Task claim WalletTransaction log warning:', txErr));

    res.json({
      success: true,
      message: `Congratulations! +${task.rewardCoins} Coins claimed for ${task.title}! 🎉`,
      rewardCoins: task.rewardCoins,
      totalCoins: newBalance,
      data: {
        taskKey,
        rewardCoins: task.rewardCoins,
        newBalance,
        claimedTaskKeys: claimedProgress.claimedTaskKeys,
      },
    });
  } catch (error: any) {
    console.error('Error claiming task reward:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to claim task reward',
      error: error.message,
    });
  }
};

/**
 * POST /api/daily-tasks/progress
 * Increments progress for an action
 */
export const reportTaskProgress = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { taskKey, increment = 1 } = req.body;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    if (!taskKey) {
      res.status(400).json({ success: false, message: 'Task key is required' });
      return;
    }

    const todayStr = getTodayDateString();
    let progress = await UserTaskProgress.findOne({ userId, dateString: todayStr });

    if (!progress) {
      progress = new UserTaskProgress({
        userId,
        dateString: todayStr,
        checkInClaimed: false,
        streakCount: 0,
        taskProgress: {},
        claimedTaskKeys: [],
      });
    }

    const progressMap = progress.taskProgress instanceof Map
      ? Object.fromEntries(progress.taskProgress)
      : (progress.taskProgress || {});

    const currentVal = Number(progressMap[taskKey] || 0);
    const newVal = currentVal + Math.max(1, Number(increment) || 1);

    if (progress.taskProgress instanceof Map) {
      progress.taskProgress.set(taskKey, newVal);
    } else {
      progress.taskProgress = { ...progressMap, [taskKey]: newVal };
    }

    await progress.save();

    res.json({
      success: true,
      taskKey,
      currentValue: newVal,
    });
  } catch (error: any) {
    console.error('Error reporting task progress:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to record progress',
      error: error.message,
    });
  }
};

/**
 * ADMIN: GET /api/daily-tasks/admin
 */
export const getAdminTasksAndConfig = async (_req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultTasks();

    const tasks = await DailyTask.find().sort({ sortOrder: 1, createdAt: 1 });
    let checkInConfig = await CheckInConfig.findOne();

    if (!checkInConfig) {
      checkInConfig = await CheckInConfig.create({
        dayRewards: [10, 15, 20, 30, 50, 70, 100],
        day7SpecialRewardTitle: 'Golden Luxury Frame (1 Day)',
        isActive: true,
      });
    }

    res.json({
      success: true,
      tasks,
      checkInConfig,
    });
  } catch (error: any) {
    console.error('Error in getAdminTasksAndConfig:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch admin tasks',
      error: error.message,
    });
  }
};

/**
 * ADMIN: POST /api/daily-tasks/admin/task
 */
export const createAdminTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      taskKey,
      title,
      description,
      icon = 'gift',
      targetValue = 1,
      unit = 'times',
      rewardCoins = 10,
      category = 'daily',
      targetRole = 'all',
      sortOrder = 0,
      isActive = true,
      navigationAction = 'explore_rooms',
    } = req.body;

    if (!taskKey || !title) {
      res.status(400).json({ success: false, message: 'Task Key and Title are required' });
      return;
    }

    const cleanKey = taskKey.trim().toLowerCase().replace(/\s+/g, '_');
    const existing = await DailyTask.findOne({ taskKey: cleanKey });
    if (existing) {
      res.status(400).json({ success: false, message: 'A task with this Key already exists' });
      return;
    }

    const newTask = new DailyTask({
      taskKey: cleanKey,
      title: title.trim(),
      description: description?.trim() || '',
      icon: icon.trim(),
      targetValue: Number(targetValue) || 1,
      unit: unit.trim(),
      rewardCoins: Number(rewardCoins) || 10,
      category,
      targetRole,
      sortOrder: Number(sortOrder) || 0,
      isActive: Boolean(isActive),
      navigationAction,
    });

    await newTask.save();

    res.status(201).json({
      success: true,
      message: 'Task created successfully',
      data: newTask,
    });
  } catch (error: any) {
    console.error('Error creating task:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create task',
      error: error.message,
    });
  }
};

/**
 * ADMIN: PUT /api/daily-tasks/admin/task/:id
 */
export const updateAdminTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      title,
      description,
      icon,
      targetValue,
      unit,
      rewardCoins,
      category,
      targetRole,
      sortOrder,
      isActive,
      navigationAction,
    } = req.body;

    const task = await DailyTask.findById(id);
    if (!task) {
      res.status(404).json({ success: false, message: 'Task not found' });
      return;
    }

    if (title) task.title = title.trim();
    if (description !== undefined) task.description = description.trim();
    if (icon) task.icon = icon.trim();
    if (targetValue !== undefined) task.targetValue = Number(targetValue);
    if (unit) task.unit = unit.trim();
    if (rewardCoins !== undefined) task.rewardCoins = Number(rewardCoins);
    if (category) task.category = category;
    if (targetRole) task.targetRole = targetRole;
    if (sortOrder !== undefined) task.sortOrder = Number(sortOrder);
    if (isActive !== undefined) task.isActive = Boolean(isActive);
    if (navigationAction) task.navigationAction = navigationAction;

    await task.save();

    res.json({
      success: true,
      message: 'Task updated successfully',
      data: task,
    });
  } catch (error: any) {
    console.error('Error updating task:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update task',
      error: error.message,
    });
  }
};

/**
 * ADMIN: PATCH /api/daily-tasks/admin/task/:id/toggle
 */
export const toggleAdminTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const task = await DailyTask.findById(id);
    if (!task) {
      res.status(404).json({ success: false, message: 'Task not found' });
      return;
    }

    task.isActive = !task.isActive;
    await task.save();

    res.json({
      success: true,
      message: `Task is now ${task.isActive ? 'Active' : 'Inactive'}`,
      data: task,
    });
  } catch (error: any) {
    console.error('Error toggling task:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to toggle task status',
      error: error.message,
    });
  }
};

/**
 * ADMIN: DELETE /api/daily-tasks/admin/task/:id
 */
export const deleteAdminTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const deleted = await DailyTask.findByIdAndDelete(id);
    if (!deleted) {
      res.status(404).json({ success: false, message: 'Task not found' });
      return;
    }

    res.json({
      success: true,
      message: 'Task deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting task:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete task',
      error: error.message,
    });
  }
};

/**
 * ADMIN: PUT /api/daily-tasks/admin/check-in-config
 */
export const updateCheckInConfig = async (req: Request, res: Response): Promise<void> => {
  try {
    const { dayRewards, day7SpecialRewardTitle, isActive } = req.body;

    let config = await CheckInConfig.findOne();
    if (!config) {
      config = new CheckInConfig();
    }

    if (Array.isArray(dayRewards) && dayRewards.length === 7) {
      config.dayRewards = dayRewards.map((v) => Number(v) || 10);
    }
    if (day7SpecialRewardTitle !== undefined) {
      config.day7SpecialRewardTitle = String(day7SpecialRewardTitle).trim();
    }
    if (isActive !== undefined) {
      config.isActive = Boolean(isActive);
    }

    await config.save();

    res.json({
      success: true,
      message: 'Check-in rewards configuration updated successfully',
      data: config,
    });
  } catch (error: any) {
    console.error('Error updating check-in config:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update check-in config',
      error: error.message,
    });
  }
};

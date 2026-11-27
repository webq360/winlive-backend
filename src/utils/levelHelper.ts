import { Level } from '../models/Level';

export interface LevelProgressResult {
  levelNumber: number;
  progress: number;
  currentLevel: any;
  nextLevel: any;
  tierExp: number;
  tierTarget: number;
  needed: number;
}

/**
 * Calculates current level number, progress ratio, and tier information
 * based on step-by-step required coin/bean thresholds set in MongoDB by Admin.
 */
export async function calculateLevelFromExp(
  exp: number,
  type: 'wealth' | 'charm',
  defaultName: string = type === 'wealth' ? 'Starter' : 'Spark'
): Promise<LevelProgressResult> {
  const currentExp = Math.max(0, exp || 0);

  const levels = await Level.find({ type, status: 'active' })
    .sort({ order: 1, coin: 1 })
    .lean();

  if (!levels || levels.length === 0) {
    return {
      levelNumber: 0,
      progress: 0,
      currentLevel: { name: defaultName, order: 0, coin: 0 },
      nextLevel: null,
      tierExp: 0,
      tierTarget: 0,
      needed: 0,
    };
  }

  const firstLevel = levels[0];
  const firstCoin = Number(firstLevel.coin) || 0;

  // Case 1: User has not reached the first level's required threshold yet
  if (currentExp < firstCoin) {
    const tierTarget = firstCoin > 0 ? firstCoin : 1;
    const progress = Math.min(1.0, Math.max(0.0, currentExp / tierTarget));
    const needed = Math.max(0, tierTarget - currentExp);
    return {
      levelNumber: 0,
      progress,
      currentLevel: {
        name: defaultName,
        order: 0,
        coin: 0,
        image: firstLevel.image,
      },
      nextLevel: firstLevel,
      tierExp: currentExp,
      tierTarget,
      needed,
    };
  }

  // Case 2: Step-by-step tier deduction
  let remainingExp = currentExp;
  let currentLevelObj: any = firstLevel;
  let nextLevelObj: any = null;
  let currentLevelIndex = 0;
  let tierExp = 0;
  let tierTarget = 0;
  let allCompleted = false;

  for (let i = 0; i < levels.length; i++) {
    const stepCoin = Number(levels[i].coin) || 0;

    if (i === 0) {
      remainingExp -= stepCoin;
      currentLevelObj = levels[0];
      currentLevelIndex = 0;
      if (levels.length > 1) {
        nextLevelObj = levels[1];
        const nextCoin = Number(nextLevelObj.coin) || 0;
        tierTarget = nextCoin > 0 ? nextCoin : 1;
        tierExp = remainingExp;
      } else {
        allCompleted = true;
      }
    } else {
      if (remainingExp >= stepCoin) {
        remainingExp -= stepCoin;
        currentLevelObj = levels[i];
        currentLevelIndex = i;
        if (i + 1 < levels.length) {
          nextLevelObj = levels[i + 1];
          const nextCoin = Number(nextLevelObj.coin) || 0;
          tierTarget = nextCoin > 0 ? nextCoin : 1;
          tierExp = remainingExp;
        } else {
          nextLevelObj = null;
          allCompleted = true;
          break;
        }
      } else {
        nextLevelObj = levels[i];
        tierTarget = stepCoin > 0 ? stepCoin : 1;
        tierExp = remainingExp;
        break;
      }
    }
  }

  let progress = 1.0;
  let needed = 0;

  if (allCompleted || !nextLevelObj) {
    progress = 1.0;
    needed = 0;
    tierExp = tierTarget;
  } else {
    progress = Math.min(1.0, Math.max(0.0, tierExp / (tierTarget || 1)));
    needed = Math.max(0, tierTarget - tierExp);
  }

  const levelNumber = currentLevelObj.order ?? (currentLevelIndex + 1);

  return {
    levelNumber,
    progress,
    currentLevel: currentLevelObj,
    nextLevel: nextLevelObj,
    tierExp,
    tierTarget,
    needed,
  };
}

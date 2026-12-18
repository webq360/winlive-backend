import { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { Game, IGame } from '../models/Game';
import { isGameCatalogEnabled, setGameCatalogEnabled } from '../models/GameCatalogSettings';
import { GameHistory } from '../models/GameHistory';

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const formatGame = (game: IGame) => ({ ...game.toObject(), id: game.id });
const publicGame = (game: IGame) => ({
  id: game.id,
  name: game.name,
  image: game.image,
  category: game.category,
  broadcastEnabled: game.broadcastEnabled === true,
});

function catalogChanged(req: Request) {
  req.app.get('socketService')?.emitGameCatalogChanged();
}

function gameUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export const getGameSettings = async (_req: Request, res: Response): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { enabled: await isGameCatalogEnabled() } });
};

export const updateGameSettings = async (req: Request, res: Response): Promise<void> => {
  const { enabled } = req.body ?? {};
  if (typeof enabled !== 'boolean') {
    res.status(400).json({ success: false, message: 'Enabled must be a boolean' });
    return;
  }

  await setGameCatalogEnabled(enabled);
  catalogChanged(req);
  res.json({ success: true, data: { enabled } });
};

export const getGameCatalog = async (_req: Request, res: Response): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  const enabled = await isGameCatalogEnabled();
  const games = enabled
    ? await Game.find({ status: 'active' }).sort({ order: 1, createdAt: -1 })
    : [];
  res.json({ success: true, data: { enabled, games: games.filter((game) => gameUrl(game.link)).map(publicGame) } });
};

function isGameAdmin(req: Request): boolean {
  const role = (req as Request & { user?: { role: string } }).user?.role;
  return role === 'admin' || role === 'superadmin';
}

export const getGames = (req: Request, res: Response): Promise<void> => listGames(req, res, isGameAdmin(req));

export const getManagedGames = (req: Request, res: Response): Promise<void> => listGames(req, res, true);

export const getBroadcastManagedGames = async (_req: Request, res: Response): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  const games = await Game.find().sort({ order: 1, createdAt: -1 });
  res.json({ success: true, data: games.map((game) => ({ ...publicGame(game), status: game.status })) });
};

export const setBroadcastGames = async (req: Request, res: Response): Promise<void> => {
  const { ids, enabled } = req.body ?? {};
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 ||
      ids.some((id: unknown) => typeof id !== 'string' || !isValidObjectId(id)) || typeof enabled !== 'boolean') {
    res.status(400).json({ success: false, message: 'Choose valid games and a broadcast setting.' });
    return;
  }
  const uniqueIds = [...new Set(ids)];
  const found = await Game.countDocuments({ _id: { $in: uniqueIds } });
  if (found !== uniqueIds.length) {
    res.status(404).json({ success: false, message: 'A selected game no longer exists. Refresh and try again.' });
    return;
  }
  await Game.updateMany({ _id: { $in: uniqueIds } }, { $set: { broadcastEnabled: enabled } });
  catalogChanged(req);
  res.json({ success: true, data: { updated: uniqueIds.length } });
};

async function listGames(req: Request, res: Response, isAdmin: boolean): Promise<void> {
  res.set('Cache-Control', 'no-store');
  if (!isAdmin && !(await isGameCatalogEnabled())) {
    res.json({ success: true, data: [] });
    return;
  }

  const { status, search, category } = req.query;
  const query: Record<string, unknown> = {};
  if (!isAdmin) query.status = 'active';
  if (isAdmin && (status === 'active' || status === 'inactive')) query.status = status;
  if (typeof category === 'string' && category !== 'all') query.category = category;
  if (typeof search === 'string' && search.trim()) {
    const searchRegex = new RegExp(escapeRegExp(search.trim().slice(0, 100)), 'i');
    query.$or = [{ name: searchRegex }, { category: searchRegex }];
  }

  const games = await Game.find(query).sort({ order: 1, createdAt: -1 });
  const data = isAdmin ? games.map(formatGame) : games.filter((game) => gameUrl(game.link)).map(publicGame);
  res.json({ success: true, data });
};

export const getGameById = async (req: Request, res: Response): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  const isAdmin = isGameAdmin(req);
  const id = req.params.id as string;
  const game = isValidObjectId(id) ? await Game.findById(id) : null;
  if (isAdmin && game) {
    res.json({ success: true, data: formatGame(game) });
    return;
  }

  await respondWithPlayableGame(game, res);
};

export const launchGame = async (req: Request, res: Response): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  const id = req.params.id;
  await respondWithPlayableGame(isValidObjectId(id) ? await Game.findById(id) : null, res);
};

async function respondWithPlayableGame(game: IGame | null, res: Response) {
  const link = game?.status === 'active' && (await isGameCatalogEnabled()) ? gameUrl(game.link) : null;
  if (!game || !link) {
    res.status(404).json({ success: false, message: 'This game is unavailable' });
    return;
  }
  res.json({ success: true, data: { ...publicGame(game), link } });
}

function applyGameFields(game: IGame, body: Record<string, unknown>, creating: boolean) {
  for (const field of ['name', 'link', 'image', 'category'] as const) {
    const value = body[field];
    if (value !== undefined) {
      if (typeof value !== 'string') throw new Error(`Invalid ${field}`);
      game[field] = value.trim();
    }
  }
  if (creating || body.link !== undefined) {
    if (!gameUrl(game.link)) throw new Error('Enter a valid HTTP or HTTPS game URL');
  }
  for (const field of ['minWinPercent', 'maxWinPercent', 'order'] as const) {
    const value = body[field];
    if (value !== undefined) {
      if ((typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) || !Number.isFinite(Number(value))) {
        throw new Error(`Invalid ${field}`);
      }
      game[field] = Number(value);
    }
  }
  if (game.minWinPercent > game.maxWinPercent) {
    throw new Error('Minimum win percentage must be at most the maximum');
  }
  if (body.status !== undefined) {
    if (body.status !== 'active' && body.status !== 'inactive') throw new Error('Invalid game status');
    game.status = body.status;
  }
  if (body.broadcastEnabled !== undefined) {
    if (typeof body.broadcastEnabled !== 'boolean') throw new Error('Broadcast Games must be a boolean');
    game.broadcastEnabled = body.broadcastEnabled;
  }
}

export const createGame = async (req: Request, res: Response): Promise<void> => {
  try {
    const game = new Game({ order: await Game.countDocuments() + 1 });
    applyGameFields(game, req.body ?? {}, true);
    await game.save();
    catalogChanged(req);
    res.status(201).json({ success: true, data: formatGame(game) });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateGame = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const game = isValidObjectId(id) ? await Game.findById(id) : null;
    if (!game) {
      res.status(404).json({ success: false, message: 'Game not found' });
      return;
    }
    applyGameFields(game, req.body ?? {}, false);
    await game.save();
    catalogChanged(req);
    res.json({ success: true, data: formatGame(game) });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteGame = async (req: Request, res: Response): Promise<void> => {
  const id = req.params.id as string;
  const game = isValidObjectId(id) ? await Game.findByIdAndDelete(id) : null;
  if (!game) {
    res.status(404).json({ success: false, message: 'Game not found' });
    return;
  }
  catalogChanged(req);
  res.json({ success: true, message: 'Game deleted successfully' });
};

export const toggleGameStatus = async (req: Request, res: Response): Promise<void> => {
  const id = req.params.id as string;
  const status = req.body?.status;
  if (status !== undefined && status !== 'active' && status !== 'inactive') {
    res.status(400).json({ success: false, message: 'Invalid game status' });
    return;
  }
  const game = isValidObjectId(id)
    ? await Game.findByIdAndUpdate(
        id,
        [{ $set: { status: status ?? { $cond: [{ $eq: ['$status', 'active'] }, 'inactive', 'active'] } } }],
        { new: true }
      )
    : null;
  if (!game) {
    res.status(404).json({ success: false, message: 'Game not found' });
    return;
  }
  catalogChanged(req);
  res.json({ success: true, data: formatGame(game) });
};

/* ==========================================================================
   Game History Controllers
   ========================================================================== */

export const getGameHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { gameId, userId, outcome, date, startDate, endDate, limit = 100, page = 1 } = req.query;
    const query: Record<string, any> = {};

    if (gameId && gameId !== 'all') {
      query.gameId = gameId;
    }
    if (userId) {
      query.$or = [{ userId }, { userNumericId: userId }, { userName: new RegExp(String(userId).trim(), 'i') }];
    }
    if (outcome && outcome !== 'all') {
      query.outcome = outcome;
    }
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        const start = new Date(String(startDate));
        start.setHours(0, 0, 0, 0);
        query.createdAt.$gte = start;
      }
      if (endDate) {
        const end = new Date(String(endDate));
        end.setHours(23, 59, 59, 999);
        query.createdAt.$lte = end;
      }
    } else if (date && date !== 'all') {
      const start = new Date(String(date));
      start.setHours(0, 0, 0, 0);
      const end = new Date(String(date));
      end.setHours(23, 59, 59, 999);
      query.createdAt = { $gte: start, $lte: end };
    }

    const skip = (Number(page) - 1) * Number(limit);
    const history = await GameHistory.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit));

    const total = await GameHistory.countDocuments(query);

    const formatted = history.map((h) => ({
      ...h.toObject(),
      id: h._id.toString(),
    }));

    res.status(200).json({
      success: true,
      data: formatted,
      total,
      page: Number(page),
      limit: Number(limit),
    });
  } catch (error: any) {
    console.error('Error fetching game history:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const recordGamePlay = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      gameId,
      gameName,
      userId,
      userNumericId,
      userName,
      userAvatar,
      adminCoin = 0,
      betCoins = 0,
      winCoins = 0,
      winnerCoinMinus = 0,
      totalAddCoin = 0,
      outcome,
      winPercent = 0,
      transactionId,
      roundId,
      info,
    } = req.body;

    if (!gameId) {
      res.status(400).json({ success: false, message: 'Game ID is required' });
      return;
    }

    const calculatedOutcome = outcome || (winCoins > 0 ? 'win' : 'lose');
    const finalWinnerCoinMinus = winnerCoinMinus || winCoins;
    const finalTotalAddCoin = totalAddCoin || betCoins;

    const historyRecord = new GameHistory({
      gameId,
      gameName: gameName || 'Game',
      userId,
      userNumericId: userNumericId || '',
      userName: userName || 'Player',
      userAvatar: userAvatar || '',
      adminCoin: Number(adminCoin) || 0,
      betCoins: Number(finalTotalAddCoin),
      winCoins: Number(finalWinnerCoinMinus),
      winnerCoinMinus: Number(finalWinnerCoinMinus),
      totalAddCoin: Number(finalTotalAddCoin),
      outcome: calculatedOutcome,
      winPercent: Number(winPercent),
      transactionId: transactionId || `TXN_${Date.now()}_${Math.random().toString(36).substring(7)}`,
      roundId: roundId || `RND_${Date.now().toString().slice(-6)}`,
      info: info || '',
    });

    await historyRecord.save();

    // Increment game stats
    await Game.findByIdAndUpdate(gameId, {
      $inc: {
        totalPlayed: 1,
        totalBetCoins: Number(finalTotalAddCoin),
        totalWinCoins: Number(finalWinnerCoinMinus),
      },
    });

    res.status(201).json({
      success: true,
      data: {
        ...historyRecord.toObject(),
        id: historyRecord._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error recording game play:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};



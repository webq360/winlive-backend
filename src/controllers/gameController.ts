import { Request, Response } from 'express';
import { Game } from '../models/Game';
import { GameHistory } from '../models/GameHistory';

/* ==========================================================================
   Game CRUD Controllers
   ========================================================================== */

export const getGames = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, search, category } = req.query;
    const query: Record<string, any> = {};

    if (status && status !== 'all') {
      query.status = status;
    }
    if (category && category !== 'all') {
      query.category = category;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [{ name: searchRegex }, { category: searchRegex }];
    }

    const games = await Game.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = games.map((g) => ({
      ...g.toObject(),
      id: g._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching games:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getGameById = async (req: Request, res: Response): Promise<void> => {
  try {
    const game = await Game.findById(req.params.id);
    if (!game) {
      res.status(404).json({ success: false, message: 'Game not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...game.toObject(),
        id: game._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createGame = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      name,
      link,
      image,
      minWinPercent = 10,
      maxWinPercent = 80,
      category = 'General',
      status = 'active',
      order,
    } = req.body;

    if (!name || !name.trim()) {
      res.status(400).json({ success: false, message: 'Game Name is required' });
      return;
    }
    if (!link || !link.trim()) {
      res.status(400).json({ success: false, message: 'Game Link is required' });
      return;
    }

    const count = await Game.countDocuments();

    const game = new Game({
      name: name.trim(),
      link: link.trim(),
      image: image ? image.trim() : '',
      minWinPercent: Number(minWinPercent) || 0,
      maxWinPercent: Number(maxWinPercent) || 100,
      category: category ? category.trim() : 'General',
      status,
      order: order !== undefined && order !== null ? Number(order) : count + 1,
    });

    await game.save();
    res.status(201).json({
      success: true,
      data: {
        ...game.toObject(),
        id: game._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating game:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateGame = async (req: Request, res: Response): Promise<void> => {
  try {
    const updateData: any = { ...req.body };
    if (updateData.name) updateData.name = updateData.name.trim();
    if (updateData.link) updateData.link = updateData.link.trim();
    if (updateData.image !== undefined) updateData.image = updateData.image.trim();
    if (updateData.minWinPercent !== undefined) updateData.minWinPercent = Number(updateData.minWinPercent);
    if (updateData.maxWinPercent !== undefined) updateData.maxWinPercent = Number(updateData.maxWinPercent);

    const game = await Game.findByIdAndUpdate(req.params.id, updateData, { new: true });
    if (!game) {
      res.status(404).json({ success: false, message: 'Game not found' });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        ...game.toObject(),
        id: game._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating game:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteGame = async (req: Request, res: Response): Promise<void> => {
  try {
    const game = await Game.findByIdAndDelete(req.params.id);
    if (!game) {
      res.status(404).json({ success: false, message: 'Game not found' });
      return;
    }
    res.status(200).json({ success: true, message: 'Game deleted successfully' });
  } catch (error: any) {
    console.error('Error deleting game:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleGameStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const game = await Game.findById(req.params.id);
    if (!game) {
      res.status(404).json({ success: false, message: 'Game not found' });
      return;
    }
    game.status = game.status === 'active' ? 'inactive' : 'active';
    await game.save();

    res.status(200).json({
      success: true,
      data: {
        ...game.toObject(),
        id: game._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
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



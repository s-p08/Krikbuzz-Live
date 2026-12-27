import { asyncHandler } from '../middleware/asyncHandler.js';
import { AppError } from '../middleware/errorHandler.js';
import { getMatchRepository } from '../repositories/index.js';

const MAX_SIMULATE_COUNT = 30;

export const simulateMatch = asyncHandler(async (req, res) => {
  const matchId = req.params.id;
  const rawCount = req.body?.count;
  let count = 1;

  if (rawCount !== undefined) {
    if (
      !Number.isInteger(rawCount) ||
      rawCount < 1 ||
      rawCount > MAX_SIMULATE_COUNT
    ) {
      throw new AppError(
        400,
        `count must be an integer between 1 and ${MAX_SIMULATE_COUNT}`,
        'INVALID_COUNT'
      );
    }
    count = rawCount;
  }

  const matchRepo = req.app?.locals?.matchRepository ?? getMatchRepository();
  const match = await matchRepo.getMatch(matchId);
  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
  }

  const simulator = req.app?.locals?.simulator;
  if (!simulator || simulator.matchId !== matchId) {
    throw new AppError(
      400,
      `No active simulator configured for match: ${matchId}`,
      'SIMULATOR_UNAVAILABLE'
    );
  }

  const predictionService = req.app?.locals?.predictionService;
  const balls = [];
  let latestMatch = match;

  for (let i = 0; i < count; i += 1) {
    const result = await simulator.tick();
    if (result) {
      balls.push(result.ball);
      latestMatch = result.match;
      if (predictionService) {
        await predictionService.handleBall(result.ball);
      }
    }
  }

  const { currentBatters, pendingTransition, ...publicMatch } = latestMatch;

  res.status(200).json({
    matchId,
    count: balls.length,
    ball: balls[balls.length - 1] ?? null,
    balls,
    match: publicMatch,
  });
});

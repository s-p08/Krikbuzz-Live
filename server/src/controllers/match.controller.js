import { asyncHandler } from '../middleware/asyncHandler.js';
import { AppError } from '../middleware/errorHandler.js';
import { getMatchRepository } from '../repositories/index.js';

const resolveRepository = (req) =>
  req.app?.locals?.matchRepository ?? getMatchRepository();

const serializeMatch = (match) => {
  // Strip internal simulation bookkeeping fields from public API response
  const {
    currentBatters,
    pendingTransition,
    createdAt,
    updatedAt,
    ...publicFields
  } = match;
  return {
    ...publicFields,
    updatedAt: updatedAt ?? createdAt ?? null,
  };
};

const parseSinceParam = (rawSince) => {
  if (rawSince === undefined || rawSince === '') {
    return 0;
  }
  if (Array.isArray(rawSince)) {
    throw new AppError(
      400,
      'Query parameter "since" must be a single non-negative integer',
      'INVALID_SINCE'
    );
  }
  const str = String(rawSince).trim();
  if (!/^\d+$/.test(str)) {
    throw new AppError(
      400,
      'Query parameter "since" must be a non-negative integer',
      'INVALID_SINCE'
    );
  }
  const parsed = Number.parseInt(str, 10);
  if (!Number.isSafeInteger(parsed)) {
    throw new AppError(
      400,
      'Query parameter "since" is out of safe integer range',
      'INVALID_SINCE'
    );
  }
  return parsed;
};

export const listMatches = asyncHandler(async (req, res) => {
  const repository = resolveRepository(req);
  const matches = await repository.listMatches();
  res.status(200).json({ matches: matches.map(serializeMatch) });
});

export const getMatchBalls = asyncHandler(async (req, res) => {
  const repository = resolveRepository(req);
  const matchId = req.params.id;
  const sinceSeq = parseSinceParam(req.query.since);

  const match = await repository.getMatch(matchId);
  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
  }

  const balls = await repository.getBallsSince(matchId, sinceSeq);
  res.status(200).json({ balls });
});

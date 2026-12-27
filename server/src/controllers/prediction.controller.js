import { asyncHandler } from '../middleware/asyncHandler.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  getMatchRepository,
  getPredictionRepository,
} from '../repositories/index.js';
import { PredictionService } from '../services/predictionService.js';

const resolvePredictionService = (req) => {
  if (req.app?.locals?.predictionService) {
    return req.app.locals.predictionService;
  }
  return new PredictionService({
    matchRepository: req.app?.locals?.matchRepository ?? getMatchRepository(),
    predictionRepository:
      req.app?.locals?.predictionRepository ?? getPredictionRepository(),
  });
};

export const createPrediction = asyncHandler(async (req, res) => {
  const { innings, over, bucket } = req.body ?? {};
  const matchId = req.params.id;
  const service = resolvePredictionService(req);

  const prediction = await service.placePrediction({
    matchId,
    user: req.user,
    innings,
    over,
    bucket,
  });

  res.status(201).json({ prediction });
});

export const getLeaderboard = asyncHandler(async (req, res) => {
  const matchId = req.params.id;
  const service = resolvePredictionService(req);
  const result = await service.getLeaderboard(matchId);
  res.status(200).json(result);
});

export const requireValidMatchId = (req, _res, next) => {
  if (!req.params.id || !req.params.id.trim()) {
    return next(new AppError(400, 'Match id is required', 'INVALID_MATCH_ID'));
  }
  return next();
};

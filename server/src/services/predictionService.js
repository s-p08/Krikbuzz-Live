import { AppError } from '../middleware/errorHandler.js';
import {
  computeOverRuns,
  getOverLockReason,
  isValidBucket,
  scorePrediction,
} from './predictionEngine.js';

export class PredictionService {
  constructor({ matchRepository, predictionRepository, onLeaderboardUpdate = null }) {
    this.matchRepository = matchRepository;
    this.predictionRepository = predictionRepository;
    this.onLeaderboardUpdate = onLeaderboardUpdate;
    // Per-process guard against redundant work and concurrent double-scoring races
    this.scoredOverKeys = new Set();
    this.inFlightOvers = new Map();
  }

  async placePrediction({ matchId, user, innings, over, bucket }) {
    if (!Number.isInteger(innings) || (innings !== 1 && innings !== 2)) {
      throw new AppError(400, 'innings must be integer 1 or 2', 'INVALID_PREDICTION');
    }
    if (!Number.isInteger(over) || over < 1) {
      throw new AppError(400, 'over must be a positive integer', 'INVALID_PREDICTION');
    }
    if (!isValidBucket(bucket)) {
      throw new AppError(
        400,
        'bucket must be one of "0-5", "6-10", or "11+"',
        'INVALID_BUCKET'
      );
    }

    const match = await this.matchRepository.getMatch(matchId);
    if (!match) {
      throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
    }

    const hasDeliveryInTargetOver =
      innings === match.innings
        ? await this.matchRepository.hasBallInOver(
            matchId,
            match.cycle,
            innings,
            over
          )
        : false;

    const lockReason = getOverLockReason({
      match,
      innings,
      over,
      hasDeliveryInTargetOver,
    });
    if (lockReason) {
      throw new AppError(409, lockReason, 'OVER_LOCKED');
    }

    try {
      return await this.predictionRepository.createPrediction({
        matchId,
        cycle: match.cycle,
        innings,
        over,
        userId: user.id,
        userName: user.name,
        bucket,
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new AppError(
          409,
          `You already submitted a prediction for innings ${innings}, over ${over}`,
          'DUPLICATE_PREDICTION'
        );
      }
      throw err;
    }
  }

  async scoreCompletedOver({ matchId, cycle, innings, over }) {
    const overKey = `${matchId}::${cycle}::${innings}::${over}`;
    if (this.scoredOverKeys.has(overKey)) {
      return { scoredCount: 0, alreadyScored: true };
    }
    if (this.inFlightOvers.has(overKey)) {
      return this.inFlightOvers.get(overKey);
    }

    const runScoring = async () => {
      const pending = await this.predictionRepository.findPendingForOver({
        matchId,
        cycle,
        innings,
        over,
      });

      if (pending.length === 0) {
        this.scoredOverKeys.add(overKey);
        return { scoredCount: 0, alreadyScored: false };
      }

      const overBalls = await this.matchRepository.getBallsForOver(
        matchId,
        cycle,
        innings,
        over
      );
      const actualRuns = computeOverRuns(overBalls);

      let scoredCount = 0;
      for (const prediction of pending) {
        const result = scorePrediction(prediction.bucket, actualRuns);
        const updated = await this.predictionRepository.markScored(prediction.id, {
          actualRuns: result.actualRuns,
          actualBucket: result.actualBucket,
          pointsAwarded: result.points,
        });
        if (updated) {
          scoredCount += 1;
        }
      }

      this.scoredOverKeys.add(overKey);

      if (scoredCount > 0 && typeof this.onLeaderboardUpdate === 'function') {
        const leaderboard = await this.predictionRepository.getLeaderboard(matchId);
        this.onLeaderboardUpdate(matchId, leaderboard);
      }

      return {
        scoredCount,
        actualRuns,
        alreadyScored: false,
      };
    };

    const promise = runScoring().finally(() => {
      this.inFlightOvers.delete(overKey);
    });
    this.inFlightOvers.set(overKey, promise);
    return promise;
  }

  async handleBall(ball) {
    if (!ball.overCompleted && !ball.inningsCompleted) {
      return null;
    }
    return this.scoreCompletedOver({
      matchId: ball.matchId,
      cycle: ball.cycle,
      innings: ball.innings,
      over: ball.over,
    });
  }

  async getLeaderboard(matchId) {
    const match = await this.matchRepository.getMatch(matchId);
    if (!match) {
      throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
    }
    const leaderboard = await this.predictionRepository.getLeaderboard(matchId);
    return { matchId, leaderboard };
  }
}

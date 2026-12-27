// Pure prediction buckets, scoring rules, and server-side locking logic.
// Free of Express and Mongoose dependencies so it can be unit tested directly.

import { LEGAL_BALLS_PER_OVER } from './cricketEngine.js';

export const PREDICTION_BUCKETS = Object.freeze(['0-5', '6-10', '11+']);

export const isValidBucket = (bucket) =>
  typeof bucket === 'string' && PREDICTION_BUCKETS.includes(bucket);

export const runsToBucket = (runs) => {
  if (!Number.isFinite(runs) || runs < 0) {
    throw new Error(`Invalid over runs value: ${runs}`);
  }
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
};

export const scorePrediction = (predictedBucket, actualRuns) => {
  if (!isValidBucket(predictedBucket)) {
    throw new Error(`Invalid prediction bucket: "${predictedBucket}"`);
  }
  const actualBucket = runsToBucket(actualRuns);
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  const distance = Math.abs(predictedIdx - actualIdx);

  let points = 0;
  if (distance === 0) points = 10;
  else if (distance === 1) points = 3;

  return {
    actualRuns,
    actualBucket,
    points,
    isExact: distance === 0,
    isAdjacent: distance === 1,
  };
};

export const computeOverRuns = (balls = []) =>
  balls.reduce((sum, ball) => sum + (ball.totalRuns ?? 0), 0);

// Determines whether predictions for (cycle, innings, over) are locked based on
// authoritative server-side match state and whether any delivery in that over exists.
export const getOverLockReason = ({
  match,
  innings,
  over,
  hasDeliveryInTargetOver = false,
}) => {
  if (over < 1 || over > match.oversPerInnings) {
    return `Over must be between 1 and ${match.oversPerInnings}`;
  }

  // If the current match cycle is finished and awaiting next cycle rollover
  if (match.pendingTransition === 'newCycle') {
    return 'Current match has ended; wait for the next cycle to begin';
  }

  // Past innings are always locked
  if (innings < match.innings) {
    return `Innings ${innings} has already completed`;
  }

  // Innings 1 finished (during brief transition pause before innings 2 starts)
  if (innings === 1 && match.pendingTransition === 'innings2') {
    return 'Innings 1 has already completed';
  }

  // Future innings (innings 2 while innings 1 is live) is open
  if (innings > match.innings) {
    return null;
  }

  // Same innings: lock if over already completed OR any delivery (legal or illegal) started it
  const completedOvers = Math.floor((match.legalBalls ?? 0) / LEGAL_BALLS_PER_OVER);
  if (over <= completedOvers) {
    return `Over ${over} of innings ${innings} has already completed`;
  }

  if (hasDeliveryInTargetOver) {
    return `Over ${over} of innings ${innings} has already started and predictions are locked`;
  }

  return null;
};

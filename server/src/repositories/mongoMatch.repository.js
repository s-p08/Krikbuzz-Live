import { BallModel } from '../models/ball.model.js';
import { MatchModel } from '../models/match.model.js';

const toPlainMatch = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const { _id, ...rest } = obj;
  return rest;
};

const toPlainBall = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const { _id, timestamp, ...rest } = obj;
  return {
    ...rest,
    timestamp:
      timestamp instanceof Date ? timestamp.toISOString() : String(timestamp),
  };
};

export const createMongoMatchRepository = () => ({
  type: 'mongodb',

  async getOrCreateMatch(initialState) {
    const existing = await MatchModel.findOne({ id: initialState.id }).lean();
    if (existing) {
      return toPlainMatch(existing);
    }
    const created = await MatchModel.create(initialState);
    return toPlainMatch(created);
  },

  async listMatches() {
    const docs = await MatchModel.find({}).sort({ id: 1 }).lean();
    return docs.map(toPlainMatch);
  },

  async getMatch(matchId) {
    const doc = await MatchModel.findOne({ id: matchId }).lean();
    return toPlainMatch(doc);
  },

  async getLatestBall(matchId) {
    const doc = await BallModel.findOne({ matchId })
      .sort({ seq: -1 })
      .lean();
    return toPlainBall(doc);
  },

  async saveBallAndUpdateMatch(ball, nextMatchState) {
    const savedBall = await BallModel.create(ball);
    const updatedMatch = await MatchModel.findOneAndUpdate(
      { id: nextMatchState.id },
      { $set: nextMatchState },
      { new: true, upsert: true }
    ).lean();
    return {
      ball: toPlainBall(savedBall),
      match: toPlainMatch(updatedMatch),
    };
  },

  async getBallsSince(matchId, sinceSeq = 0) {
    const docs = await BallModel.find({
      matchId,
      seq: { $gt: sinceSeq },
    })
      .sort({ seq: 1 })
      .lean();
    return docs.map(toPlainBall);
  },

  async hasBallInOver(matchId, cycle, innings, over) {
    const doc = await BallModel.exists({ matchId, cycle, innings, over });
    return Boolean(doc);
  },

  async getBallsForOver(matchId, cycle, innings, over) {
    const docs = await BallModel.find({ matchId, cycle, innings, over })
      .sort({ seq: 1 })
      .lean();
    return docs.map(toPlainBall);
  },

  async getBallsForCycle(matchId, cycle) {
    const docs = await BallModel.find({ matchId, cycle })
      .sort({ seq: 1 })
      .lean();
    return docs.map(toPlainBall);
  },

  async updateBallCommentary(matchId, seq, commentary) {
    const doc = await BallModel.findOneAndUpdate(
      { matchId, seq },
      { $set: { commentary } },
      { new: true }
    ).lean();
    return toPlainBall(doc);
  },
});

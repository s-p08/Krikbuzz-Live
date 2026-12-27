import { PredictionModel } from '../models/prediction.model.js';
import { UserModel } from '../models/user.model.js';

const toPublicUser = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: String(obj._id),
    email: obj.email,
    name: obj.name,
    role: obj.role,
  };
};

const toPlainPrediction = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const { _id, ...rest } = obj;
  return {
    id: String(_id),
    ...rest,
  };
};

export const createMongoUserRepository = () => ({
  type: 'mongodb',

  async createUser({ email, name, passwordHash, role = 'fan' }) {
    const doc = await UserModel.create({
      email: email.trim().toLowerCase(),
      name: name.trim(),
      passwordHash,
      role,
    });
    return toPublicUser(doc);
  },

  async findByEmailWithPassword(email) {
    const doc = await UserModel.findOne({ email: email.trim().toLowerCase() })
      .select('+passwordHash')
      .lean();
    if (!doc) return null;
    return {
      ...toPublicUser(doc),
      passwordHash: doc.passwordHash,
    };
  },

  async findById(id) {
    const doc = await UserModel.findById(id).lean();
    return toPublicUser(doc);
  },
});

export const createMongoPredictionRepository = () => ({
  type: 'mongodb',

  async createPrediction(data) {
    const doc = await PredictionModel.create({
      ...data,
      status: 'pending',
      scored: false,
      actualRuns: null,
      actualBucket: null,
      pointsAwarded: null,
      scoredAt: null,
    });
    return toPlainPrediction(doc);
  },

  async findPendingForOver({ matchId, cycle, innings, over }) {
    const docs = await PredictionModel.find({
      matchId,
      cycle,
      innings,
      over,
      scored: false,
    }).lean();
    return docs.map(toPlainPrediction);
  },

  // Atomic compare-and-set prevents duplicate scoring across concurrent calls/workers
  async markScored(predictionId, { actualRuns, actualBucket, pointsAwarded }) {
    const result = await PredictionModel.findOneAndUpdate(
      { _id: predictionId, scored: false },
      {
        $set: {
          scored: true,
          status: 'scored',
          actualRuns,
          actualBucket,
          pointsAwarded,
          scoredAt: new Date(),
        },
      },
      { new: true }
    ).lean();
    return result ? toPlainPrediction(result) : null;
  },

  async getLeaderboard(matchId) {
    const rows = await PredictionModel.aggregate([
      { $match: { matchId, scored: true } },
      {
        $group: {
          _id: '$userId',
          name: { $first: '$userName' },
          points: { $sum: '$pointsAwarded' },
          scoredCount: { $sum: 1 },
          exactHits: {
            $sum: { $cond: [{ $eq: ['$pointsAwarded', 10] }, 1, 0] },
          },
          adjacentHits: {
            $sum: { $cond: [{ $eq: ['$pointsAwarded', 3] }, 1, 0] },
          },
        },
      },
      { $sort: { points: -1, exactHits: -1, name: 1 } },
    ]);

    return rows.map((row, idx) => ({
      rank: idx + 1,
      userId: row._id,
      name: row.name,
      points: row.points,
      scoredCount: row.scoredCount,
      exactHits: row.exactHits,
      adjacentHits: row.adjacentHits,
    }));
  },
});

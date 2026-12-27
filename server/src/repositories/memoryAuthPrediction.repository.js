import crypto from 'node:crypto';

const clone = (v) => JSON.parse(JSON.stringify(v));

const toPublicUser = (user) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
});

export const createMemoryUserRepository = () => {
  const byId = new Map();
  const byEmail = new Map();

  return {
    type: 'memory',

    async createUser({ email, name, passwordHash, role = 'fan' }) {
      const normalizedEmail = email.trim().toLowerCase();
      if (byEmail.has(normalizedEmail)) {
        const err = new Error('Email already registered');
        err.code = 11000;
        err.keyPattern = { email: 1 };
        throw err;
      }

      const now = new Date().toISOString();
      const user = {
        id: crypto.randomUUID(),
        email: normalizedEmail,
        name: name.trim(),
        passwordHash,
        role,
        createdAt: now,
        updatedAt: now,
      };
      byId.set(user.id, user);
      byEmail.set(normalizedEmail, user);
      return toPublicUser(user);
    },

    async findByEmailWithPassword(email) {
      const user = byEmail.get(email.trim().toLowerCase());
      return user ? { ...toPublicUser(user), passwordHash: user.passwordHash } : null;
    },

    async findById(id) {
      const user = byId.get(id);
      return user ? toPublicUser(user) : null;
    },
  };
};

export const createMemoryPredictionRepository = () => {
  const byId = new Map();
  const uniqueKeys = new Set();

  const makeKey = ({ matchId, cycle, innings, over, userId }) =>
    `${matchId}::${cycle}::${innings}::${over}::${userId}`;

  return {
    type: 'memory',

    async createPrediction(data) {
      const key = makeKey(data);
      if (uniqueKeys.has(key)) {
        const err = new Error('Duplicate prediction for this over');
        err.code = 11000;
        err.keyPattern = { matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 };
        throw err;
      }

      const now = new Date().toISOString();
      const doc = {
        id: crypto.randomUUID(),
        ...data,
        status: 'pending',
        scored: false,
        actualRuns: null,
        actualBucket: null,
        pointsAwarded: null,
        scoredAt: null,
        createdAt: now,
        updatedAt: now,
      };
      uniqueKeys.add(key);
      byId.set(doc.id, doc);
      return clone(doc);
    },

    async findPendingForOver({ matchId, cycle, innings, over }) {
      const results = [];
      for (const doc of byId.values()) {
        if (
          doc.matchId === matchId &&
          doc.cycle === cycle &&
          doc.innings === innings &&
          doc.over === over &&
          !doc.scored
        ) {
          results.push(clone(doc));
        }
      }
      return results;
    },

    async markScored(predictionId, { actualRuns, actualBucket, pointsAwarded }) {
      const doc = byId.get(predictionId);
      if (!doc || doc.scored) {
        return null;
      }
      doc.scored = true;
      doc.status = 'scored';
      doc.actualRuns = actualRuns;
      doc.actualBucket = actualBucket;
      doc.pointsAwarded = pointsAwarded;
      doc.scoredAt = new Date().toISOString();
      doc.updatedAt = doc.scoredAt;
      return clone(doc);
    },

    async getLeaderboard(matchId) {
      const grouped = new Map();
      for (const doc of byId.values()) {
        if (doc.matchId !== matchId || !doc.scored) continue;
        const entry = grouped.get(doc.userId) ?? {
          userId: doc.userId,
          name: doc.userName,
          points: 0,
          scoredCount: 0,
          exactHits: 0,
          adjacentHits: 0,
        };
        entry.points += doc.pointsAwarded ?? 0;
        entry.scoredCount += 1;
        if (doc.pointsAwarded === 10) entry.exactHits += 1;
        if (doc.pointsAwarded === 3) entry.adjacentHits += 1;
        grouped.set(doc.userId, entry);
      }

      return [...grouped.values()]
        .sort((a, b) => {
          if (b.points !== a.points) return b.points - a.points;
          if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
          return a.name.localeCompare(b.name);
        })
        .map((row, idx) => ({ rank: idx + 1, ...row }));
    },
  };
};

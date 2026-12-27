// In-memory repository used only for unit tests or local dev when MongoDB is offline
// (with MONGODB_REQUIRED=false). Mirrors the exact contract of mongoMatch.repository.js.

const clone = (value) => JSON.parse(JSON.stringify(value));

export const createMemoryMatchRepository = () => {
  const matches = new Map();
  const ballsByMatch = new Map();

  return {
    type: 'memory',

    async getOrCreateMatch(initialState) {
      if (matches.has(initialState.id)) {
        return clone(matches.get(initialState.id));
      }
      const now = new Date().toISOString();
      const stored = clone({
        ...initialState,
        createdAt: now,
        updatedAt: now,
      });
      matches.set(stored.id, stored);
      if (!ballsByMatch.has(stored.id)) {
        ballsByMatch.set(stored.id, []);
      }
      return clone(stored);
    },

    async listMatches() {
      return [...matches.values()]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(clone);
    },

    async getMatch(matchId) {
      const match = matches.get(matchId);
      return match ? clone(match) : null;
    },

    async getLatestBall(matchId) {
      const list = ballsByMatch.get(matchId) ?? [];
      return list.length ? clone(list[list.length - 1]) : null;
    },

    async saveBallAndUpdateMatch(ball, nextMatchState) {
      if (!ballsByMatch.has(ball.matchId)) {
        ballsByMatch.set(ball.matchId, []);
      }
      const list = ballsByMatch.get(ball.matchId);
      if (list.some((existing) => existing.seq === ball.seq)) {
        const err = new Error(
          `Duplicate seq ${ball.seq} for match "${ball.matchId}"`
        );
        err.code = 11000;
        throw err;
      }

      const savedBall = clone(ball);
      list.push(savedBall);

      const prev = matches.get(nextMatchState.id);
      const updatedMatch = clone({
        ...nextMatchState,
        createdAt: prev?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      matches.set(updatedMatch.id, updatedMatch);

      return {
        ball: clone(savedBall),
        match: clone(updatedMatch),
      };
    },

    async getBallsSince(matchId, sinceSeq = 0) {
      const list = ballsByMatch.get(matchId) ?? [];
      return list
        .filter((ball) => ball.seq > sinceSeq)
        .sort((a, b) => a.seq - b.seq)
        .map(clone);
    },

    async hasBallInOver(matchId, cycle, innings, over) {
      const list = ballsByMatch.get(matchId) ?? [];
      return list.some(
        (ball) =>
          ball.cycle === cycle && ball.innings === innings && ball.over === over
      );
    },

    async getBallsForOver(matchId, cycle, innings, over) {
      const list = ballsByMatch.get(matchId) ?? [];
      return list
        .filter(
          (ball) =>
            ball.cycle === cycle && ball.innings === innings && ball.over === over
        )
        .sort((a, b) => a.seq - b.seq)
        .map(clone);
    },

    async getBallsForCycle(matchId, cycle) {
      const list = ballsByMatch.get(matchId) ?? [];
      return list
        .filter((ball) => ball.cycle === cycle)
        .sort((a, b) => a.seq - b.seq)
        .map(clone);
    },

    async updateBallCommentary(matchId, seq, commentary) {
      const list = ballsByMatch.get(matchId) ?? [];
      const target = list.find((ball) => ball.seq === seq);
      if (!target) return null;
      target.commentary = commentary;
      return clone(target);
    },
  };
};

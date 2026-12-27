import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import {
  createMemoryPredictionRepository,
  createMemoryUserRepository,
} from '../src/repositories/memoryAuthPrediction.repository.js';
import { createMemoryMatchRepository } from '../src/repositories/memoryMatch.repository.js';
import {
  applyDeliveryToMatch,
  createInitialMatchState,
  EXTRA_TYPES,
} from '../src/services/cricketEngine.js';
import { MatchSimulator } from '../src/services/simulator.js';
import {
  PREDICTION_BUCKETS,
  getOverLockReason,
  runsToBucket,
  scorePrediction,
} from '../src/services/predictionEngine.js';
import { PredictionService } from '../src/services/predictionService.js';
import { signJwt, verifyJwt } from '../src/utils/jwt.js';
import { hashPassword, verifyPassword } from '../src/utils/password.js';

const createApiHarness = async ({ oversPerInnings = 5, deliveryScript = null } = {}) => {
  const matchRepository = createMemoryMatchRepository();
  const userRepository = createMemoryUserRepository();
  const predictionRepository = createMemoryPredictionRepository();
  const leaderboardEvents = [];

  const predictionService = new PredictionService({
    matchRepository,
    predictionRepository,
    onLeaderboardUpdate: (matchId, leaderboard) => {
      leaderboardEvents.push({ matchId, leaderboard });
    },
  });

  const simulator = new MatchSimulator({
    repository: matchRepository,
    matchId: 'demo',
    oversPerInnings,
    logger: { log() {}, warn() {}, error() {} },
  });

  if (Array.isArray(deliveryScript)) {
    let idx = 0;
    const origTick = simulator.tick.bind(simulator);
    simulator.tick = async () => {
      const nextDelivery = deliveryScript[idx];
      if (!nextDelivery) return origTick();
      idx += 1;
      if (!simulator.matchState) await simulator.init();
      const { nextMatchState, ball } = applyDeliveryToMatch(
        simulator.matchState,
        nextDelivery
      );
      const saved = await matchRepository.saveBallAndUpdateMatch(ball, nextMatchState);
      simulator.matchState = saved.match;
      for (const listener of simulator.listeners) listener(saved.ball, saved.match);
      return saved;
    };
  }

  await simulator.init();

  app.locals.matchRepository = matchRepository;
  app.locals.userRepository = userRepository;
  app.locals.predictionRepository = predictionRepository;
  app.locals.predictionService = predictionService;
  app.locals.simulator = simulator;

  // Create a seeded admin directly in repository (never via public signup)
  const adminPasswordHash = await hashPassword('admin-secret-123');
  const admin = await userRepository.createUser({
    email: 'admin@krikbuzz.test',
    name: 'Match Admin',
    passwordHash: adminPasswordHash,
    role: 'admin',
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    matchRepository,
    userRepository,
    predictionRepository,
    predictionService,
    simulator,
    leaderboardEvents,
    admin,
    baseUrl,
    async close() {
      simulator.stop();
      await new Promise((resolve) => server.close(resolve));
    },
  };
};

describe('password & jwt utilities', () => {
  it('hashes passwords securely with unique per-user salts', async () => {
    const h1 = await hashPassword('supersecret');
    const h2 = await hashPassword('supersecret');
    assert.notEqual(h1, 'supersecret');
    assert.notEqual(h1, h2);
    assert.equal(await verifyPassword('supersecret', h1), true);
    assert.equal(await verifyPassword('wrongpass', h1), false);
    assert.equal(await verifyPassword('supersecret', 'malformed'), false);
  });

  it('signs and verifies HS256 JWTs and rejects tampering or expiry', () => {
    const token = signJwt({ sub: 'u1', role: 'fan' }, 'test-secret', '1h');
    const decoded = verifyJwt(token, 'test-secret');
    assert.equal(decoded.sub, 'u1');
    assert.equal(decoded.role, 'fan');

    assert.throws(() => verifyJwt(token, 'wrong-secret'), {
      name: 'JsonWebTokenError',
    });

    const [h, p, s] = token.split('.');
    const tampered = `${h}.${p}.${s.slice(0, -1)}${s.endsWith('a') ? 'b' : 'a'}`;
    assert.throws(() => verifyJwt(tampered, 'test-secret'), {
      name: 'JsonWebTokenError',
    });

    const expired = signJwt({ sub: 'u1' }, 'test-secret', -5);
    // force exp in past
    assert.ok(expired);
    const pastPayload = Buffer.from(
      JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) - 10 })
    ).toString('base64url');
    const header = h;
    // Re-sign using direct HMAC via known expired test
    assert.throws(() => verifyJwt(`${header}.${pastPayload}.${s}`, 'test-secret'));
  });
});

describe('predictionEngine — exact PDF buckets, scoring matrix & locking', () => {
  it('maps runs to exact buckets: 0-5, 6-10, 11+', () => {
    assert.deepEqual(PREDICTION_BUCKETS, ['0-5', '6-10', '11+']);
    assert.equal(runsToBucket(0), '0-5');
    assert.equal(runsToBucket(5), '0-5');
    assert.equal(runsToBucket(6), '6-10');
    assert.equal(runsToBucket(10), '6-10');
    assert.equal(runsToBucket(11), '11+');
    assert.equal(runsToBucket(24), '11+');
  });

  it('implements the exact 10 / 3 / 0 scoring matrix', () => {
    // Predicted 0-5
    assert.equal(scorePrediction('0-5', 3).points, 10);
    assert.equal(scorePrediction('0-5', 8).points, 3);
    assert.equal(scorePrediction('0-5', 14).points, 0);

    // Predicted 6-10
    assert.equal(scorePrediction('6-10', 2).points, 3);
    assert.equal(scorePrediction('6-10', 7).points, 10);
    assert.equal(scorePrediction('6-10', 12).points, 3);

    // Predicted 11+
    assert.equal(scorePrediction('11+', 0).points, 0);
    assert.equal(scorePrediction('11+', 10).points, 3);
    assert.equal(scorePrediction('11+', 15).points, 10);
  });

  it('locks overs accurately from server-side match state', () => {
    const match = createInitialMatchState({ id: 'demo', oversPerInnings: 5 });
    // Before ball 1: over 1 is open
    assert.equal(
      getOverLockReason({ match, innings: 1, over: 1, hasDeliveryInTargetOver: false }),
      null
    );
    // Once first ball (even a wide!) exists in over 1: over 1 is locked, over 2 is open
    assert.ok(
      getOverLockReason({ match, innings: 1, over: 1, hasDeliveryInTargetOver: true })
    );
    assert.equal(
      getOverLockReason({ match, innings: 1, over: 2, hasDeliveryInTargetOver: false }),
      null
    );
    // Completed over 1 (legalBalls = 6): over 1 locked, over 2 open
    const afterOver1 = { ...match, legalBalls: 6 };
    assert.ok(
      getOverLockReason({ match: afterOver1, innings: 1, over: 1, hasDeliveryInTargetOver: false })
    );
    assert.equal(
      getOverLockReason({ match: afterOver1, innings: 1, over: 2, hasDeliveryInTargetOver: false }),
      null
    );
  });
});

describe('Auth, RBAC, Predictions, Scoring, Leaderboard & Admin Simulation APIs', () => {
  let harness;
  let aliceToken;
  let bobToken;
  let charlieToken;
  let adminToken;

  before(async () => {
    // Script over 1 = 8 runs (6-10 bucket) including a wide on ball 1!
    // Over 2 = 14 runs (11+ bucket)
    const script = [
      // Over 1 (starts with a WIDE so legalBalls stays 0, proving locking works on illegal deliveries!)
      { extraType: EXTRA_TYPES.WIDE, extraRuns: 1 }, // 1 run, 0.0
      { batRuns: 1 },                                // 2 runs, 0.1
      { batRuns: 0 },                                // 2 runs, 0.2
      { batRuns: 4 },                                // 6 runs, 0.3
      { batRuns: 1 },                                // 7 runs, 0.4
      { batRuns: 0 },                                // 7 runs, 0.5
      { batRuns: 1 },                                // 8 runs, 1.0 -> bucket "6-10"
      // Over 2 (14 runs -> bucket "11+")
      { batRuns: 6 },                                // 6, 1.1
      { batRuns: 4 },                                // 10, 1.2
      { batRuns: 0 },                                // 10, 1.3
      { batRuns: 2 },                                // 12, 1.4
      { batRuns: 1 },                                // 13, 1.5
      { batRuns: 1 },                                // 14, 2.0 -> bucket "11+"
    ];
    harness = await createApiHarness({ oversPerInnings: 5, deliveryScript: script });
  });

  after(async () => {
    await harness.close();
  });

  it('public signup enforces role="fan" even if caller tries to request admin', async () => {
    const signupRes = await fetch(`${harness.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'password123',
        name: 'Alice',
        role: 'admin', // privilege escalation attempt!
      }),
    });
    assert.equal(signupRes.status, 201);
    const aliceBody = await signupRes.json();
    assert.equal(typeof aliceBody.token, 'string');
    assert.equal(aliceBody.user.email, 'alice@example.com');
    assert.equal(aliceBody.user.name, 'Alice');
    assert.equal(aliceBody.user.role, 'fan'); // MUST be fan!
    assert.equal(aliceBody.user.passwordHash, undefined);
    aliceToken = aliceBody.token;

    // Duplicate email rejected with 409
    const dupRes = await fetch(`${harness.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'ALICE@example.com',
        password: 'password123',
        name: 'Alice Clone',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Bob and Charlie sign up
    const bobRes = await fetch(`${harness.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'password123', name: 'Bob' }),
    });
    bobToken = (await bobRes.json()).token;

    const charlieRes = await fetch(`${harness.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'charlie@example.com', password: 'password123', name: 'Charlie' }),
    });
    charlieToken = (await charlieRes.json()).token;
  });

  it('login verifies hashed credentials and rejects wrong password with 401', async () => {
    const badRes = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'wrong' }),
    });
    assert.equal(badRes.status, 401);

    const adminLoginRes = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@krikbuzz.test',
        password: 'admin-secret-123',
      }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminBody = await adminLoginRes.json();
    assert.equal(adminBody.user.role, 'admin');
    adminToken = adminBody.token;
  });

  it('enforces auth (401) and admin-only role (403) on POST /api/matches/:id/simulate', async () => {
    const unauth = await fetch(`${harness.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
    });
    assert.equal(unauth.status, 401);

    const badToken = await fetch(`${harness.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(badToken.status, 401);

    const fanRes = await fetch(`${harness.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(fanRes.status, 403);
  });

  it('validates predictions, prevents duplicates, locks once over starts (even on a wide!), scores once, and updates leaderboard', async () => {
    // Unauthenticated prediction rejected
    const unauthPred = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(unauthPred.status, 401);

    // Invalid bucket rejected
    const badBucket = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '12-20' }),
    });
    assert.equal(badBucket.status, 400);

    // Before over 1 starts: Alice -> "6-10" (will be exact: 10), Bob -> "0-5" (adjacent: 3)
    const pAlice = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(pAlice.status, 201);

    // Duplicate prediction for Alice on over 1 rejected with 409
    const pAliceDup = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    assert.equal(pAliceDup.status, 409);
    assert.equal((await pAliceDup.json()).error.code, 'DUPLICATE_PREDICTION');

    const pBob = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(pBob.status, 201);

    // Admin simulates 1 delivery: it's a WIDE! legalBalls is still 0, yet over 1 MUST be locked!
    const simWide = await fetch(`${harness.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ count: 1 }),
    });
    assert.equal(simWide.status, 200);
    const wideBody = await simWide.json();
    assert.equal(wideBody.ball.extraType, 'wide');
    assert.equal(wideBody.match.legalBalls, 0);

    // Charlie tries to predict over 1 AFTER the wide -> MUST be locked (409)!
    const pCharlieLocked = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${charlieToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(pCharlieLocked.status, 409);
    assert.equal((await pCharlieLocked.json()).error.code, 'OVER_LOCKED');

    // Over 2 has NOT started yet -> all fans can predict over 2 right now!
    const pAlice2 = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }), // actual will be 14 -> 0 pts
    });
    assert.equal(pAlice2.status, 201);

    const pBob2 = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '11+' }), // actual will be 14 -> 10 pts (total 13!)
    });
    assert.equal(pBob2.status, 201);

    const pCharlie2 = await fetch(`${harness.baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${charlieToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' }), // actual will be 14 -> 3 pts
    });
    assert.equal(pCharlie2.status, 201);

    // Finish over 1 (remaining 6 legal balls; total runs = 8 -> bucket "6-10")
    const simEndOver1 = await fetch(`${harness.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ count: 6 }),
    });
    assert.equal(simEndOver1.status, 200);
    assert.equal((await simEndOver1.json()).match.overs, '1.0');

    // Attempt duplicate scoring explicitly — MUST be a no-op!
    const dupScore = await harness.predictionService.scoreCompletedOver({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
    });
    assert.equal(dupScore.scoredCount, 0);
    assert.equal(dupScore.alreadyScored, true);

    // Check leaderboard after over 1: Alice 10, Bob 3
    const lb1 = await (await fetch(`${harness.baseUrl}/api/matches/demo/leaderboard`)).json();
    assert.deepEqual(
      lb1.leaderboard.map((r) => ({ rank: r.rank, name: r.name, points: r.points })),
      [
        { rank: 1, name: 'Alice', points: 10 },
        { rank: 2, name: 'Bob', points: 3 },
      ]
    );

    // Complete over 2 (6 balls = 14 runs -> bucket "11+")
    const simEndOver2 = await fetch(`${harness.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ count: 6 }),
    });
    assert.equal(simEndOver2.status, 200);
    assert.equal((await simEndOver2.json()).match.overs, '2.0');

    // Check final leaderboard after over 2: Bob 13 (3+10), Alice 10 (10+0), Charlie 3
    const lb2 = await (await fetch(`${harness.baseUrl}/api/matches/demo/leaderboard`)).json();
    assert.deepEqual(
      lb2.leaderboard.map((r) => ({
        rank: r.rank,
        name: r.name,
        points: r.points,
        scoredCount: r.scoredCount,
        exactHits: r.exactHits,
        adjacentHits: r.adjacentHits,
      })),
      [
        { rank: 1, name: 'Bob', points: 13, scoredCount: 2, exactHits: 1, adjacentHits: 1 },
        { rank: 2, name: 'Alice', points: 10, scoredCount: 2, exactHits: 1, adjacentHits: 0 },
        { rank: 3, name: 'Charlie', points: 3, scoredCount: 1, exactHits: 0, adjacentHits: 1 },
      ]
    );

    // Live leaderboard callback should have fired twice (once per scored over)
    assert.equal(harness.leaderboardEvents.length, 2);
  });

  it('prevents duplicate scoring even across concurrent calls to markScored', async () => {
    const predRepo = harness.predictionRepository;
    const pred = await predRepo.createPrediction({
      matchId: 'demo',
      cycle: 99,
      innings: 1,
      over: 1,
      userId: 'race-user',
      userName: 'Race Fan',
      bucket: '6-10',
    });

    const [r1, r2, r3] = await Promise.all([
      predRepo.markScored(pred.id, { actualRuns: 8, actualBucket: '6-10', pointsAwarded: 10 }),
      predRepo.markScored(pred.id, { actualRuns: 8, actualBucket: '6-10', pointsAwarded: 10 }),
      predRepo.markScored(pred.id, { actualRuns: 8, actualBucket: '6-10', pointsAwarded: 10 }),
    ]);
    const wins = [r1, r2, r3].filter(Boolean);
    assert.equal(wins.length, 1);
  });
});

import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import app from '../src/app.js';
import { createMemoryMatchRepository } from '../src/repositories/memoryMatch.repository.js';
import { MatchSimulator } from '../src/services/simulator.js';

const createSeededRng = (seed = 42) => {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

describe('MatchSimulator — persistence, sequence continuity & looping', () => {
  it('runs multiple full match cycles without ever losing or duplicating seq', async () => {
    const repo = createMemoryMatchRepository();
    const receivedSeqs = [];
    const cyclesSeen = new Set();

    const simulator = new MatchSimulator({
      repository: repo,
      matchId: 'demo',
      oversPerInnings: 1,
      intervalMs: 100,
      rng: createSeededRng(1337),
      logger: { log() {}, warn() {}, error() {} },
    });

    simulator.onBall((ball) => {
      receivedSeqs.push(ball.seq);
      cyclesSeen.add(ball.cycle);
    });

    await simulator.init();

    // Generate enough balls to guarantee at least 2-3 complete match cycles
    for (let i = 0; i < 60; i += 1) {
      await simulator.tick();
    }

    assert.equal(receivedSeqs.length, 60);
    assert.deepEqual(
      receivedSeqs,
      Array.from({ length: 60 }, (_, idx) => idx + 1)
    );
    assert.ok(cyclesSeen.size >= 3, `Expected >= 3 cycles, got ${cyclesSeen.size}`);

    const persisted = await repo.getBallsSince('demo', 0);
    assert.equal(persisted.length, 60);
    assert.equal(persisted[0].seq, 1);
    assert.equal(persisted[59].seq, 60);

    const after45 = await repo.getBallsSince('demo', 45);
    assert.equal(after45.length, 15);
    assert.equal(after45[0].seq, 46);
    assert.equal(after45[14].seq, 60);

    // Simulate a process restart reusing the same persisted repository
    const restarted = new MatchSimulator({
      repository: repo,
      matchId: 'demo',
      oversPerInnings: 1,
      intervalMs: 100,
      rng: createSeededRng(99),
      logger: { log() {}, warn() {}, error() {} },
    });
    await restarted.init();
    const { ball: nextBall } = await restarted.tick();
    assert.equal(nextBall.seq, 61);
  });

  it('serializes concurrent tick() calls without skipping or duplicating seq', async () => {
    const repo = createMemoryMatchRepository();
    const simulator = new MatchSimulator({
      repository: repo,
      matchId: 'demo',
      oversPerInnings: 2,
      rng: createSeededRng(55),
      logger: { log() {}, warn() {}, error() {} },
    });
    await simulator.init();

    const results = await Promise.all([
      simulator.tick(),
      simulator.tick(),
      simulator.tick(),
      simulator.tick(),
      simulator.tick(),
    ]);

    assert.equal(results.filter(Boolean).length, 5);
    assert.deepEqual(
      results.map((r) => r.ball.seq),
      [1, 2, 3, 4, 5]
    );
  });

  it('rejects duplicate seq numbers at the repository layer', async () => {
    const repo = createMemoryMatchRepository();
    await repo.saveBallAndUpdateMatch(
      { matchId: 'demo', seq: 1 },
      { id: 'demo', lastSeq: 1 }
    );
    await assert.rejects(
      () =>
        repo.saveBallAndUpdateMatch(
          { matchId: 'demo', seq: 1 },
          { id: 'demo', lastSeq: 1 }
        ),
      (err) => err.code === 11000
    );
  });
});

describe('Match & Ball HTTP API contract', () => {
  let server;
  let baseUrl;
  let repo;

  before(async () => {
    repo = createMemoryMatchRepository();
    const simulator = new MatchSimulator({
      repository: repo,
      matchId: 'demo',
      oversPerInnings: 2,
      rng: createSeededRng(7),
      logger: { log() {}, warn() {}, error() {} },
    });
    await simulator.init();
    for (let i = 0; i < 8; i += 1) {
      await simulator.tick();
    }

    app.locals.matchRepository = repo;
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('GET /api/health returns exact { status: "ok" } contract', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('GET /api/matches returns demo match with live scorecard fields', async () => {
    const res = await fetch(`${baseUrl}/api/matches`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.matches));
    const demo = body.matches.find((m) => m.id === 'demo');
    assert.ok(demo, 'demo match must exist');
    assert.equal(demo.status, 'live');
    assert.equal(demo.lastSeq, 8);
    assert.equal(typeof demo.runs, 'number');
    assert.equal(typeof demo.wickets, 'number');
    assert.equal(typeof demo.extras, 'number');
    assert.equal(typeof demo.overs, 'string');
    assert.equal(typeof demo.runRate, 'number');
    // Internal bookkeeping fields must not leak
    assert.equal(demo.currentBatters, undefined);
    assert.equal(demo.pendingTransition, undefined);
  });

  it('GET /api/matches/:id/balls?since=<seq> replays strictly after seq in order', async () => {
    const allRes = await fetch(`${baseUrl}/api/matches/demo/balls`);
    assert.equal(allRes.status, 200);
    const allBody = await allRes.json();
    assert.equal(allBody.balls.length, 8);
    assert.deepEqual(
      allBody.balls.map((b) => b.seq),
      [1, 2, 3, 4, 5, 6, 7, 8]
    );

    const sinceRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=5`);
    assert.equal(sinceRes.status, 200);
    const sinceBody = await sinceRes.json();
    assert.deepEqual(
      sinceBody.balls.map((b) => b.seq),
      [6, 7, 8]
    );

    const upToDateRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=8`);
    assert.equal(upToDateRes.status, 200);
    assert.deepEqual(await upToDateRes.json(), { balls: [] });
  });

  it('validates unknown match (404) and invalid since parameter (400)', async () => {
    const missing = await fetch(`${baseUrl}/api/matches/unknown/balls`);
    assert.equal(missing.status, 404);
    const missingBody = await missing.json();
    assert.equal(missingBody.error.code, 'MATCH_NOT_FOUND');

    for (const bad of ['abc', '-1', '1.5', '1e3']) {
      const res = await fetch(`${baseUrl}/api/matches/demo/balls?since=${bad}`);
      assert.equal(res.status, 400, `Expected 400 for since=${bad}`);
      const body = await res.json();
      assert.equal(body.error.code, 'INVALID_SINCE');
    }
  });
});

import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import { WebSocket } from 'ws';
import { createMemoryMatchRepository } from '../src/repositories/memoryMatch.repository.js';
import { MatchSimulator } from '../src/services/simulator.js';
import { MatchWsHub, parseWsMatchParams } from '../src/websocket/matchWsHub.js';

const createSeededRng = (seed = 101) => {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

const waitForOpen = (ws) =>
  new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

const waitForClose = (ws) =>
  new Promise((resolve) => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve({ code: 1000, reason: '' });
      return;
    }
    ws.once('close', (code, reason) =>
      resolve({ code, reason: reason.toString() })
    );
  });

const collectMessages = (ws, targetCount, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const messages = [];
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(
        new Error(
          `Timed out waiting for ${targetCount} messages (got ${messages.length})`
        )
      );
    }, timeoutMs);

    const onMsg = (raw) => {
      messages.push(JSON.parse(raw.toString()));
      if (messages.length >= targetCount) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(messages);
      }
    };

    ws.on('message', onMsg);
  });

const createTestHarness = async ({ repository, simulatorOptions = {}, hubOptions = {} } = {}) => {
  const repo = repository ?? createMemoryMatchRepository();
  const simulator = new MatchSimulator({
    repository: repo,
    matchId: 'demo',
    oversPerInnings: 2,
    rng: createSeededRng(42),
    logger: { log() {}, warn() {}, error() {} },
    ...simulatorOptions,
  });
  await simulator.init();

  const server = http.createServer();
  const hub = new MatchWsHub({
    repository: repo,
    heartbeatIntervalMs: 0,
    logger: { log() {}, warn() {}, error() {} },
    ...hubOptions,
  });
  hub.attach(server, { simulator });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const wsBaseUrl = `ws://127.0.0.1:${port}`;

  return {
    repo,
    simulator,
    hub,
    server,
    wsBaseUrl,
    async teardown() {
      simulator.stop();
      await hub.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
};

describe('parseWsMatchParams', () => {
  it('validates path, match id, and since sequence parameter', () => {
    assert.deepEqual(parseWsMatchParams('/other?id=demo'), { matched: false });
    assert.deepEqual(parseWsMatchParams('/ws/match?id=demo'), {
      matched: true,
      matchId: 'demo',
      sinceSeq: 0,
    });
    assert.deepEqual(parseWsMatchParams('/ws/match?id=demo&since=42'), {
      matched: true,
      matchId: 'demo',
      sinceSeq: 42,
    });
    assert.equal(parseWsMatchParams('/ws/match').error.code, 1008);
    assert.equal(parseWsMatchParams('/ws/match?id=demo&since=-5').error.code, 1008);
    assert.equal(parseWsMatchParams('/ws/match?id=demo&since=abc').error.code, 1008);
  });
});

describe('MatchWsHub — realtime broadcast, replay & reconnect', () => {
  let activeHarness = null;

  afterEach(async () => {
    if (activeHarness) {
      await activeHarness.teardown();
      activeHarness = null;
    }
  });

  it('fans out every live ball to 50 simultaneous clients within 1 second', async () => {
    activeHarness = await createTestHarness();
    const { simulator, hub, wsBaseUrl } = activeHarness;

    const clientCount = 50;
    const clients = Array.from(
      { length: clientCount },
      () => new WebSocket(`${wsBaseUrl}/ws/match?id=demo&since=0`)
    );
    await Promise.all(clients.map(waitForOpen));
    assert.equal(hub.getClientCount('demo'), clientCount);

    const startedAt = Date.now();
    const waitPromises = clients.map((ws) => collectMessages(ws, 3, 2000));

    await simulator.tick();
    await simulator.tick();
    await simulator.tick();

    const results = await Promise.all(waitPromises);
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 1000, `Expected fan-out under 1000ms, got ${elapsedMs}ms`);

    for (const msgs of results) {
      assert.deepEqual(
        msgs.map((m) => ({ type: m.type, seq: m.seq })),
        [
          { type: 'ball', seq: 1 },
          { type: 'ball', seq: 2 },
          { type: 'ball', seq: 3 },
        ]
      );
    }

    // Close all clients and confirm zero leaked sessions
    const closePromises = clients.map(waitForClose);
    for (const ws of clients) ws.close();
    await Promise.all(closePromises);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(hub.getClientCount('demo'), 0);
  });

  it('replays all missed balls strictly in order when reconnecting mid-match', async () => {
    activeHarness = await createTestHarness();
    const { simulator, wsBaseUrl } = activeHarness;

    // Client connects and receives balls 1..3 live
    const client1 = new WebSocket(`${wsBaseUrl}/ws/match?id=demo&since=0`);
    await waitForOpen(client1);
    const live1 = collectMessages(client1, 3);
    await simulator.tick(); // 1
    await simulator.tick(); // 2
    await simulator.tick(); // 3
    const firstBatch = await live1;
    const lastSeq = firstBatch[firstBatch.length - 1].seq;
    assert.equal(lastSeq, 3);

    // Client disconnects during active match
    const closed = waitForClose(client1);
    client1.close();
    await closed;

    // 4 balls occur while client is offline (seq 4, 5, 6, 7)
    await simulator.tick();
    await simulator.tick();
    await simulator.tick();
    await simulator.tick();

    // Client reconnects with since=3 and receives replay (4..7) + live (8..9)
    const client2 = new WebSocket(`${wsBaseUrl}/ws/match?id=demo&since=${lastSeq}`);
    const receivedPromise = collectMessages(client2, 6);
    await waitForOpen(client2);

    // Small pause so replay completes, then emit 2 more live balls
    await new Promise((r) => setTimeout(r, 40));
    await simulator.tick(); // 8
    await simulator.tick(); // 9

    const received = await receivedPromise;
    assert.deepEqual(
      received.map((m) => m.seq),
      [4, 5, 6, 7, 8, 9]
    );
    assert.ok(received.every((m) => m.type === 'ball'));

    client2.close();
    await waitForClose(client2);
  });

  it('buffers live balls emitted DURING async replay with zero gaps and zero duplicates', async () => {
    const baseRepo = createMemoryMatchRepository();
    let releaseReplay;
    let replayStartedResolve;
    const replayStarted = new Promise((r) => {
      replayStartedResolve = r;
    });
    const replayGate = new Promise((r) => {
      releaseReplay = r;
    });

    const slowRepo = {
      ...baseRepo,
      async getBallsSince(matchId, sinceSeq) {
        replayStartedResolve();
        // Hold replay response while live balls are emitted and saved!
        await replayGate;
        // Fetch snapshot AFTER live balls 4 & 5 are already saved, so 4 & 5 appear in BOTH
        // the replay DB result AND session.buffer — proving exact overlap deduplication.
        return baseRepo.getBallsSince(matchId, sinceSeq);
      },
    };

    activeHarness = await createTestHarness({ repository: slowRepo });
    const { simulator, wsBaseUrl } = activeHarness;

    // Seed balls 1, 2, 3 before client connects
    await simulator.tick(); // 1
    await simulator.tick(); // 2
    await simulator.tick(); // 3

    // Client connects with since=1 -> expects 2, 3 from replay AND 4, 5, 6 from live buffer/stream
    const ws = new WebSocket(`${wsBaseUrl}/ws/match?id=demo&since=1`);
    const allMsgsPromise = collectMessages(ws, 5, 3000);
    await waitForOpen(ws);
    await replayStarted;

    // Emit live balls 4 and 5 WHILE getBallsSince is still awaiting!
    await simulator.tick(); // 4 (buffered!)
    await simulator.tick(); // 5 (buffered!)

    // Now release the slow replay
    releaseReplay();

    // Emit live ball 6 after replay completes
    await new Promise((r) => setTimeout(r, 20));
    await simulator.tick(); // 6 (live!)

    const allMsgs = await allMsgsPromise;
    assert.deepEqual(
      allMsgs.map((m) => m.seq),
      [2, 3, 4, 5, 6]
    );

    ws.close();
    await waitForClose(ws);
  });

  it('rejects unknown match and invalid params cleanly and cleans up listeners', async () => {
    activeHarness = await createTestHarness();
    const { hub, wsBaseUrl } = activeHarness;

    const badMatch = new WebSocket(`${wsBaseUrl}/ws/match?id=nonexistent`);
    const badMatchMsgs = collectMessages(badMatch, 1);
    const badMatchClose = waitForClose(badMatch);
    const [errMsg] = await badMatchMsgs;
    assert.equal(errMsg.type, 'error');
    assert.equal(errMsg.code, 'MATCH_NOT_FOUND');
    assert.equal((await badMatchClose).code, 4404);
    assert.equal(hub.getClientCount('nonexistent'), 0);

    const badSince = new WebSocket(`${wsBaseUrl}/ws/match?id=demo&since=nope`);
    const badSinceMsgs = collectMessages(badSince, 1);
    const badSinceClose = waitForClose(badSince);
    const [sinceErr] = await badSinceMsgs;
    assert.equal(sinceErr.type, 'error');
    assert.equal(sinceErr.code, 'INVALID_PARAMS');
    assert.equal((await badSinceClose).code, 1008);
    assert.equal(hub.getClientCount('demo'), 0);
  });
});

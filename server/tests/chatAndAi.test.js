import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { WebSocket } from 'ws';
import app from '../src/app.js';
import { createMemoryChatRepository } from '../src/repositories/chat.repository.js';
import { createMemoryUserRepository } from '../src/repositories/memoryAuthPrediction.repository.js';
import { createMemoryMatchRepository } from '../src/repositories/memoryMatch.repository.js';
import { AiProviderError } from '../src/services/aiProvider.js';
import { AiService } from '../src/services/aiService.js';
import { applyDeliveryToMatch, EXTRA_TYPES } from '../src/services/cricketEngine.js';
import {
  REFUSAL_MESSAGE,
  areNumbersGrounded,
  buildGroundedMatchFacts,
} from '../src/services/matchStats.js';
import { MatchSimulator } from '../src/services/simulator.js';
import { SlidingWindowRateLimiter } from '../src/services/rateLimiter.js';
import { MatchWsHub } from '../src/websocket/matchWsHub.js';

const waitForOpen = (ws) =>
  new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

const collectEventType = (ws, targetType, timeoutMs = 3000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error(`Timed out waiting for WS event "${targetType}"`));
    }, timeoutMs);

    const onMsg = (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === targetType) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    };

    ws.on('message', onMsg);
  });

describe('SlidingWindowRateLimiter', () => {
  it('allows exactly 5 requests per 10 seconds per user and resets after window', () => {
    let now = 1_000;
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 5,
      windowMs: 10_000,
      nowFn: () => now,
    });

    for (let i = 0; i < 5; i += 1) {
      assert.equal(limiter.consume('user-a').allowed, true);
    }

    const blocked = limiter.consume('user-a');
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);

    // Different user has independent quota
    assert.equal(limiter.consume('user-b').allowed, true);

    // Advance past 10s window -> allowed again
    now += 10_001;
    assert.equal(limiter.consume('user-a').allowed, true);
  });
});

describe('Fan Chat, Rate Limit, Moderation, Non-Blocking Commentary & Ask the Match', () => {
  let server;
  let baseUrl;
  let wsBaseUrl;
  let matchRepo;
  let chatRepo;
  let wsHub;
  let simulator;
  let fan1Token;
  let fan2Token;
  let providerMode = 'normal'; // 'normal' | 'down' | 'slow-commentary' | 'hallucinate'

  const fakeAiProvider = {
    name: 'mock-ai',
    isConfigured: true,
    async generateText({ systemPrompt, userPrompt }) {
      if (providerMode === 'down') {
        throw new AiProviderError('Provider unreachable', { code: 'AI_TIMEOUT' });
      }
      if (systemPrompt.includes('chat moderator')) {
        // Simulate LLM catching subtle harassment that simple word lists miss
        if (/you are worthless trash/i.test(userPrompt)) {
          return JSON.stringify({ allowed: false, reason: 'Harassment detected by AI' });
        }
        return JSON.stringify({ allowed: true });
      }
      if (systemPrompt.includes('cricket commentary')) {
        if (providerMode === 'slow-commentary') {
          await new Promise((r) => setTimeout(r, 350));
        }
        const facts = JSON.parse(userPrompt);
        return `Ball ${facts.overs}: ${facts.batter} faces ${facts.bowler} for ${facts.event} (${facts.score}).`;
      }
      if (systemPrompt.includes('Ask the Match')) {
        if (providerMode === 'hallucinate') {
          // Deliberately invent an impossible number (999) not in the DB facts!
          return 'R. Sharma is the top scorer with 999 runs and 77 sixes!';
        }
        return 'R. Sharma is the top scorer with 10 runs off 2 balls.';
      }
      return '';
    },
  };

  before(async () => {
    matchRepo = createMemoryMatchRepository();
    chatRepo = createMemoryChatRepository();
    const userRepo = createMemoryUserRepository();
    const rateLimiter = new SlidingWindowRateLimiter({
      maxRequests: 5,
      windowMs: 10_000,
    });

    simulator = new MatchSimulator({
      repository: matchRepo,
      matchId: 'demo',
      oversPerInnings: 5,
      logger: { log() {}, warn() {}, error() {} },
    });
    await simulator.init();

    // Seed 3 deterministic deliveries in over 1:
    // 1. R. Sharma hits 6 off M. Starc (6/0, 0.1)
    // 2. Wide by M. Starc (7/0, 0.1, extras 1)
    // 3. R. Sharma hits 4 off M. Starc (11/0, 0.2)
    // 4. R. Sharma caught by wicket off M. Starc (11/1, 0.3)
    const seededDeliveries = [
      { batter: 'R. Sharma', bowler: 'M. Starc', batRuns: 6 },
      { batter: 'R. Sharma', bowler: 'M. Starc', extraType: EXTRA_TYPES.WIDE, extraRuns: 1 },
      { batter: 'R. Sharma', bowler: 'M. Starc', batRuns: 4 },
      { batter: 'R. Sharma', bowler: 'M. Starc', batRuns: 0, isWicket: true, wicketType: 'caught' },
    ];
    for (const d of seededDeliveries) {
      const { nextMatchState, ball } = applyDeliveryToMatch(simulator.matchState, d);
      const saved = await matchRepo.saveBallAndUpdateMatch(ball, nextMatchState);
      simulator.matchState = saved.match;
    }

    server = http.createServer(app);
    wsHub = new MatchWsHub({
      repository: matchRepo,
      heartbeatIntervalMs: 0,
      logger: { log() {}, warn() {}, error() {} },
    });

    const aiService = new AiService({
      provider: fakeAiProvider,
      matchRepository: matchRepo,
      onCommentary: ({ matchId, seq, commentary }) => {
        wsHub.broadcastEvent(matchId, {
          type: 'commentary',
          matchId,
          seq,
          commentary,
        });
      },
      logger: { log() {}, warn() {}, error() {} },
    });

    wsHub.attach(server, { simulator });
    simulator.onBall((ball) => {
      void aiService.generateAndBroadcastCommentary(ball);
    });

    app.locals.matchRepository = matchRepo;
    app.locals.userRepository = userRepo;
    app.locals.chatRepository = chatRepo;
    app.locals.chatRateLimiter = rateLimiter;
    app.locals.aiService = aiService;
    app.locals.wsHub = wsHub;
    app.locals.simulator = simulator;

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}`;

    const s1 = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'fan1@test.com', password: 'password123', name: 'Fan One' }),
    });
    fan1Token = (await s1.json()).token;

    const s2 = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'fan2@test.com', password: 'password123', name: 'Fan Two' }),
    });
    fan2Token = (await s2.json()).token;
  });

  after(async () => {
    simulator.stop();
    await wsHub.close();
    await new Promise((resolve) => server.close(resolve));
  });

  it('persists valid chat, broadcasts over WS, blocks abuse (422), and enforces rate limit (429)', async () => {
    providerMode = 'normal';

    const ws = new WebSocket(`${wsBaseUrl}/ws/match?id=demo&since=4`);
    await waitForOpen(ws);
    const chatEventPromise = collectEventType(ws, 'chat');

    // Message 1: clean cricket banter -> 201 + WS broadcast
    const okRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${fan1Token}`,
      },
      body: JSON.stringify({ text: 'What a massive six by Rohit!' }),
    });
    assert.equal(okRes.status, 201);
    const okBody = await okRes.json();
    assert.equal(okBody.message.userName, 'Fan One');
    const wsChat = await chatEventPromise;
    assert.equal(wsChat.message.text, 'What a massive six by Rohit!');

    // Message 2: subtle abuse caught by AI moderation -> 422
    const abuseRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${fan1Token}`,
      },
      body: JSON.stringify({ text: 'you are worthless trash' }),
    });
    assert.equal(abuseRes.status, 422);
    assert.equal((await abuseRes.json()).error.code, 'CONTENT_MODERATED');

    // Message 3: blatant profanity caught even when AI provider is DOWN -> 422
    providerMode = 'down';
    const offlineAbuseRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${fan1Token}`,
      },
      body: JSON.stringify({ text: 'what a fucking idiot' }),
    });
    assert.equal(offlineAbuseRes.status, 422);

    // Messages 4 & 5: fill fan1's 5-per-10s bucket
    for (let i = 0; i < 2; i += 1) {
      const res = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${fan1Token}`,
        },
        body: JSON.stringify({ text: `Go team ${i}!` }),
      });
      assert.equal(res.status, 201);
    }

    // Message 6 for fan1 within 10s -> MUST be 429 with Retry-After!
    const rateLimited = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${fan1Token}`,
      },
      body: JSON.stringify({ text: 'One too many!' }),
    });
    assert.equal(rateLimited.status, 429);
    assert.ok(rateLimited.headers.get('retry-after'));
    assert.equal((await rateLimited.json()).error.code, 'RATE_LIMITED');

    // fan2 is NOT rate limited by fan1's usage
    const fan2Res = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${fan2Token}`,
      },
      body: JSON.stringify({ text: 'Nice bowling Starc!' }),
    });
    assert.equal(fan2Res.status, 201);

    // Persisted history contains ONLY accepted messages (never blocked abusive ones)
    const history = await (await fetch(`${baseUrl}/api/matches/demo/chat`)).json();
    assert.equal(history.messages.length, 4);
    assert.ok(
      history.messages.every((m) => !/worthless|fucking/.test(m.text))
    );

    ws.close();
  });

  it('keeps ball persistence and WS broadcast non-blocking even when AI commentary is slow or down', async () => {
    providerMode = 'slow-commentary';

    const ws = new WebSocket(`${wsBaseUrl}/ws/match?id=demo&since=4`);
    await waitForOpen(ws);

    const ballPromise = collectEventType(ws, 'ball', 1000);
    const commentaryPromise = collectEventType(ws, 'commentary', 2000);

    const tickStart = Date.now();
    const { ball } = await simulator.tick();
    const tickElapsed = Date.now() - tickStart;
    const wsBall = await ballPromise;
    const ballElapsed = Date.now() - tickStart;

    // Ball MUST persist & broadcast far faster than the 350ms slow AI call!
    assert.ok(tickElapsed < 150, `tick was blocked by AI (${tickElapsed}ms)`);
    assert.ok(ballElapsed < 200, `WS ball was blocked by AI (${ballElapsed}ms)`);
    assert.equal(wsBall.seq, ball.seq);

    // Async commentary arrives afterwards and is persisted onto the ball
    const wsCommentary = await commentaryPromise;
    assert.equal(wsCommentary.seq, ball.seq);
    assert.ok(wsCommentary.commentary.includes(ball.batter));
    assert.ok(!wsCommentary.commentary.includes('\n'));

    const persisted = await matchRepo.getBallsSince('demo', ball.seq - 1);
    assert.equal(persisted[0].commentary, wsCommentary.commentary);

    // Now simulate provider outage -> fallback 1-line commentary still works cleanly
    providerMode = 'down';
    const fallbackCommentaryPromise = collectEventType(ws, 'commentary', 1500);
    const { ball: ball2 } = await simulator.tick();
    const fallbackMsg = await fallbackCommentaryPromise;
    assert.equal(fallbackMsg.seq, ball2.seq);
    assert.ok(fallbackMsg.commentary.length > 10);
    assert.ok(!fallbackMsg.commentary.includes('\n'));

    ws.close();
  });

  it('grounds Ask the Match answers, refuses unavailable data, rejects hallucinated numbers, and handles AI outages', async () => {
    // 1. Provider down -> deterministic grounded answers work accurately
    providerMode = 'down';
    const topScorerRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'who is the top scorer?' }),
    });
    assert.equal(topScorerRes.status, 200);
    const topScorerBody = await topScorerRes.json();
    assert.ok(topScorerBody.answer.includes('R. Sharma'));
    assert.ok(topScorerBody.answer.includes('10'));

    const wicketsRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'who took the most wickets?' }),
    });
    assert.equal(wicketsRes.status, 200);
    const wicketsBody = await wicketsRes.json();
    assert.ok(wicketsBody.answer.includes('M. Starc'));

    const extrasRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'how many extras so far?' }),
    });
    assert.equal(extrasRes.status, 200);
    assert.ok((await extrasRes.json()).answer.includes('wides'));

    // 2. Questions requiring unavailable data MUST be refused without inventing numbers
    const unavailableQuestions = [
      'What is the weather and temperature at the stadium?',
      'What was the ball speed in kmph on the last delivery?',
      'How large is the crowd attendance today?',
      'Who will win this match?',
      'What is the umpire name?',
      'What is R. Sharma career average in ODIs?',
    ];

    providerMode = 'normal';
    for (const question of unavailableQuestions) {
      const res = await fetch(`${baseUrl}/api/matches/demo/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.answer, REFUSAL_MESSAGE, `Should refuse: "${question}"`);
    }

    // 3. LLM hallucinating an ungrounded number (999) MUST be caught and replaced!
    providerMode = 'hallucinate';
    const hallucinationRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'who is the top scorer?' }),
    });
    assert.equal(hallucinationRes.status, 200);
    const hallucinationBody = await hallucinationRes.json();
    assert.ok(!hallucinationBody.answer.includes('999'));
    assert.ok(!hallucinationBody.answer.includes('77'));
    assert.ok(hallucinationBody.answer.includes('R. Sharma'));
    assert.ok(hallucinationBody.answer.includes('10'));

    // Unit-check numeric grounding helper directly
    const match = await matchRepo.getMatch('demo');
    const balls = await matchRepo.getBallsSince('demo', 0);
    const facts = buildGroundedMatchFacts(match, balls);
    assert.equal(areNumbersGrounded('R. Sharma has 10 runs.', facts), true);
    assert.equal(areNumbersGrounded('R. Sharma hit a 148 kmph ball for 999 runs.', facts), false);
  });
});

import http from 'node:http';
import app from './app.js';
import { connectDB, disconnectDB, getDBStatus } from './config/db.js';
import { env } from './config/env.js';
import { seedAdminIfConfigured } from './controllers/auth.controller.js';
import { initRepositories } from './repositories/index.js';
import { createAiProvider } from './services/aiProvider.js';
import { AiService } from './services/aiService.js';
import { DEMO_MATCH_ID, MatchSimulator } from './services/simulator.js';
import { PredictionService } from './services/predictionService.js';
import { SlidingWindowRateLimiter } from './services/rateLimiter.js';
import { MatchWsHub } from './websocket/matchWsHub.js';

const startServer = async () => {
  const mongoConnected = await connectDB();
  const {
    matchRepository,
    userRepository,
    predictionRepository,
    chatRepository,
  } = initRepositories({ mongoConnected });

  app.locals.matchRepository = matchRepository;
  app.locals.userRepository = userRepository;
  app.locals.predictionRepository = predictionRepository;
  app.locals.chatRepository = chatRepository;
  app.locals.chatRateLimiter = new SlidingWindowRateLimiter({
    maxRequests: 5,
    windowMs: 10_000,
  });

  await seedAdminIfConfigured(userRepository);

  const server = http.createServer(app);
  const wsHub = new MatchWsHub({ repository: matchRepository });

  const aiProvider = createAiProvider({
    provider: env.llmProvider,
    apiKey: env.llmApiKey,
    model: env.llmModel,
    baseUrl: env.llmBaseUrl,
    timeoutMs: env.llmTimeoutMs,
  });

  const aiService = new AiService({
    provider: aiProvider,
    matchRepository,
    onCommentary: ({ matchId, seq, commentary }) => {
      wsHub.broadcastEvent(matchId, {
        type: 'commentary',
        matchId,
        seq,
        commentary,
      });
    },
  });
  app.locals.aiService = aiService;

  const predictionService = new PredictionService({
    matchRepository,
    predictionRepository,
    onLeaderboardUpdate: (matchId, leaderboard) => {
      wsHub.broadcastEvent(matchId, {
        type: 'leaderboard',
        matchId,
        leaderboard,
      });
    },
  });
  app.locals.predictionService = predictionService;

  const simulator = new MatchSimulator({
    repository: matchRepository,
    matchId: DEMO_MATCH_ID,
    intervalMs: env.simulatorIntervalMs,
    oversPerInnings: env.demoOversPerInnings,
  });

  // Register WS hub FIRST so ball broadcast fires before any async background work
  app.locals.simulator = simulator;
  wsHub.attach(server, { simulator });
  app.locals.wsHub = wsHub;

  // Non-blocking background tasks on every ball: scoring + async AI commentary
  simulator.onBall((ball) => {
    predictionService.handleBall(ball).catch((err) => {
      console.error('[predictions] Failed to score completed over:', err.message);
    });
    // Fire-and-forget: never awaited, never delays ball persistence or WS fan-out
    void aiService.generateAndBroadcastCommentary(ball);
  });

  if (env.simulatorEnabled) {
    await simulator.start();
  }

  server.listen(env.port, () => {
    console.log(
      `[server] Krikbuzz Live API listening on http://localhost:${env.port} (${env.nodeEnv}, db: ${getDBStatus()}, repo: ${matchRepository.type}, ai: ${aiProvider.name}, ws: /ws/match)`
    );
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}. Shutting down gracefully...`);
    simulator.stop();
    await wsHub.close();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});

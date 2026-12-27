import { WebSocket, WebSocketServer } from 'ws';

export const WS_MATCH_PATH = '/ws/match';
const DEFAULT_HEARTBEAT_MS = 30_000;

export const parseWsMatchParams = (rawUrl = '') => {
  const parsed = new URL(rawUrl, 'http://localhost');
  if (parsed.pathname !== WS_MATCH_PATH) {
    return { matched: false };
  }

  const matchId = parsed.searchParams.get('id')?.trim() ?? '';
  if (!matchId) {
    return {
      matched: true,
      error: { code: 1008, reason: 'Missing required query parameter "id"' },
    };
  }

  const rawSince = parsed.searchParams.get('since');
  let sinceSeq = 0;
  if (rawSince !== null && rawSince !== '') {
    if (!/^\d+$/.test(rawSince)) {
      return {
        matched: true,
        error: {
          code: 1008,
          reason: 'Query parameter "since" must be a non-negative integer',
        },
      };
    }
    sinceSeq = Number.parseInt(rawSince, 10);
    if (!Number.isSafeInteger(sinceSeq)) {
      return {
        matched: true,
        error: {
          code: 1008,
          reason: 'Query parameter "since" is out of safe integer range',
        },
      };
    }
  }

  return { matched: true, matchId, sinceSeq };
};

export const toBallMessage = (ball) => ({
  ...ball,
  type: 'ball',
  seq: ball.seq,
});

export class MatchWsHub {
  constructor({
    repository,
    heartbeatIntervalMs = DEFAULT_HEARTBEAT_MS,
    logger = console,
  }) {
    this.repository = repository;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.logger = logger;

    this.wss = new WebSocketServer({ noServer: true });
    // Map<matchId, Set<session>>
    this.clientsByMatch = new Map();
    this.server = null;
    this.onUpgradeBound = null;
    this.heartbeatTimer = null;
    this.unsubscribeSimulator = null;
  }

  attach(httpServer, { simulator } = {}) {
    if (this.server) {
      throw new Error('MatchWsHub is already attached to a server');
    }
    this.server = httpServer;

    this.onUpgradeBound = (req, socket, head) => {
      const result = parseWsMatchParams(req.url);
      if (!result.matched) {
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.handleConnection(ws, result).catch((err) => {
          this.logger.error('[ws] Unhandled connection error:', err);
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(1011, 'Internal server error');
          }
        });
      });
    };

    httpServer.on('upgrade', this.onUpgradeBound);

    if (simulator && typeof simulator.onBall === 'function') {
      this.unsubscribeSimulator = simulator.onBall((ball) => {
        this.broadcastBall(ball);
      });
    }

    this.startHeartbeat();
    return this;
  }

  startHeartbeat() {
    if (this.heartbeatIntervalMs <= 0) return;

    this.heartbeatTimer = setInterval(() => {
      for (const sessions of this.clientsByMatch.values()) {
        for (const session of sessions) {
          if (!session.ws.isAlive) {
            this.cleanupSession(session);
            session.ws.terminate();
            continue;
          }
          session.ws.isAlive = false;
          if (session.ws.readyState === WebSocket.OPEN) {
            session.ws.ping();
          }
        }
      }
    }, this.heartbeatIntervalMs);

    if (typeof this.heartbeatTimer.unref === 'function') {
      this.heartbeatTimer.unref();
    }
  }

  registerSession(session) {
    let sessions = this.clientsByMatch.get(session.matchId);
    if (!sessions) {
      sessions = new Set();
      this.clientsByMatch.set(session.matchId, sessions);
    }
    sessions.add(session);
  }

  cleanupSession(session) {
    if (session.closed) return;
    session.closed = true;
    session.isReplaying = false;
    session.buffer.length = 0;

    const sessions = this.clientsByMatch.get(session.matchId);
    if (sessions) {
      sessions.delete(session);
      if (sessions.size === 0) {
        this.clientsByMatch.delete(session.matchId);
      }
    }

    if (session.listeners) {
      session.ws.off('pong', session.listeners.onPong);
      session.ws.off('close', session.listeners.onClose);
      session.ws.off('error', session.listeners.onError);
      session.listeners = null;
    }
  }

  safeSend(ws, serializedPayload) {
    if (ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      ws.send(serializedPayload);
      return true;
    } catch (err) {
      this.logger.warn('[ws] Send failed:', err.message);
      return false;
    }
  }

  sendBallToSession(session, ball, serializedPayload = null) {
    if (session.closed || session.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (!Number.isInteger(ball.seq) || ball.seq <= session.lastSentSeq) {
      // Enforce strictly increasing seq and zero duplicates
      return false;
    }
    const payload = serializedPayload ?? JSON.stringify(toBallMessage(ball));
    const sent = this.safeSend(session.ws, payload);
    if (sent) {
      session.lastSentSeq = ball.seq;
    }
    return sent;
  }

  async handleConnection(ws, params) {
    if (params.error) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'INVALID_PARAMS',
            message: params.error.reason,
          })
        );
      }
      ws.close(params.error.code, params.error.reason);
      return;
    }

    const { matchId, sinceSeq } = params;
    ws.isAlive = true;

    // Register BEFORE any await so any live ball arriving during DB lookup/replay
    // is captured in session.buffer and never lost between replay and live stream.
    const session = {
      ws,
      matchId,
      isReplaying: true,
      buffer: [],
      lastSentSeq: sinceSeq,
      closed: false,
      listeners: null,
    };

    const onPong = () => {
      ws.isAlive = true;
    };
    const onClose = () => {
      this.cleanupSession(session);
    };
    const onError = (err) => {
      this.logger.warn(`[ws] Socket error on match "${matchId}":`, err.message);
      this.cleanupSession(session);
    };

    session.listeners = { onPong, onClose, onError };
    ws.on('pong', onPong);
    ws.on('close', onClose);
    ws.on('error', onError);

    this.registerSession(session);

    try {
      const match = await this.repository.getMatch(matchId);
      if (session.closed || ws.readyState !== WebSocket.OPEN) {
        this.cleanupSession(session);
        return;
      }

      if (!match) {
        this.safeSend(
          ws,
          JSON.stringify({
            type: 'error',
            code: 'MATCH_NOT_FOUND',
            message: `Match not found: ${matchId}`,
          })
        );
        this.cleanupSession(session);
        ws.close(4404, `Match not found: ${matchId}`);
        return;
      }

      const missedBalls = await this.repository.getBallsSince(matchId, sinceSeq);
      if (session.closed || ws.readyState !== WebSocket.OPEN) {
        this.cleanupSession(session);
        return;
      }

      // 1. Replay all missed persisted balls strictly in ascending seq order.
      missedBalls.sort((a, b) => a.seq - b.seq);
      for (const ball of missedBalls) {
        if (session.closed || ws.readyState !== WebSocket.OPEN) break;
        this.sendBallToSession(session, ball);
      }

      // 2. Drain any live balls buffered during replay (atomic in JS single turn).
      // sendBallToSession skips any seq <= lastSentSeq, guaranteeing zero duplicates and zero gaps.
      if (!session.closed && ws.readyState === WebSocket.OPEN && session.buffer.length > 0) {
        session.buffer.sort((a, b) => a.seq - b.seq);
        for (const bufferedBall of session.buffer) {
          if (session.closed || ws.readyState !== WebSocket.OPEN) break;
          this.sendBallToSession(session, bufferedBall);
        }
      }

      session.buffer.length = 0;
      session.isReplaying = false;
    } catch (err) {
      this.logger.error(`[ws] Replay failed for match "${matchId}":`, err.message);
      this.safeSend(
        ws,
        JSON.stringify({
          type: 'error',
          code: 'REPLAY_FAILED',
          message: 'Failed to replay match events',
        })
      );
      this.cleanupSession(session);
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1011, 'Failed to replay match events');
      }
    }
  }

  broadcastBall(ball) {
    const sessions = this.clientsByMatch.get(ball.matchId);
    if (!sessions || sessions.size === 0) {
      return 0;
    }

    // Serialize once for all live viewers for sub-second fan-out
    const serialized = JSON.stringify(toBallMessage(ball));
    let sentCount = 0;

    for (const session of sessions) {
      if (session.closed || session.ws.readyState !== WebSocket.OPEN) {
        this.cleanupSession(session);
        continue;
      }

      if (session.isReplaying) {
        session.buffer.push(ball);
        continue;
      }

      if (this.sendBallToSession(session, ball, serialized)) {
        sentCount += 1;
      }
    }

    return sentCount;
  }

  // Generic match-scoped fan-out for non-ball events (e.g. M5 chat, M6 async commentary)
  broadcastEvent(matchId, eventPayload) {
    const sessions = this.clientsByMatch.get(matchId);
    if (!sessions || sessions.size === 0) {
      return 0;
    }
    const serialized = JSON.stringify(eventPayload);
    let sentCount = 0;

    for (const session of sessions) {
      if (session.closed || session.ws.readyState !== WebSocket.OPEN) {
        this.cleanupSession(session);
        continue;
      }
      if (this.safeSend(session.ws, serialized)) {
        sentCount += 1;
      }
    }

    return sentCount;
  }

  getClientCount(matchId = null) {
    if (matchId !== null) {
      return this.clientsByMatch.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const sessions of this.clientsByMatch.values()) {
      total += sessions.size;
    }
    return total;
  }

  async close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.unsubscribeSimulator) {
      this.unsubscribeSimulator();
      this.unsubscribeSimulator = null;
    }

    if (this.server && this.onUpgradeBound) {
      this.server.off('upgrade', this.onUpgradeBound);
      this.onUpgradeBound = null;
    }

    const allSessions = [];
    for (const sessions of this.clientsByMatch.values()) {
      for (const session of sessions) {
        allSessions.push(session);
      }
    }

    for (const session of allSessions) {
      this.cleanupSession(session);
      if (
        session.ws.readyState === WebSocket.OPEN ||
        session.ws.readyState === WebSocket.CONNECTING
      ) {
        session.ws.close(1001, 'Server shutting down');
      }
    }

    await new Promise((resolve) => this.wss.close(() => resolve()));
    this.server = null;
  }
}

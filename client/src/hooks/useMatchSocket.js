import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_RECONNECT_DELAY_MS = 10_000;
const BASE_RECONNECT_DELAY_MS = 500;
const MAX_FEED_BALLS = 120;

export const computeReconnectDelay = (attempt, randomFn = Math.random) => {
  const exp = Math.min(MAX_RECONNECT_DELAY_MS, BASE_RECONNECT_DELAY_MS * 2 ** attempt);
  const jitter = Math.floor(randomFn() * 250);
  return Math.min(MAX_RECONNECT_DELAY_MS, exp + jitter);
};

export const buildMatchWsUrl = (matchId, sinceSeq = 0) => {
  const configuredWs = (import.meta.env.VITE_WS_BASE_URL ?? '').replace(/\/+$/, '');
  const configuredApi = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';

  let base = configuredWs;
  if (!base && configuredApi) {
    base = configuredApi.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  }
  if (!base) {
    base = `${protocol}//${window.location.host}`;
  }

  const params = new URLSearchParams({
    id: matchId,
    since: String(Math.max(0, sinceSeq)),
  });
  return `${base}/ws/match?${params.toString()}`;
};

export function useMatchSocket(
  matchId,
  { enabled = true, onChat, onLeaderboard, onBall } = {}
) {
  const [status, setStatus] = useState('connecting'); // connecting | open | reconnecting | offline | closed | error
  const [balls, setBalls] = useState([]);
  const [lastSeq, setLastSeq] = useState(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [error, setError] = useState(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [manualRetryKey, setManualRetryKey] = useState(0);

  const lastSeqRef = useRef(0);
  const callbacksRef = useRef({ onChat, onLeaderboard, onBall });
  callbacksRef.current = { onChat, onLeaderboard, onBall };

  const reconnectNow = useCallback(() => {
    setError(null);
    setManualRetryKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => {
      setIsOnline(false);
      setStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    // Only reset ball history when matchId itself changes
    setBalls([]);
    setLastSeq(0);
    lastSeqRef.current = 0;
  }, [matchId]);

  useEffect(() => {
    setError(null);

    if (!enabled || !matchId) {
      setStatus('closed');
      return undefined;
    }

    if (!isOnline) {
      setStatus('offline');
      return undefined;
    }

    let disposed = false;
    let socket = null;
    let reconnectTimer = null;
    let attempt = 0;

    const cleanupSocketListeners = (ws) => {
      if (!ws) return;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
    };

    const scheduleReconnect = () => {
      if (disposed || !navigator.onLine) {
        if (!navigator.onLine) setStatus('offline');
        return;
      }
      const delay = computeReconnectDelay(attempt);
      attempt += 1;
      setReconnectAttempt(attempt);
      setStatus('reconnecting');
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (disposed) return;
      setStatus(attempt === 0 && lastSeqRef.current === 0 ? 'connecting' : 'reconnecting');

      const wsUrl = buildMatchWsUrl(matchId, lastSeqRef.current);
      const ws = new WebSocket(wsUrl);
      socket = ws;

      ws.onopen = () => {
        if (disposed) {
          cleanupSocketListeners(ws);
          ws.close();
          return;
        }
        attempt = 0;
        setReconnectAttempt(0);
        setError(null);
        setStatus('open');
      };

      ws.onmessage = (event) => {
        if (disposed) return;

        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg?.type === 'error') {
          setError(msg.message ?? 'WebSocket error');
          if (msg.code === 'MATCH_NOT_FOUND' || msg.code === 'INVALID_PARAMS') {
            disposed = true;
            setStatus('error');
          }
          return;
        }

        if (msg?.type === 'ball' && Number.isInteger(msg.seq)) {
          if (msg.seq <= lastSeqRef.current) return;
          lastSeqRef.current = msg.seq;
          setLastSeq(msg.seq);
          setBalls((prev) => {
            if (prev.length > 0 && prev[0].seq === msg.seq) return prev;
            return [msg, ...prev].slice(0, MAX_FEED_BALLS);
          });
          callbacksRef.current.onBall?.(msg);
          return;
        }

        if (msg?.type === 'commentary' && Number.isInteger(msg.seq)) {
          setBalls((prev) =>
            prev.map((ball) =>
              ball.seq === msg.seq
                ? { ...ball, commentary: msg.commentary }
                : ball
            )
          );
          return;
        }

        if (msg?.type === 'chat' && msg.message) {
          callbacksRef.current.onChat?.(msg.message);
          return;
        }

        if (msg?.type === 'leaderboard' && Array.isArray(msg.leaderboard)) {
          callbacksRef.current.onLeaderboard?.(msg.leaderboard);
        }
      };

      ws.onerror = () => {
        if (disposed) return;
        setError('Live connection interrupted. Retrying…');
      };

      ws.onclose = (event) => {
        cleanupSocketListeners(ws);
        if (socket === ws) socket = null;
        if (disposed) return;
        if (event.code === 1008 || event.code === 4404) {
          setStatus('error');
          setError(event.reason || 'Connection rejected by server');
          return;
        }
        scheduleReconnect();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (socket) {
        const ws = socket;
        socket = null;
        cleanupSocketListeners(ws);
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1000, 'Component unmounted');
        }
      }
    };
  }, [matchId, enabled, isOnline, manualRetryKey]);

  return {
    status,
    isOnline,
    balls,
    latestBall: balls[0] ?? null,
    lastSeq,
    reconnectAttempt,
    error,
    reconnectNow,
  };
}

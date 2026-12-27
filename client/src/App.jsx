import { useCallback, useEffect, useState } from 'react';
import { Navbar } from './components/layout/Navbar.jsx';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { useRoute } from './hooks/useRoute.js';
import { AdminPage } from './pages/AdminPage.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { MatchCentrePage } from './pages/MatchCentrePage.jsx';
import { getChatMessages, getLeaderboard, listMatches } from './services/api.js';

const ACTIVE_MATCH_ID = 'demo';

export default function App() {
  const { path, navigate } = useRoute();

  const [match, setMatch] = useState(null);
  const [matchLoading, setMatchLoading] = useState(true);
  const [matchError, setMatchError] = useState(null);

  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState(null);

  const [chatMessages, setChatMessages] = useState([]);
  const [chatLoading, setChatLoading] = useState(true);
  const [chatError, setChatError] = useState(null);

  const fetchMatch = useCallback(async () => {
    setMatchError(null);
    try {
      const data = await listMatches();
      const found =
        data?.matches?.find((m) => m.id === ACTIVE_MATCH_ID) ??
        data?.matches?.[0] ??
        null;
      setMatch(found);
    } catch (err) {
      setMatchError(err.message);
    } finally {
      setMatchLoading(false);
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    setLeaderboardError(null);
    try {
      const data = await getLeaderboard(ACTIVE_MATCH_ID);
      setLeaderboard(data?.leaderboard ?? []);
    } catch (err) {
      setLeaderboardError(err.message);
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  const fetchChat = useCallback(async () => {
    setChatError(null);
    try {
      const data = await getChatMessages(ACTIVE_MATCH_ID);
      setChatMessages(data?.messages ?? []);
    } catch (err) {
      setChatError(err.message);
    } finally {
      setChatLoading(false);
    }
  }, []);

  const appendChatMessage = useCallback((incoming) => {
    if (!incoming?.id) return;
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === incoming.id)) return prev;
      return [...prev, incoming].slice(-100);
    });
  }, []);

  const handleBallEvent = useCallback(
    (ball) => {
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              cycle: ball.cycle,
              innings: ball.innings,
              battingTeam: ball.battingTeam,
              bowlingTeam: ball.bowlingTeam,
              runs: ball.scoreSnapshot.runs,
              wickets: ball.scoreSnapshot.wickets,
              extras: ball.scoreSnapshot.extras,
              legalBalls: ball.scoreSnapshot.legalBalls,
              overs: ball.scoreSnapshot.overs,
              runRate: ball.scoreSnapshot.runRate,
              lastSeq: ball.seq,
            }
          : prev
      );
      if (ball.inningsCompleted || ball.matchCompleted) {
        void fetchMatch();
      }
    },
    [fetchMatch]
  );

  const ws = useMatchSocket(ACTIVE_MATCH_ID, {
    enabled: true,
    onBall: handleBallEvent,
    onChat: appendChatMessage,
    onLeaderboard: (rows) => setLeaderboard(rows),
  });

  useEffect(() => {
    void fetchMatch();
    void fetchLeaderboard();
    void fetchChat();
  }, [fetchMatch, fetchLeaderboard, fetchChat]);

  return (
    <div className="broadcast-grid-bg min-h-screen overflow-x-hidden bg-[#050b16] text-slate-100">
      <Navbar
        path={path}
        navigate={navigate}
        wsStatus={ws.status}
        reconnectAttempt={ws.reconnectAttempt}
        onReconnect={ws.reconnectNow}
      />

      <main>
        {path === '/login' && <AuthPage mode="login" navigate={navigate} />}
        {path === '/signup' && <AuthPage mode="signup" navigate={navigate} />}
        {path === '/admin' && (
          <AdminPage
            matchId={ACTIVE_MATCH_ID}
            match={match}
            latestBall={ws.latestBall}
            onSimulated={(data) => {
              if (data?.match) setMatch(data.match);
              void fetchLeaderboard();
            }}
            navigate={navigate}
          />
        )}
        {path === '/' && (
          <MatchCentrePage
            matchId={ACTIVE_MATCH_ID}
            match={match}
            matchLoading={matchLoading}
            matchError={matchError}
            onRetryMatch={fetchMatch}
            ws={ws}
            chatMessages={chatMessages}
            chatLoading={chatLoading}
            chatError={chatError}
            onRetryChat={fetchChat}
            onChatSent={appendChatMessage}
            leaderboard={leaderboard}
            leaderboardLoading={leaderboardLoading}
            leaderboardError={leaderboardError}
            onRetryLeaderboard={fetchLeaderboard}
            navigate={navigate}
          />
        )}
      </main>
    </div>
  );
}

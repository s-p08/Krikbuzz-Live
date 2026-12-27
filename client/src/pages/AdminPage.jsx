import { useState } from 'react';
import { Button } from '../components/ui/Button.jsx';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { EmptyState, ErrorBanner } from '../components/ui/StateViews.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { simulateMatch } from '../services/api.js';
import { getBallBadgeClasses } from '../utils/ballStyle.js';

export function AdminPage({ matchId, match, latestBall, onSimulated, navigate }) {
  const { token, isAuthenticated, isAdmin, user } = useAuth();
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState(null);
  const [lastBatch, setLastBatch] = useState([]);

  if (!isAuthenticated || !isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14">
        <Card>
          <EmptyState
            title="Admin access required"
            description={
              isAuthenticated
                ? `Signed in as ${user.email} (${user.role}). Only server-verified admin accounts can trigger match simulation.`
                : 'Please sign in with an admin account to access simulation controls.'
            }
            action={
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => navigate('/')}>
                  Back to Live
                </Button>
                {!isAuthenticated && (
                  <Button variant="primary" onClick={() => navigate('/login')}>
                    Log in
                  </Button>
                )}
              </div>
            }
          />
        </Card>
      </div>
    );
  }

  const handleSimulate = async (count) => {
    setSimulating(true);
    setError(null);
    try {
      const data = await simulateMatch({ matchId, count, token });
      setLastBatch(data?.balls ?? []);
      onSimulated?.(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSimulating(false);
    }
  };

  const score = latestBall?.scoreSnapshot ?? {
    runs: match?.runs ?? 0,
    wickets: match?.wickets ?? 0,
    overs: match?.overs ?? '0.0',
    runRate: match?.runRate ?? 0,
    extras: match?.extras ?? 0,
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-400">
            Admin Console
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white">
            Match Simulation Controls
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Authenticated as <span className="text-slate-200">{user.email}</span> (admin)
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate('/')}>
          View Live Match
        </Button>
      </div>

      {/* Live telemetry cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Match ID</p>
          <p className="mt-1 font-mono text-lg font-bold text-blue-300">{matchId}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Score</p>
          <p className="mt-1 text-lg font-bold text-white tabular-nums">
            {score.runs}/{score.wickets} ({score.overs})
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Run Rate</p>
          <p className="mt-1 text-lg font-bold text-emerald-300 tabular-nums">
            {Number(score.runRate ?? 0).toFixed(2)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Last Seq</p>
          <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
            #{latestBall?.seq ?? match?.lastSeq ?? 0}
          </p>
        </Card>
      </div>

      {/* Trigger panel */}
      <Card>
        <CardHeader
          title="Advance Simulation"
          subtitle="POST /api/matches/:id/simulate — broadcasts live via WebSocket and scores completed overs"
        />
        <div className="space-y-4 p-5">
          {error && <ErrorBanner message={error} />}

          <div className="flex flex-wrap gap-2.5">
            <Button
              disabled={simulating}
              onClick={() => handleSimulate(1)}
            >
              {simulating ? 'Simulating…' : 'Simulate 1 Ball'}
            </Button>
            <Button
              variant="secondary"
              disabled={simulating}
              onClick={() => handleSimulate(3)}
            >
              Simulate 3 Balls
            </Button>
            <Button
              variant="secondary"
              disabled={simulating}
              onClick={() => handleSimulate(6)}
            >
              Simulate 1 Over (6 Balls)
            </Button>
          </div>
        </div>
      </Card>

      {/* Last simulated batch */}
      <Card>
        <CardHeader
          title="Last Simulated Deliveries"
          subtitle="Most recent admin-triggered batch"
        />
        {lastBatch.length === 0 ? (
          <EmptyState
            title="No manual deliveries triggered yet"
            description="Click one of the simulation buttons above to advance the demo match on demand."
          />
        ) : (
          <ul className="divide-y divide-[#14233f]">
            {lastBatch.map((ball) => (
              <li
                key={ball.seq}
                className="flex items-center gap-3 px-5 py-3 text-xs"
              >
                <span
                  className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full border px-2 font-bold tabular-nums ${getBallBadgeClasses(ball)}`}
                >
                  {ball.event}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-100">
                    {ball.bowler} to {ball.batter}
                  </p>
                  <p className="text-slate-400">
                    {ball.overs} · Score {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets}
                    {!ball.isLegal ? ` · Extra (${ball.extraType})` : ''}
                  </p>
                </div>
                <span className="font-mono text-slate-500">#{ball.seq}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

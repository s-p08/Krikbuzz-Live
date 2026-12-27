import { getBallAccentText, getBallBadgeClasses, getTeamBadgeColor } from '../utils/ballStyle.js';
import { Card } from './ui/Card.jsx';
import { LoadingState } from './ui/StateViews.jsx';

export function Scoreboard({ match, latestBall, loading }) {
  if (loading && !match && !latestBall) {
    return (
      <Card>
        <LoadingState label="Connecting to live scoreboard…" rows={2} />
      </Card>
    );
  }

  // Prefer the newest live ball snapshot for instant sub-second score updates
  const score = latestBall?.scoreSnapshot ?? {
    runs: match?.runs ?? 0,
    wickets: match?.wickets ?? 0,
    extras: match?.extras ?? 0,
    legalBalls: match?.legalBalls ?? 0,
    overs: match?.overs ?? '0.0',
    runRate: match?.runRate ?? 0,
  };

  const battingTeam = latestBall?.battingTeam ?? match?.battingTeam ?? '---';
  const bowlingTeam = latestBall?.bowlingTeam ?? match?.bowlingTeam ?? '---';
  const cycle = latestBall?.cycle ?? match?.cycle ?? 1;
  const innings = latestBall?.innings ?? match?.innings ?? 1;
  const oversPerInnings = match?.oversPerInnings ?? 5;
  const target =
    innings === match?.innings ? (match?.target ?? null) : null;
  const firstInnings = match?.firstInnings ?? null;
  const lastResult = latestBall?.matchCompleted ? match?.lastResult : match?.lastResult;

  const ballsRemaining = Math.max(0, oversPerInnings * 6 - score.legalBalls);
  const runsNeeded = target !== null ? Math.max(0, target - score.runs) : null;
  const requiredRR =
    runsNeeded !== null && ballsRemaining > 0
      ? Math.round(((runsNeeded * 6) / ballsRemaining) * 100) / 100
      : null;

  return (
    <Card className="relative overflow-hidden border-[#1f3660] bg-gradient-to-br from-[#0d1b34] via-[#0a1529] to-[#081020]">
      {/* Subtle broadcast accent bar */}
      <div
        aria-hidden="true"
        className="h-1 w-full bg-gradient-to-r from-blue-600 via-sky-400 to-emerald-400"
      />

      <div className="p-4 sm:p-6">
        {/* Top match metadata strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 live-dot" />
              Live
            </span>
            <span className="font-medium text-slate-200">
              {match?.title ?? 'Live Match'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span className="rounded-md border border-[#1d3257] bg-[#0f1f3a] px-2 py-0.5 font-medium text-slate-300">
              Cycle {cycle}
            </span>
            <span className="rounded-md border border-[#1d3257] bg-[#0f1f3a] px-2 py-0.5 font-medium text-slate-300">
              Innings {innings}/2
            </span>
            <span className="rounded-md border border-[#1d3257] bg-[#0f1f3a] px-2 py-0.5 font-mono text-blue-300">
              Seq #{latestBall?.seq ?? match?.lastSeq ?? 0}
            </span>
          </div>
        </div>

        {/* Main scoreboard row */}
        <div className="mt-5 grid grid-cols-1 items-center gap-5 md:grid-cols-12">
          {/* Left: Batting team & giant score */}
          <div className="flex items-center gap-4 md:col-span-5">
            <div
              aria-hidden="true"
              className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-base font-black tracking-wide shadow-lg sm:h-16 sm:w-16 sm:text-lg ${getTeamBadgeColor(battingTeam)}`}
            >
              {battingTeam}
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-semibold uppercase tracking-widest text-blue-400">
                  {battingTeam} Batting
                </span>
                <span className="text-xs text-slate-500">vs {bowlingTeam}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="score-glow text-4xl font-extrabold leading-none tracking-tight text-white tabular-nums sm:text-5xl">
                  {score.runs}/{score.wickets}
                </span>
                <span className="text-base font-semibold text-slate-300 tabular-nums sm:text-lg">
                  {score.overs}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    / {oversPerInnings}.0 ov
                  </span>
                </span>
              </div>
              {firstInnings && innings === 2 && (
                <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
                  1st Inn: <span className="font-semibold text-slate-200">{firstInnings.team} {firstInnings.runs}/{firstInnings.wickets}</span> ({firstInnings.overs})
                </p>
              )}
            </div>
          </div>

          {/* Center: Prominent last-ball callout (broadcast focal point) */}
          <div className="flex flex-col items-center justify-center md:col-span-3">
            {latestBall ? (
              <div className="flex flex-col items-center">
                <div
                  className={`flex h-16 min-w-16 items-center justify-center rounded-2xl border px-4 text-2xl font-black tracking-tight tabular-nums shadow-lg sm:h-20 sm:min-w-20 sm:text-3xl ${getBallBadgeClasses(latestBall)}`}
                >
                  {latestBall.event}
                </div>
                <p className={`mt-2 max-w-[180px] truncate text-center text-xs font-medium ${getBallAccentText(latestBall)}`}>
                  {latestBall.bowler} → {latestBall.batter}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#243c67] px-4 py-3 text-center text-xs text-slate-400">
                Waiting for delivery…
              </div>
            )}
          </div>

          {/* Right: Key match metrics */}
          <div className="grid grid-cols-3 gap-2 md:col-span-4 md:grid-cols-2">
            <div className="rounded-xl border border-[#1b2f52] bg-[#091326]/90 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Run Rate
              </p>
              <p className="mt-0.5 text-lg font-bold text-white tabular-nums">
                {Number(score.runRate ?? 0).toFixed(2)}
              </p>
            </div>
            <div className="rounded-xl border border-[#1b2f52] bg-[#091326]/90 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Extras
              </p>
              <p className="mt-0.5 text-lg font-bold text-white tabular-nums">
                {score.extras}
              </p>
            </div>
            {target !== null ? (
              <div className="col-span-1 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2.5 md:col-span-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-300">
                  Target {target}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-white tabular-nums sm:text-sm">
                  Need {runsNeeded} in {ballsRemaining} ball{ballsRemaining === 1 ? '' : 's'}
                  {requiredRR !== null ? ` · RRR ${requiredRR.toFixed(2)}` : ''}
                </p>
              </div>
            ) : (
              <div className="col-span-1 rounded-xl border border-[#1b2f52] bg-[#091326]/90 px-3 py-2.5 md:col-span-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Balls Remaining
                </p>
                <p className="mt-0.5 text-sm font-semibold text-slate-100 tabular-nums">
                  {ballsRemaining} in innings
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Last match result or latest commentary ticker */}
        {(latestBall?.commentary || lastResult) && (
          <div className="mt-5 flex flex-col gap-1.5 rounded-xl border border-[#172847] bg-[#081224] px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between">
            {latestBall?.commentary ? (
              <p className="min-w-0 flex-1 text-slate-200">
                <span className="mr-2 font-mono text-[11px] font-semibold text-blue-400">
                  {latestBall.overs}
                </span>
                {latestBall.commentary}
              </p>
            ) : (
              <span className="text-slate-400">AI commentary generating…</span>
            )}
            {lastResult && (
              <span className="shrink-0 rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-blue-300">
                Prev: {lastResult}
              </span>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

import { getBallBadgeClasses } from '../utils/ballStyle.js';
import { Card } from './ui/Card.jsx';

export function RecentDeliveries({ balls = [] }) {
  const latest = balls[0];
  const currentCycle = latest?.cycle;
  const currentInnings = latest?.innings;

  // Show up to 12 most recent deliveries from current innings (chronological left->right)
  const relevant = balls
    .filter(
      (b) =>
        currentCycle === undefined ||
        (b.cycle === currentCycle && b.innings === currentInnings)
    )
    .slice(0, 12)
    .reverse();

  const currentOverNum = latest?.over;
  const currentOverRuns = relevant
    .filter((b) => b.over === currentOverNum)
    .reduce((sum, b) => sum + (b.totalRuns ?? 0), 0);

  return (
    <Card className="px-4 py-3 sm:px-5">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Recent Deliveries
          </span>
          {currentOverNum !== undefined && (
            <span className="rounded-md border border-[#1d3257] bg-[#0f1f3a] px-2 py-0.5 text-[11px] font-medium text-blue-300 tabular-nums">
              Over {currentOverNum}: {currentOverRuns} run{currentOverRuns === 1 ? '' : 's'}
            </span>
          )}
        </div>

        <div
          className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0"
          aria-label="Recent deliveries"
        >
          {relevant.length === 0 ? (
            <span className="text-xs text-slate-500">No deliveries yet</span>
          ) : (
            relevant.map((ball, idx) => {
              const prevBall = relevant[idx - 1];
              const isNewOver = prevBall && prevBall.over !== ball.over;
              return (
                <div key={ball.seq} className="flex shrink-0 items-center gap-2">
                  {isNewOver && (
                    <span
                      aria-hidden="true"
                      className="h-6 w-px bg-[#243c67]"
                    />
                  )}
                  <div
                    title={`Seq #${ball.seq} · ${ball.overs} · ${ball.bowler} to ${ball.batter}: ${ball.event}`}
                    className={`flex h-8 min-w-8 items-center justify-center rounded-full border px-2 text-xs font-bold tabular-nums transition ${getBallBadgeClasses(ball)} ${
                      idx === relevant.length - 1 ? 'ring-2 ring-blue-400/50' : ''
                    }`}
                  >
                    {ball.event}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Card>
  );
}

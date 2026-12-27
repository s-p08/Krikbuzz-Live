import { useMemo, useState } from 'react';
import { getBallBadgeClasses } from '../utils/ballStyle.js';
import { Card, CardHeader } from './ui/Card.jsx';
import { EmptyState, LoadingState } from './ui/StateViews.jsx';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'fours', label: '4s' },
  { id: 'sixes', label: '6s' },
  { id: 'extras', label: 'Extras' },
];

export function CommentaryFeed({ balls = [], loading }) {
  const [filter, setFilter] = useState('all');

  const filtered = useMemo(() => {
    switch (filter) {
      case 'wickets':
        return balls.filter((b) => b.isWicket);
      case 'fours':
        return balls.filter((b) => b.batRuns === 4);
      case 'sixes':
        return balls.filter((b) => b.batRuns === 6);
      case 'extras':
        return balls.filter((b) => b.extraType !== null);
      default:
        return balls;
    }
  }, [balls, filter]);

  return (
    <Card className="flex flex-col">
      <CardHeader
        title="Ball-by-Ball Commentary"
        subtitle={`${filtered.length} ${filter === 'all' ? 'live deliveries' : `matching (${filter})`}`}
        action={
          <div
            className="flex items-center gap-1 overflow-x-auto"
            role="tablist"
            aria-label="Filter commentary"
          >
            {FILTERS.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(f.id)}
                  className={`cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-blue-600 text-white shadow-[0_0_12px_rgba(37,99,235,0.35)]'
                      : 'text-slate-400 hover:bg-[#11203d] hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        }
      />

      {loading && balls.length === 0 ? (
        <LoadingState label="Loading ball-by-ball feed…" rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={
            filter === 'all'
              ? 'No deliveries bowled yet'
              : `No ${filter} recorded yet`
          }
          description={
            filter === 'all'
              ? 'Live balls and AI commentary will stream here automatically.'
              : 'Switch back to All to view every delivery.'
          }
          action={
            filter !== 'all' && (
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="cursor-pointer rounded-lg border border-[#243c67] bg-[#11203d] px-3 py-1.5 text-xs font-medium text-blue-300 hover:bg-[#182d54]"
              >
                Show all deliveries
              </button>
            )
          }
        />
      ) : (
        <ol
          className="max-h-[520px] divide-y divide-[#14233f] overflow-y-auto"
          aria-live="polite"
        >
          {filtered.map((ball) => (
            <li
              key={ball.seq}
              className="flex gap-3 px-4 py-3.5 transition hover:bg-[#0f1d36]/60 sm:px-5"
            >
              <div className="flex w-11 shrink-0 flex-col items-center gap-1.5">
                <span className="font-mono text-[11px] font-semibold text-slate-400 tabular-nums">
                  {ball.overs}
                </span>
                <span
                  className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full border px-2 text-xs font-bold tabular-nums ${getBallBadgeClasses(ball)}`}
                >
                  {ball.event}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-100">
                    {ball.bowler} to {ball.batter}
                    {!ball.isLegal && (
                      <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                        {ball.extraType}
                      </span>
                    )}
                    {ball.isWicket && (
                      <span className="ml-2 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-rose-300">
                        {ball.wicketType ?? 'wicket'}
                      </span>
                    )}
                  </p>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets} · #{ball.seq}
                  </span>
                </div>

                {ball.commentary ? (
                  <p className="mt-1 text-xs leading-5 text-slate-300">
                    {ball.commentary}
                  </p>
                ) : (
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs italic text-slate-500">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-400" />
                    Generating AI commentary…
                  </p>
                )}

                {ball.overCompleted && (
                  <div className="mt-2 inline-flex items-center gap-2 rounded-lg border border-blue-500/25 bg-blue-500/10 px-2.5 py-1 text-[11px] font-medium text-blue-200 tabular-nums">
                    End of over {ball.over} · {ball.battingTeam}{' '}
                    {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets} (RR{' '}
                    {ball.scoreSnapshot.runRate})
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

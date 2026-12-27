import { Card, CardHeader } from './ui/Card.jsx';
import { EmptyState, ErrorBanner, LoadingState } from './ui/StateViews.jsx';

const RANK_STYLE = {
  1: 'text-amber-300 bg-amber-500/15 border-amber-400/40',
  2: 'text-slate-200 bg-slate-500/15 border-slate-400/40',
  3: 'text-orange-300 bg-orange-500/15 border-orange-400/40',
};

export function LeaderboardPanel({ rows = [], loading, error, onRetry }) {
  return (
    <Card>
      <CardHeader
        title="Live Leaderboard"
        subtitle="Updated automatically after each over"
        action={
          <span className="text-[11px] font-medium text-slate-400 tabular-nums">
            {rows.length} {rows.length === 1 ? 'fan' : 'fans'}
          </span>
        }
      />

      {error && (
        <div className="p-4 pb-0">
          <ErrorBanner message={error} onRetry={onRetry} />
        </div>
      )}

      {loading && rows.length === 0 ? (
        <LoadingState label="Loading leaderboard…" rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No scored predictions yet"
          description="Submit an over prediction to claim the top spot once the over finishes."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#172847] bg-[#081224] text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Rank</th>
                <th className="px-2 py-2.5 font-semibold">Fan</th>
                <th className="px-2 py-2.5 text-center font-semibold">Exact</th>
                <th className="px-2 py-2.5 text-center font-semibold">Adj</th>
                <th className="px-4 py-2.5 text-right font-semibold">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#14233f]">
              {rows.slice(0, 10).map((row) => (
                <tr key={row.userId} className="transition hover:bg-[#0f1d36]/60">
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md border px-1.5 font-bold tabular-nums ${
                        RANK_STYLE[row.rank] ??
                        'border-[#1d3257] bg-[#0e1b33] text-slate-400'
                      }`}
                    >
                      #{row.rank}
                    </span>
                  </td>
                  <td className="max-w-[140px] truncate px-2 py-2.5 font-medium text-slate-100">
                    {row.name}
                  </td>
                  <td className="px-2 py-2.5 text-center text-emerald-300 tabular-nums">
                    {row.exactHits}
                  </td>
                  <td className="px-2 py-2.5 text-center text-blue-300 tabular-nums">
                    {row.adjacentHits}
                  </td>
                  <td className="px-4 py-2.5 text-right text-sm font-bold text-white tabular-nums">
                    {row.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function LoadingState({ label = 'Loading…', rows = 3 }) {
  return (
    <div className="space-y-3 p-4 sm:p-5" role="status" aria-live="polite">
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-500/30 border-t-blue-400" />
        <span>{label}</span>
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-11 animate-pulse rounded-xl border border-[#172847] bg-[#0f1d36]"
        />
      ))}
    </div>
  );
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-5 py-8 text-center">
      <div
        aria-hidden="true"
        className="flex h-10 w-10 items-center justify-center rounded-full border border-[#1f3458] bg-[#10203b] text-slate-400"
      >
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
          <circle cx="12" cy="12" r="9" />
          <path d="M9 10h6M9 14h4" strokeLinecap="round" />
        </svg>
      </div>
      <p className="text-sm font-medium text-slate-200">{title}</p>
      {description && (
        <p className="max-w-xs text-xs leading-5 text-slate-400">{description}</p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry, tone = 'error' }) {
  if (!message) return null;
  const styles =
    tone === 'warning'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
      : 'border-rose-500/40 bg-rose-500/10 text-rose-200';

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${styles}`}
    >
      <span className="min-w-0 flex-1 leading-5">{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 cursor-pointer rounded-lg border border-current/30 bg-white/5 px-2.5 py-1 text-xs font-medium hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-blue-400"
        >
          Retry
        </button>
      )}
    </div>
  );
}

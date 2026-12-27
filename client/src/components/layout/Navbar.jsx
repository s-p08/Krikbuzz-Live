import { useAuth } from '../../context/AuthContext.jsx';
import { Button } from '../ui/Button.jsx';

const WS_STATUS_META = {
  open: {
    label: 'LIVE',
    dot: 'bg-emerald-400 live-dot',
    cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  },
  connecting: {
    label: 'Connecting',
    dot: 'bg-blue-400 animate-pulse',
    cls: 'border-blue-500/40 bg-blue-500/10 text-blue-200',
  },
  reconnecting: {
    label: 'Reconnecting',
    dot: 'bg-amber-400 animate-pulse',
    cls: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  },
  offline: {
    label: 'Offline',
    dot: 'bg-rose-400',
    cls: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
  },
  error: {
    label: 'WS Error',
    dot: 'bg-rose-400',
    cls: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
  },
  closed: {
    label: 'Paused',
    dot: 'bg-slate-400',
    cls: 'border-slate-600/40 bg-slate-800/60 text-slate-300',
  },
};

export function Navbar({ path, navigate, wsStatus, reconnectAttempt, onReconnect }) {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const statusMeta = WS_STATUS_META[wsStatus] ?? WS_STATUS_META.connecting;

  return (
    <header className="sticky top-0 z-30 border-b border-[#172847] bg-[#060e1d]/92 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-3 py-2.5 sm:px-5 lg:px-6">
        {/* Branding & primary nav */}
        <div className="flex min-w-0 items-center gap-3 sm:gap-6">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            aria-label="Krikbuzz Live home"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-blue-400 text-sm font-black tracking-tight text-white shadow-[0_0_20px_rgba(37,99,235,0.45)]"
            >
              KB
            </span>
            <span className="hidden text-left sm:block">
              <span className="block text-sm font-bold leading-tight tracking-tight text-white">
                Krikbuzz <span className="text-blue-400">Live</span>
              </span>
              <span className="block text-[10px] font-medium uppercase tracking-widest text-slate-400">
                Match Centre
              </span>
            </span>
          </button>

          <nav aria-label="Primary navigation" className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => navigate('/')}
              className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                path === '/'
                  ? 'bg-blue-600/20 text-blue-300 ring-1 ring-blue-500/40'
                  : 'text-slate-300 hover:bg-[#11203d] hover:text-white'
              }`}
            >
              Live
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                  path === '/admin'
                    ? 'bg-blue-600/20 text-blue-300 ring-1 ring-blue-500/40'
                    : 'text-slate-300 hover:bg-[#11203d] hover:text-white'
                }`}
              >
                Admin
              </button>
            )}
          </nav>
        </div>

        {/* Status pill + user account */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div role="status" aria-live="polite" className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide ${statusMeta.cls}`}
            >
              <span className={`h-2 w-2 rounded-full ${statusMeta.dot}`} />
              <span>{statusMeta.label}</span>
              {wsStatus === 'reconnecting' && reconnectAttempt > 0 && (
                <span className="tabular-nums opacity-80">#{reconnectAttempt}</span>
              )}
            </span>
            {(wsStatus === 'error' || wsStatus === 'reconnecting') && onReconnect && (
              <button
                type="button"
                onClick={onReconnect}
                className="hidden cursor-pointer rounded-lg border border-[#243c67] bg-[#11203d] px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-[#182d54] sm:inline-flex"
              >
                Retry
              </button>
            )}
          </div>

          {isAuthenticated ? (
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-2 rounded-xl border border-[#1b2f52] bg-[#0c1629] px-2.5 py-1 md:flex">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600/30 text-[11px] font-bold text-blue-200"
                >
                  {user.name?.slice(0, 1).toUpperCase()}
                </span>
                <div className="text-left leading-tight">
                  <p className="max-w-[120px] truncate text-xs font-medium text-slate-100">
                    {user.name}
                  </p>
                  <p className="text-[10px] uppercase tracking-wider text-blue-400">
                    {user.role}
                  </p>
                </div>
              </div>
              <Button variant="secondary" size="sm" onClick={logout}>
                Log out
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Button
                variant={path === '/login' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => navigate('/login')}
              >
                Log in
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate('/signup')}
              >
                Sign up
              </Button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

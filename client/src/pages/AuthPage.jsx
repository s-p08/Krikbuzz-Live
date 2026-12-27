import { useState } from 'react';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { ErrorBanner } from '../components/ui/StateViews.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export function AuthPage({ mode = 'login', navigate }) {
  const isSignup = mode === 'signup';
  const { login, signup } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (isSignup && name.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (isSignup) {
        await signup({ name: name.trim(), email: email.trim(), password });
      } else {
        await login({ email: email.trim(), password });
      }
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-72px)] max-w-md items-center px-4 py-10">
      <Card className="w-full overflow-hidden border-[#1f3660]">
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-blue-600 via-sky-400 to-emerald-400"
        />
        <div className="p-6 sm:p-8">
          <div className="text-center">
            <span
              aria-hidden="true"
              className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-blue-400 text-base font-black text-white shadow-[0_0_24px_rgba(37,99,235,0.4)]"
            >
              KB
            </span>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-white">
              {isSignup ? 'Create your fan account' : 'Welcome back'}
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              {isSignup
                ? 'Join live fan chat and predict every over to climb the leaderboard.'
                : 'Log in to Krikbuzz Live to chat and lock in predictions.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && <ErrorBanner message={error} />}

            {isSignup && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Shivam Kumar"
                  className="w-full rounded-xl border border-[#1f3458] bg-[#081224] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="fan@example.com"
                className="w-full rounded-xl border border-[#1f3458] bg-[#081224] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-xl border border-[#1f3458] bg-[#081224] px-3.5 py-2.5 pr-16 text-sm text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-2 cursor-pointer px-2 text-xs font-medium text-blue-400 hover:text-blue-300"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={submitting}
            >
              {submitting
                ? isSignup
                  ? 'Creating account…'
                  : 'Signing in…'
                : isSignup
                  ? 'Sign up'
                  : 'Log in'}
            </Button>
          </form>

          {isSignup && (
            <p className="mt-4 text-center text-[11px] text-slate-500">
              Public accounts are always created with the <code className="text-slate-400">fan</code> role.
            </p>
          )}

          <div className="mt-5 border-t border-[#172847] pt-4 text-center text-xs text-slate-400">
            {isSignup ? 'Already have an account?' : "Don't have an account?"}{' '}
            <button
              type="button"
              onClick={() => navigate(isSignup ? '/login' : '/signup')}
              className="cursor-pointer font-semibold text-blue-400 hover:text-blue-300"
            >
              {isSignup ? 'Log in' : 'Sign up'}
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}

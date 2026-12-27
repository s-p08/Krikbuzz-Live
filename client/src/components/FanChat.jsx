import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { sendChatMessage } from '../services/api.js';
import { formatRelativeTime } from '../utils/ballStyle.js';
import { Button } from './ui/Button.jsx';
import { Card, CardHeader } from './ui/Card.jsx';
import { EmptyState, ErrorBanner, LoadingState } from './ui/StateViews.jsx';

export function FanChatPanel({
  matchId,
  messages = [],
  loading,
  loadError,
  onRetry,
  onMessageSent,
  navigate,
}) {
  const { token, isAuthenticated, user } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [errorTone, setErrorTone] = useState('error');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }

    setSending(true);
    setSendError(null);
    setErrorTone('error');

    try {
      const data = await sendChatMessage({ matchId, text: trimmed, token });
      setText('');
      if (data?.message) {
        onMessageSent?.(data.message);
      }
    } catch (err) {
      if (err.status === 429) {
        setErrorTone('warning');
        setSendError(err.message);
      } else if (err.status === 422) {
        setErrorTone('error');
        setSendError(`Blocked by moderation: ${err.message}`);
      } else {
        setErrorTone('error');
        setSendError(err.message);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <Card className="flex h-full min-h-[380px] flex-col">
      <CardHeader
        title="Fan Chat"
        subtitle="AI-moderated · 5 msgs / 10s"
        action={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Live
          </span>
        }
      />

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3" aria-live="polite">
        {loadError && (
          <div className="mb-3">
            <ErrorBanner message={loadError} onRetry={onRetry} />
          </div>
        )}

        {loading && messages.length === 0 ? (
          <LoadingState label="Loading chat…" rows={3} />
        ) : messages.length === 0 ? (
          <EmptyState
            title="Start the conversation"
            description="React to every boundary and wicket live with fellow fans."
          />
        ) : (
          <ul className="space-y-2.5">
            {messages.map((msg) => {
              const isMine = user?.id && msg.userId === user.id;
              return (
                <li
                  key={msg.id}
                  className={`rounded-xl border px-3 py-2 text-xs ${
                    isMine
                      ? 'border-blue-500/35 bg-blue-600/15'
                      : 'border-[#182a4a] bg-[#091326]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate font-semibold ${
                        isMine ? 'text-blue-300' : 'text-slate-200'
                      }`}
                    >
                      {msg.userName}
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-500 tabular-nums">
                      {formatRelativeTime(msg.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 break-words leading-5 text-slate-300">
                    {msg.text}
                  </p>
                </li>
              );
            })}
            <div ref={bottomRef} />
          </ul>
        )}
      </div>

      <div className="border-t border-[#172847] p-3">
        {sendError && (
          <div className="mb-2.5">
            <ErrorBanner message={sendError} tone={errorTone} />
          </div>
        )}

        {isAuthenticated ? (
          <form onSubmit={handleSubmit} className="flex gap-2">
            <label htmlFor="fan-chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="fan-chat-input"
              type="text"
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Say something about the match…"
              className="min-w-0 flex-1 rounded-xl border border-[#1f3458] bg-[#081224] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <Button
              type="submit"
              size="sm"
              disabled={sending || !text.trim()}
            >
              {sending ? 'Sending' : 'Send'}
            </Button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1b2f52] bg-[#081224] px-3 py-2 text-xs text-slate-400">
            <span>Sign in to join fan chat</span>
            <Button size="sm" onClick={() => navigate('/login')}>
              Log in
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

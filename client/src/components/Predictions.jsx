import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { placePrediction } from '../services/api.js';
import { Button } from './ui/Button.jsx';
import { Card, CardHeader } from './ui/Card.jsx';
import { ErrorBanner } from './ui/StateViews.jsx';

const BUCKETS = [
  { id: '0-5', label: '0–5', desc: 'Low over' },
  { id: '6-10', label: '6–10', desc: 'Par over' },
  { id: '11+', label: '11+', desc: 'Big over' },
];

export function PredictionPanel({ matchId, match, latestBall, navigate }) {
  const { token, isAuthenticated } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'success'|'error', text: string }
  const [submittedKeys, setSubmittedKeys] = useState(() => new Set());

  const oversPerInnings = match?.oversPerInnings ?? 5;
  const activeInnings = latestBall?.innings ?? match?.innings ?? 1;
  const activeCycle = latestBall?.cycle ?? match?.cycle ?? 1;
  const currentLegalBalls =
    latestBall?.scoreSnapshot?.legalBalls ?? match?.legalBalls ?? 0;

  // Next open over: if current over has started (legal balls or any ball in it), target next over.
  const currentOverInProgress = latestBall?.over ?? Math.floor(currentLegalBalls / 6) + 1;
  const nextOpenOver = Math.min(oversPerInnings, currentOverInProgress + 1);
  const isInningsLastOver = currentOverInProgress >= oversPerInnings;

  let targetInnings = activeInnings;
  let targetOver = nextOpenOver;
  let predictionClosed = false;

  if (latestBall?.matchCompleted) {
    predictionClosed = true;
  } else if (latestBall?.inningsCompleted && activeInnings === 1) {
    targetInnings = 2;
    targetOver = 1;
  } else if (isInningsLastOver) {
    if (activeInnings === 1) {
      targetInnings = 2;
      targetOver = 1;
    } else {
      predictionClosed = true;
    }
  }

  const targetKey = `${activeCycle}-${targetInnings}-${targetOver}`;
  const alreadyPredicted = submittedKeys.has(targetKey);

  useEffect(() => {
    setFeedback(null);
  }, [targetKey]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    setSubmitting(true);
    setFeedback(null);

    try {
      await placePrediction({
        matchId,
        innings: targetInnings,
        over: targetOver,
        bucket: selectedBucket,
        token,
      });
      setSubmittedKeys((prev) => new Set(prev).add(targetKey));
      setFeedback({
        type: 'success',
        text: `Locked in "${selectedBucket}" for Innings ${targetInnings}, Over ${targetOver}.`,
      });
    } catch (err) {
      if (err.code === 'DUPLICATE_PREDICTION') {
        setSubmittedKeys((prev) => new Set(prev).add(targetKey));
      }
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Over Prediction"
        subtitle="10 pts exact · 3 pts next bucket · 0 pts miss"
        action={
          <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-blue-300 tabular-nums">
            {predictionClosed
              ? 'Closed'
              : `Inn ${targetInnings} · Ov ${targetOver}`}
          </span>
        }
      />

      <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-5">
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Runs bucket">
          {BUCKETS.map((b) => {
            const active = selectedBucket === b.id;
            return (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={predictionClosed || alreadyPredicted || submitting}
                onClick={() => setSelectedBucket(b.id)}
                className={`cursor-pointer rounded-xl border px-2 py-3 text-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                  active
                    ? 'border-blue-400 bg-blue-600/20 text-white shadow-[0_0_16px_rgba(59,130,246,0.22)]'
                    : 'border-[#1d3257] bg-[#091326] text-slate-300 hover:border-[#2e4c7f] hover:text-white'
                }`}
              >
                <span className="block text-sm font-bold tabular-nums">
                  {b.label}
                </span>
                <span className="mt-0.5 block text-[10px] text-slate-400">
                  {b.desc}
                </span>
              </button>
            );
          })}
        </div>

        {feedback?.type === 'success' && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
          >
            {feedback.text}
          </div>
        )}
        {feedback?.type === 'error' && <ErrorBanner message={feedback.text} />}

        {predictionClosed ? (
          <p className="text-center text-xs text-slate-400">
            Final over in progress. Predictions reopen when the next cycle starts.
          </p>
        ) : !isAuthenticated ? (
          <Button
            type="button"
            variant="primary"
            className="w-full"
            onClick={() => navigate('/login')}
          >
            Log in to predict
          </Button>
        ) : alreadyPredicted ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-center text-xs font-medium text-emerald-300">
            Prediction submitted for Inn {targetInnings}, Over {targetOver}. Scored automatically after the over.
          </div>
        ) : (
          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={submitting}
          >
            {submitting
              ? 'Submitting…'
              : `Lock "${selectedBucket}" for Over ${targetOver}`}
          </Button>
        )}
      </form>
    </Card>
  );
}

import { useState } from 'react';
import { askMatchQuestion } from '../services/api.js';
import { Button } from './ui/Button.jsx';
import { Card, CardHeader } from './ui/Card.jsx';
import { ErrorBanner } from './ui/StateViews.jsx';

const QUICK_PROMPTS = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the current run rate?',
  'How many extras so far?',
];

export function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState(null);

  const submitQuestion = async (rawQuestion) => {
    const cleaned = String(rawQuestion ?? '').trim();
    if (!cleaned || asking) return;

    setAsking(true);
    setError(null);
    setQuestion('');

    try {
      const data = await askMatchQuestion({ matchId, question: cleaned });
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          question: cleaned,
          answer: data?.answer ?? 'No answer returned.',
        },
        ...prev,
      ].slice(0, 6));
    } catch (err) {
      setError(err.message);
      setQuestion(cleaned);
    } finally {
      setAsking(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submitQuestion(question);
  };

  return (
    <Card className="flex flex-col">
      <CardHeader
        title="Ask the Match AI"
        subtitle="Grounded strictly in live stored match stats"
        action={
          <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-300">
            AI
          </span>
        }
      />

      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap gap-1.5" aria-label="Suggested questions">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={asking}
              onClick={() => submitQuestion(prompt)}
              className="cursor-pointer rounded-full border border-[#1f3458] bg-[#091326] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-blue-500/50 hover:bg-blue-600/15 hover:text-blue-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex gap-2">
          <label htmlFor="ask-match-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-match-input"
            type="text"
            maxLength={300}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about score, top scorer, extras…"
            className="min-w-0 flex-1 rounded-xl border border-[#1f3458] bg-[#081224] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
          <Button type="submit" size="sm" disabled={asking || !question.trim()}>
            {asking ? 'Thinking…' : 'Ask'}
          </Button>
        </form>

        {error && <ErrorBanner message={error} />}

        {history.length > 0 && (
          <ul className="max-h-56 space-y-2.5 overflow-y-auto pt-1" aria-live="polite">
            {history.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-[#182a4a] bg-[#081224] p-3 text-xs"
              >
                <p className="font-semibold text-blue-300">Q: {item.question}</p>
                <p className="mt-1 leading-5 text-slate-200">{item.answer}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

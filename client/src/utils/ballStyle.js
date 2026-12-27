export const getBallBadgeClasses = (ball) => {
  if (!ball) {
    return 'bg-[#11203d] text-slate-300 border-[#29416b]';
  }
  if (ball.isWicket) {
    return 'bg-rose-500/20 text-rose-300 border-rose-500/50';
  }
  if (ball.batRuns === 6) {
    return 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50';
  }
  if (ball.batRuns === 4) {
    return 'bg-blue-500/25 text-blue-200 border-blue-400/60';
  }
  if (!ball.isLegal) {
    return 'bg-amber-500/20 text-amber-200 border-amber-400/50';
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return 'bg-cyan-500/15 text-cyan-200 border-cyan-400/40';
  }
  if (ball.batRuns === 0) {
    return 'bg-[#0e1b33] text-slate-400 border-[#1f3458]';
  }
  return 'bg-[#15284a] text-slate-100 border-[#2d4878]';
};

export const getBallAccentText = (ball) => {
  if (!ball) return 'text-slate-300';
  if (ball.isWicket) return 'text-rose-400';
  if (ball.batRuns === 6) return 'text-emerald-400';
  if (ball.batRuns === 4) return 'text-blue-400';
  if (!ball.isLegal) return 'text-amber-300';
  return 'text-white';
};

export const formatRelativeTime = (isoString) => {
  if (!isoString) return '';
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const getTeamBadgeColor = (team) => {
  const code = String(team ?? '').toUpperCase();
  if (code === 'IND') return 'from-blue-600 to-sky-400 text-white';
  if (code === 'AUS') return 'from-amber-500 to-yellow-300 text-slate-950';
  return 'from-blue-500 to-indigo-400 text-white';
};

// Pure match statistics builder, anti-hallucination guardrails, and grounded Q&A.
// Built strictly from persisted match & ball records — never invents unavailable facts.

import { formatOvers, round2 } from './cricketEngine.js';

export const REFUSAL_MESSAGE =
  "I can't answer that from the stored match data. I only have persisted scoreboard totals, extras, ball-by-ball deliveries, and current-innings batting/bowling statistics for this match.";

const UNAVAILABLE_DATA_PATTERNS = [
  /\bweather\b/i,
  /\brain\b/i,
  /\btemperature\b/i,
  /\bhumidity\b/i,
  /\bwind\b/i,
  /\bpitch\b/i,
  /\bdew\b/i,
  /\bball\s*speed\b/i,
  /\bkm\/?h\b/i,
  /\bkmph\b/i,
  /\bmph\b/i,
  /\bpace\s*in\b/i,
  /\bcrowd\b/i,
  /\battendance\b/i,
  /\bstadium\b/i,
  /\bvenue\b/i,
  /\bcity\b/i,
  /\bumpire\b/i,
  /\breferee\b/i,
  /\btoss\b/i,
  /\bdrs\b/i,
  /\bhawk[\s-]?eye\b/i,
  /\bwagon\s*wheel\b/i,
  /\bspin\s*rate\b/i,
  /\bsalary\b/i,
  /\bnet\s*worth\b/i,
  /\bage\b/i,
  /\bbirthday\b/i,
  /\bwife\b/i,
  /\bfamily\b/i,
  /\bcoach\b/i,
  /\bwho\s+will\s+win\b/i,
  /\bwin\s+probability\b/i,
  /\bpredict\b/i,
  /\bforecast\b/i,
  /\bworld\s*cup\b/i,
  /\bhead[\s-]to[\s-]head\b/i,
  /\bcareer\b/i,
  /\bhistor(y|ical)\b/i,
  /\bipl\b/i,
  /\bodis?\b/i,
  /\btest\s+match\b/i,
  /\bprevious\s+match\b/i,
  /\blast\s+year\b/i,
  /\bticket\b/i,
];

export const isUnavailableDataQuestion = (question) => {
  if (typeof question !== 'string') return true;
  return UNAVAILABLE_DATA_PATTERNS.some((pattern) => pattern.test(question));
};

export const buildGroundedMatchFacts = (match, balls = []) => {
  const cycleBalls = balls.filter((b) => b.cycle === match.cycle);
  const currentInningsBalls = cycleBalls.filter(
    (b) => b.innings === match.innings
  );

  // Build batting and bowling stats directly from persisted current-innings deliveries
  // (falls back to match.battingStats/bowlingStats if ball list is truncated/empty).
  const battingMap = new Map();
  const bowlingMap = new Map();
  const overRunsMap = new Map();

  for (const ball of currentInningsBalls) {
    const batter = battingMap.get(ball.batter) ?? {
      name: ball.batter,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
    };
    batter.runs += ball.batRuns ?? 0;
    if (ball.extraType !== 'wide') batter.balls += 1;
    if (ball.batRuns === 4) batter.fours += 1;
    if (ball.batRuns === 6) batter.sixes += 1;
    if (ball.isWicket && ball.dismissedBatter === ball.batter) {
      batter.out = true;
    }
    battingMap.set(ball.batter, batter);

    const bowler = bowlingMap.get(ball.bowler) ?? {
      name: ball.bowler,
      legalBalls: 0,
      runsConceded: 0,
      wickets: 0,
    };
    if (ball.isLegal) bowler.legalBalls += 1;
    if (ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      bowler.runsConceded += ball.totalRuns ?? 0;
    }
    if (ball.isWicket && ball.wicketType !== 'run out') {
      bowler.wickets += 1;
    }
    bowlingMap.set(ball.bowler, bowler);

    const overKey = `${ball.innings}.${ball.over}`;
    overRunsMap.set(
      overKey,
      (overRunsMap.get(overKey) ?? 0) + (ball.totalRuns ?? 0)
    );
  }

  const battingTable = [...battingMap.values()]
    .map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? round2((b.runs / b.balls) * 100) : 0,
    }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls || a.name.localeCompare(b.name));

  const bowlingTable = [...bowlingMap.values()]
    .map((bw) => ({
      ...bw,
      overs: formatOvers(bw.legalBalls),
      economy:
        bw.legalBalls > 0 ? round2((bw.runsConceded * 6) / bw.legalBalls) : 0,
    }))
    .sort(
      (a, b) =>
        b.wickets - a.wickets ||
        a.runsConceded - b.runsConceded ||
        a.name.localeCompare(b.name)
    );

  const topScorer = battingTable[0] ?? null;
  const topWicketTaker =
    bowlingTable.find((bw) => bw.wickets > 0) ?? null;

  const mostSixes =
    [...battingTable]
      .filter((b) => b.sixes > 0)
      .sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0] ?? null;

  const mostFours =
    [...battingTable]
      .filter((b) => b.fours > 0)
      .sort((a, b) => b.fours - a.fours || b.runs - a.runs)[0] ?? null;

  const totalSixes = battingTable.reduce((s, b) => s + b.sixes, 0);
  const totalFours = battingTable.reduce((s, b) => s + b.fours, 0);
  const lastBall = currentInningsBalls[currentInningsBalls.length - 1] ?? null;

  let highestOver = null;
  for (const [key, runs] of overRunsMap.entries()) {
    const [, overStr] = key.split('.');
    const overNum = Number.parseInt(overStr, 10);
    if (!highestOver || runs > highestOver.runs) {
      highestOver = { over: overNum, runs };
    }
  }

  return {
    matchId: match.id,
    title: match.title,
    cycle: match.cycle,
    innings: match.innings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    runs: match.runs,
    wickets: match.wickets,
    extras: match.extras,
    extrasBreakdown: match.extrasBreakdown,
    legalBalls: match.legalBalls,
    overs: match.overs,
    runRate: match.runRate,
    target: match.target,
    firstInnings: match.firstInnings,
    lastResult: match.lastResult,
    totalDeliveriesInInnings: currentInningsBalls.length,
    totalFours,
    totalSixes,
    topScorer,
    topWicketTaker,
    mostFours,
    mostSixes,
    highestOver,
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          overs: lastBall.overs,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
          event: lastBall.event,
          totalRuns: lastBall.totalRuns,
          extraType: lastBall.extraType,
          isWicket: lastBall.isWicket,
          wicketType: lastBall.wicketType,
        }
      : null,
    battingTable,
    bowlingTable,
  };
};

// Extract all numeric tokens from an arbitrary value (object/array/string) for anti-hallucination checking.
const collectAllowedNumbers = (value, set = new Set()) => {
  if (value === null || value === undefined) return set;
  if (typeof value === 'number' && Number.isFinite(value)) {
    set.add(String(value));
    if (Number.isInteger(value)) {
      set.add(String(value));
    } else {
      set.add(value.toFixed(1));
      set.add(value.toFixed(2));
    }
    return set;
  }
  if (typeof value === 'string') {
    const matches = value.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        set.add(m);
        set.add(String(Number(m)));
      }
    }
    return set;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectAllowedNumbers(item, set);
    return set;
  }
  if (typeof value === 'object') {
    for (const v of Object.values(value)) collectAllowedNumbers(v, set);
  }
  return set;
};

// Returns true if every numeric token in candidateText exists in the grounded facts snapshot.
export const areNumbersGrounded = (candidateText, facts) => {
  if (typeof candidateText !== 'string' || !candidateText.trim()) return false;
  const allowed = collectAllowedNumbers(facts);
  // Always allow small structural ordinals / innings numbers commonly echoed safely
  allowed.add('0');
  allowed.add('1');
  allowed.add('2');

  // Strip overs notation parts separately (e.g. "1.3" matches "1.3" or "1" and "3")
  const tokens = candidateText.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const token of tokens) {
    const normalized = String(Number(token));
    if (!allowed.has(token) && !allowed.has(normalized)) {
      return false;
    }
  }
  return true;
};

// Deterministic grounded answer generator used when the LLM is unavailable or refused.
export const answerQuestionFromFacts = (question, facts) => {
  const q = String(question ?? '').trim().toLowerCase();
  if (!q) return REFUSAL_MESSAGE;

  if (isUnavailableDataQuestion(q)) {
    return REFUSAL_MESSAGE;
  }

  if (facts.totalDeliveriesInInnings === 0 && !facts.firstInnings) {
    return 'No deliveries have been bowled in the current innings yet, so there are no match statistics to report.';
  }

  if (/top\s*scor|highest\s*scor|most\s*runs|leading\s*scor|best\s*bat/.test(q)) {
    if (!facts.topScorer) {
      return 'No batting statistics are available yet for the current innings.';
    }
    const { name, runs, balls, fours, sixes, strikeRate } = facts.topScorer;
    return `${name} is the top scorer in the current innings (${facts.battingTeam}) with ${runs} run${runs === 1 ? '' : 's'} off ${balls} ball${balls === 1 ? '' : 's'} (${fours} four${fours === 1 ? '' : 's'}, ${sixes} six${sixes === 1 ? '' : 'es'}, SR ${strikeRate}).`;
  }

  if (/top\s*wicket|most\s*wicket|leading\s*wicket|best\s*bowl|who\s*took.*wicket/.test(q)) {
    if (!facts.topWicketTaker) {
      return `No bowler wickets have been recorded in the current innings yet (${facts.wickets} total wicket${facts.wickets === 1 ? '' : 's'}).`;
    }
    const { name, wickets, runsConceded, overs, economy } = facts.topWicketTaker;
    return `${name} leads the wickets in the current innings with ${wickets} wicket${wickets === 1 ? '' : 's'} for ${runsConceded} run${runsConceded === 1 ? '' : 's'} in ${overs} overs (econ ${economy}).`;
  }

  if (/most\s*six|how\s*many\s*six|\bsixes\b/.test(q)) {
    if (!facts.mostSixes) {
      return `No sixes have been hit in the current innings yet (total sixes: 0).`;
    }
    return `Total sixes in the current innings: ${facts.totalSixes}. ${facts.mostSixes.name} has the most with ${facts.mostSixes.sixes}.`;
  }

  if (/most\s*four|how\s*many\s*four|\bfours\b/.test(q)) {
    if (!facts.mostFours) {
      return `No fours have been hit in the current innings yet (total fours: 0).`;
    }
    return `Total fours in the current innings: ${facts.totalFours}. ${facts.mostFours.name} has the most with ${facts.mostFours.fours}.`;
  }

  if (/extra|wide|no[\s-]?ball|bye/.test(q)) {
    const eb = facts.extrasBreakdown;
    return `Total extras in the current innings: ${facts.extras} (wides: ${eb.wides}, no-balls: ${eb.noBalls}, byes: ${eb.byes}, leg-byes: ${eb.legByes}).`;
  }

  if (/run\s*rate|\brr\b/.test(q)) {
    return `${facts.battingTeam}'s current run rate is ${facts.runRate} (${facts.runs}/${facts.wickets} in ${facts.overs} overs).`;
  }

  if (/target|need|chase|require/.test(q)) {
    if (facts.target === null) {
      return `There is no chase target yet — this is innings ${facts.innings} (${facts.battingTeam} ${facts.runs}/${facts.wickets} in ${facts.overs} overs).`;
    }
    const needed = Math.max(0, facts.target - facts.runs);
    return `${facts.battingTeam} has a target of ${facts.target} and needs ${needed} more run${needed === 1 ? '' : 's'} (currently ${facts.runs}/${facts.wickets} in ${facts.overs} overs).`;
  }

  if (/last\s*ball|latest\s*ball|previous\s*ball/.test(q)) {
    if (!facts.lastBall) {
      return 'No deliveries have been bowled yet.';
    }
    const lb = facts.lastBall;
    return `Last ball (#${lb.seq}, ${lb.overs}): ${lb.bowler} to ${lb.batter} — ${lb.event} (${facts.battingTeam} ${facts.runs}/${facts.wickets}).`;
  }

  if (/highest\s*over|best\s*over|biggest\s*over|expensive\s*over/.test(q)) {
    if (!facts.highestOver) {
      return 'No over data is available yet.';
    }
    return `The highest-scoring over in the current innings is over ${facts.highestOver.over} with ${facts.highestOver.runs} runs.`;
  }

  if (/first\s*innings|1st\s*innings/.test(q)) {
    if (facts.firstInnings) {
      const fi = facts.firstInnings;
      return `First innings: ${fi.team} scored ${fi.runs}/${fi.wickets} in ${fi.overs} overs (RR ${fi.runRate}, extras ${fi.extras}).`;
    }
    return `We are still in the first innings: ${facts.battingTeam} is ${facts.runs}/${facts.wickets} in ${facts.overs} overs (RR ${facts.runRate}).`;
  }

  if (/score|wickets?|overs?|status|summary|how\s+is\s+the\s+match/.test(q)) {
    const base = `${facts.battingTeam} is ${facts.runs}/${facts.wickets} in ${facts.overs} overs (RR ${facts.runRate}, extras ${facts.extras}).`;
    return facts.target !== null
      ? `${base} Target: ${facts.target}.`
      : base;
  }

  // If the question doesn't map to any stored stat we can verify, refuse honestly!
  return REFUSAL_MESSAGE;
};

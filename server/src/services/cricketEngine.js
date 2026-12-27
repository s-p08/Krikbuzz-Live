// Pure cricket rules, scoring, state transitions, and delivery generation.
// Intentionally free of Express, Mongoose, or any I/O so it can be unit tested directly.

export const LEGAL_BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;

export const EXTRA_TYPES = Object.freeze({
  WIDE: 'wide',
  NO_BALL: 'noball',
  BYE: 'bye',
  LEG_BYE: 'legbye',
});

const DEFAULT_ROSTERS = Object.freeze({
  IND: [
    'R. Sharma',
    'Y. Jaiswal',
    'V. Kohli',
    'S. Yadav',
    'R. Pant',
    'H. Pandya',
    'R. Jadeja',
    'A. Patel',
    'J. Bumrah',
    'M. Siraj',
    'A. Singh',
  ],
  AUS: [
    'T. Head',
    'D. Warner',
    'M. Marsh',
    'G. Maxwell',
    'M. Stoinis',
    'T. David',
    'M. Wade',
    'P. Cummins',
    'M. Starc',
    'A. Zampa',
    'J. Hazlewood',
  ],
});

const BOWLING_ORDER = Object.freeze({
  IND: ['J. Bumrah', 'M. Siraj', 'A. Singh', 'H. Pandya', 'R. Jadeja', 'A. Patel'],
  AUS: ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'G. Maxwell', 'M. Stoinis'],
});

export const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

export const isLegalExtraType = (extraType) =>
  extraType === null ||
  extraType === undefined ||
  extraType === EXTRA_TYPES.BYE ||
  extraType === EXTRA_TYPES.LEG_BYE;

export const formatOvers = (legalBalls) => {
  if (!Number.isInteger(legalBalls) || legalBalls < 0) {
    throw new Error(`legalBalls must be a non-negative integer, got ${legalBalls}`);
  }
  const completedOvers = Math.floor(legalBalls / LEGAL_BALLS_PER_OVER);
  const ballsInOver = legalBalls % LEGAL_BALLS_PER_OVER;
  return `${completedOvers}.${ballsInOver}`;
};

export const calculateRunRate = (runs, legalBalls) => {
  if (runs < 0 || !Number.isInteger(legalBalls) || legalBalls < 0) {
    throw new Error(`Invalid inputs for calculateRunRate: runs=${runs}, legalBalls=${legalBalls}`);
  }
  if (legalBalls === 0) {
    return 0;
  }
  return round2((runs * LEGAL_BALLS_PER_OVER) / legalBalls);
};

export const createEmptyExtrasBreakdown = () => ({
  wides: 0,
  noBalls: 0,
  byes: 0,
  legByes: 0,
});

export const createEmptyInningsState = ({
  innings = 1,
  battingTeam = 'IND',
  bowlingTeam = 'AUS',
  target = null,
} = {}) => ({
  innings,
  battingTeam,
  bowlingTeam,
  runs: 0,
  wickets: 0,
  extras: 0,
  extrasBreakdown: createEmptyExtrasBreakdown(),
  legalBalls: 0,
  overs: '0.0',
  runRate: 0,
  target,
  battingStats: {},
  bowlingStats: {},
});

const normalizeDelivery = (delivery) => {
  const extraType = delivery.extraType ?? null;
  if (
    extraType !== null &&
    !Object.values(EXTRA_TYPES).includes(extraType)
  ) {
    throw new Error(`Invalid extraType: "${extraType}"`);
  }

  const batRuns = delivery.batRuns ?? 0;
  const rawExtraRuns = delivery.extraRuns ?? 0;
  if (!Number.isInteger(batRuns) || batRuns < 0) {
    throw new Error(`batRuns must be a non-negative integer, got ${batRuns}`);
  }
  if (!Number.isInteger(rawExtraRuns) || rawExtraRuns < 0) {
    throw new Error(`extraRuns must be a non-negative integer, got ${rawExtraRuns}`);
  }

  // Enforce standard minimum penalty runs for wides and no-balls
  let extraRuns = rawExtraRuns;
  if (
    (extraType === EXTRA_TYPES.WIDE || extraType === EXTRA_TYPES.NO_BALL) &&
    extraRuns < 1
  ) {
    extraRuns = 1;
  }

  const isLegal = isLegalExtraType(extraType);
  const totalRuns = batRuns + extraRuns;
  const isWicket = Boolean(delivery.isWicket);

  return {
    batter: delivery.batter ?? 'Batter',
    bowler: delivery.bowler ?? 'Bowler',
    batRuns,
    extraRuns,
    totalRuns,
    extraType,
    isLegal,
    isWicket,
    wicketType: isWicket ? (delivery.wicketType ?? 'caught') : null,
    dismissedBatter: isWicket ? (delivery.dismissedBatter ?? delivery.batter ?? 'Batter') : null,
  };
};

const formatBallEvent = (normalized) => {
  if (normalized.isWicket) {
    if (normalized.extraType === EXTRA_TYPES.WIDE) return `W+Wd`;
    if (normalized.extraType === EXTRA_TYPES.NO_BALL) return `W+Nb`;
    return 'W';
  }
  if (normalized.extraType === EXTRA_TYPES.WIDE) {
    return normalized.extraRuns > 1 ? `${normalized.extraRuns}Wd` : 'Wd';
  }
  if (normalized.extraType === EXTRA_TYPES.NO_BALL) {
    return normalized.batRuns > 0 ? `${normalized.totalRuns}Nb` : 'Nb';
  }
  if (normalized.extraType === EXTRA_TYPES.BYE) {
    return `${normalized.extraRuns}B`;
  }
  if (normalized.extraType === EXTRA_TYPES.LEG_BYE) {
    return `${normalized.extraRuns}Lb`;
  }
  return String(normalized.batRuns);
};

export const applyDeliveryToInnings = (inningsState, rawDelivery) => {
  const delivery = normalizeDelivery(rawDelivery);

  const prevLegalBalls = inningsState.legalBalls;
  const currentOverNumber = Math.floor(prevLegalBalls / LEGAL_BALLS_PER_OVER) + 1;
  const legalBallsAfter = delivery.isLegal ? prevLegalBalls + 1 : prevLegalBalls;
  const ballInOver = delivery.isLegal
    ? (prevLegalBalls % LEGAL_BALLS_PER_OVER) + 1
    : prevLegalBalls % LEGAL_BALLS_PER_OVER;

  const runsAfter = inningsState.runs + delivery.totalRuns;
  const wicketsAfter = Math.min(
    MAX_WICKETS,
    inningsState.wickets + (delivery.isWicket ? 1 : 0)
  );
  const extrasAfter = inningsState.extras + delivery.extraRuns;

  const extrasBreakdown = { ...inningsState.extrasBreakdown };
  if (delivery.extraType === EXTRA_TYPES.WIDE) extrasBreakdown.wides += delivery.extraRuns;
  if (delivery.extraType === EXTRA_TYPES.NO_BALL) extrasBreakdown.noBalls += delivery.extraRuns;
  if (delivery.extraType === EXTRA_TYPES.BYE) extrasBreakdown.byes += delivery.extraRuns;
  if (delivery.extraType === EXTRA_TYPES.LEG_BYE) extrasBreakdown.legByes += delivery.extraRuns;

  const oversAfter = formatOvers(legalBallsAfter);
  const runRateAfter = calculateRunRate(runsAfter, legalBallsAfter);
  const overCompleted =
    delivery.isLegal && legalBallsAfter > 0 && legalBallsAfter % LEGAL_BALLS_PER_OVER === 0;

  // Update per-batter stats (wides do not count as balls faced)
  const battingStats = { ...(inningsState.battingStats ?? {}) };
  const prevBatter = battingStats[delivery.batter] ?? {
    name: delivery.batter,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
  };
  battingStats[delivery.batter] = {
    ...prevBatter,
    runs: prevBatter.runs + delivery.batRuns,
    balls:
      prevBatter.balls + (delivery.extraType === EXTRA_TYPES.WIDE ? 0 : 1),
    fours: prevBatter.fours + (delivery.batRuns === 4 ? 1 : 0),
    sixes: prevBatter.sixes + (delivery.batRuns === 6 ? 1 : 0),
    out:
      prevBatter.out ||
      (delivery.isWicket && delivery.dismissedBatter === delivery.batter),
  };

  // Update per-bowler stats (byes/leg-byes don't count as bowler-conceded runs; run-out not bowler wicket)
  const bowlingStats = { ...(inningsState.bowlingStats ?? {}) };
  const prevBowler = bowlingStats[delivery.bowler] ?? {
    name: delivery.bowler,
    legalBalls: 0,
    runsConceded: 0,
    wickets: 0,
  };
  const bowlerRuns =
    delivery.extraType === EXTRA_TYPES.BYE || delivery.extraType === EXTRA_TYPES.LEG_BYE
      ? 0
      : delivery.totalRuns;
  const bowlerWicket =
    delivery.isWicket && delivery.wicketType !== 'run out' ? 1 : 0;

  bowlingStats[delivery.bowler] = {
    ...prevBowler,
    legalBalls: prevBowler.legalBalls + (delivery.isLegal ? 1 : 0),
    runsConceded: prevBowler.runsConceded + bowlerRuns,
    wickets: prevBowler.wickets + bowlerWicket,
  };

  const nextInningsState = {
    ...inningsState,
    runs: runsAfter,
    wickets: wicketsAfter,
    extras: extrasAfter,
    extrasBreakdown,
    legalBalls: legalBallsAfter,
    overs: oversAfter,
    runRate: runRateAfter,
    battingStats,
    bowlingStats,
  };

  const ballComputed = {
    ...delivery,
    event: formatBallEvent(delivery),
    innings: inningsState.innings,
    over: currentOverNumber,
    ballInOver,
    overs: oversAfter,
    overCompleted,
    scoreSnapshot: {
      runs: runsAfter,
      wickets: wicketsAfter,
      extras: extrasAfter,
      legalBalls: legalBallsAfter,
      overs: oversAfter,
      runRate: runRateAfter,
    },
  };

  return {
    nextInningsState,
    ballComputed,
    overCompleted,
  };
};

export const recomputeInningsFromBalls = (balls, meta = {}) => {
  let state = createEmptyInningsState(meta);
  for (const ball of balls) {
    const { nextInningsState } = applyDeliveryToInnings(state, ball);
    state = nextInningsState;
  }
  return state;
};

export const createInitialMatchState = ({
  id = 'demo',
  title = 'India vs Australia — Live Demo',
  homeTeam = 'IND',
  awayTeam = 'AUS',
  oversPerInnings = 5,
  cycle = 1,
  lastSeq = 0,
} = {}) => {
  const battingTeam = homeTeam;
  const bowlingTeam = awayTeam;
  return {
    id,
    title,
    status: 'live',
    cycle,
    oversPerInnings,
    teams: { home: homeTeam, away: awayTeam },
    innings: 1,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    extras: 0,
    extrasBreakdown: createEmptyExtrasBreakdown(),
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    target: null,
    firstInnings: null,
    lastSeq,
    lastResult: null,
    pendingTransition: null, // null | 'innings2' | 'newCycle'
    battingStats: {},
    bowlingStats: {},
    currentBatters: {
      strikerIdx: 0,
      nonStrikerIdx: 1,
      nextBatterIdx: 2,
    },
  };
};

const toInningsState = (matchState) => ({
  innings: matchState.innings,
  battingTeam: matchState.battingTeam,
  bowlingTeam: matchState.bowlingTeam,
  runs: matchState.runs,
  wickets: matchState.wickets,
  extras: matchState.extras,
  extrasBreakdown: { ...matchState.extrasBreakdown },
  legalBalls: matchState.legalBalls,
  overs: matchState.overs,
  runRate: matchState.runRate,
  target: matchState.target,
  battingStats: { ...(matchState.battingStats ?? {}) },
  bowlingStats: { ...(matchState.bowlingStats ?? {}) },
});

const getTeamRoster = (team) =>
  DEFAULT_ROSTERS[team] ?? Array.from({ length: 11 }, (_, i) => `${team} Player ${i + 1}`);

const getBowlerForOver = (bowlingTeam, overIndex) => {
  const bowlers = BOWLING_ORDER[bowlingTeam] ?? getTeamRoster(bowlingTeam).slice(-5);
  return bowlers[overIndex % bowlers.length];
};

const transitionIfPending = (matchState) => {
  if (matchState.pendingTransition === 'innings2') {
    const firstInningsSummary = {
      team: matchState.battingTeam,
      runs: matchState.runs,
      wickets: matchState.wickets,
      extras: matchState.extras,
      legalBalls: matchState.legalBalls,
      overs: matchState.overs,
      runRate: matchState.runRate,
    };
    const nextBattingTeam = matchState.bowlingTeam;
    const nextBowlingTeam = matchState.battingTeam;
    const freshInnings = createEmptyInningsState({
      innings: 2,
      battingTeam: nextBattingTeam,
      bowlingTeam: nextBowlingTeam,
      target: matchState.runs + 1,
    });
    return {
      ...matchState,
      ...freshInnings,
      firstInnings: firstInningsSummary,
      lastResult: null,
      pendingTransition: null,
      currentBatters: { strikerIdx: 0, nonStrikerIdx: 1, nextBatterIdx: 2 },
    };
  }

  if (matchState.pendingTransition === 'newCycle') {
    // Alternate who bats first each cycle while strictly preserving lastSeq!
    const nextCycle = matchState.cycle + 1;
    const homeBatsFirst = nextCycle % 2 === 1;
    const battingTeam = homeBatsFirst ? matchState.teams.home : matchState.teams.away;
    const bowlingTeam = homeBatsFirst ? matchState.teams.away : matchState.teams.home;
    const freshInnings = createEmptyInningsState({
      innings: 1,
      battingTeam,
      bowlingTeam,
      target: null,
    });
    return {
      ...matchState,
      ...freshInnings,
      cycle: nextCycle,
      status: 'live',
      firstInnings: null,
      pendingTransition: null,
      currentBatters: { strikerIdx: 0, nonStrikerIdx: 1, nextBatterIdx: 2 },
    };
  }

  return matchState;
};

export const buildMatchResult = (matchState) => {
  const { target, battingTeam, bowlingTeam, runs, wickets } = matchState;
  if (target !== null && runs >= target) {
    const wicketsLeft = MAX_WICKETS - wickets;
    return `${battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
  }
  if (target !== null && runs === target - 1) {
    return 'Match tied';
  }
  const runsMargin = target !== null ? target - 1 - runs : 0;
  return `${bowlingTeam} won by ${runsMargin} run${runsMargin === 1 ? '' : 's'}`;
};

export const applyDeliveryToMatch = (rawMatchState, rawDelivery) => {
  const workingState = transitionIfPending(rawMatchState);
  const nextSeq = workingState.lastSeq + 1;

  const roster = getTeamRoster(workingState.battingTeam);
  const batterPos = workingState.currentBatters ?? {
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
  };
  const strikerName = rawDelivery.batter ?? roster[batterPos.strikerIdx % roster.length];
  const overIndex = Math.floor(workingState.legalBalls / LEGAL_BALLS_PER_OVER);
  const bowlerName = rawDelivery.bowler ?? getBowlerForOver(workingState.bowlingTeam, overIndex);

  const { nextInningsState, ballComputed, overCompleted } = applyDeliveryToInnings(
    toInningsState(workingState),
    {
      ...rawDelivery,
      batter: strikerName,
      bowler: bowlerName,
    }
  );

  // Rotate strike and bring in new batter on wicket
  let { strikerIdx, nonStrikerIdx, nextBatterIdx } = batterPos;
  if (ballComputed.isWicket) {
    strikerIdx = nextBatterIdx;
    nextBatterIdx = Math.min(roster.length - 1, nextBatterIdx + 1);
  } else if (ballComputed.batRuns % 2 === 1) {
    [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
  } else if (
    (ballComputed.extraType === EXTRA_TYPES.BYE ||
      ballComputed.extraType === EXTRA_TYPES.LEG_BYE) &&
    ballComputed.extraRuns % 2 === 1
  ) {
    [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
  }

  if (overCompleted) {
    [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
  }

  const maxLegalBalls = workingState.oversPerInnings * LEGAL_BALLS_PER_OVER;
  const allOut = nextInningsState.wickets >= MAX_WICKETS;
  const oversComplete = nextInningsState.legalBalls >= maxLegalBalls;
  const targetChased =
    nextInningsState.target !== null && nextInningsState.runs >= nextInningsState.target;

  const inningsCompleted = allOut || oversComplete || targetChased;
  const matchCompleted = workingState.innings === 2 && inningsCompleted;

  let pendingTransition = null;
  let lastResult = workingState.lastResult;
  if (matchCompleted) {
    pendingTransition = 'newCycle';
    lastResult = buildMatchResult(nextInningsState);
  } else if (inningsCompleted && workingState.innings === 1) {
    pendingTransition = 'innings2';
  }

  const nextMatchState = {
    ...workingState,
    ...nextInningsState,
    status: 'live',
    lastSeq: nextSeq,
    lastResult,
    pendingTransition,
    currentBatters: { strikerIdx, nonStrikerIdx, nextBatterIdx },
  };

  const ball = {
    matchId: workingState.id,
    seq: nextSeq,
    cycle: workingState.cycle,
    battingTeam: workingState.battingTeam,
    bowlingTeam: workingState.bowlingTeam,
    ...ballComputed,
    inningsCompleted,
    matchCompleted,
    commentary: null,
    timestamp: new Date().toISOString(),
  };

  return {
    nextMatchState,
    ball,
    overCompleted,
    inningsCompleted,
    matchCompleted,
  };
};

// Weighted realistic delivery generator; pass a custom rng (() => [0,1)) for deterministic tests.
export const generateRandomDelivery = (matchState, rng = Math.random) => {
  const workingState = transitionIfPending(matchState);
  const roster = getTeamRoster(workingState.battingTeam);
  const batterPos = workingState.currentBatters ?? { strikerIdx: 0 };
  const batter = roster[batterPos.strikerIdx % roster.length];
  const overIndex = Math.floor(workingState.legalBalls / LEGAL_BALLS_PER_OVER);
  const bowler = getBowlerForOver(workingState.bowlingTeam, overIndex);

  const roll = rng();

  // ~6% wide, ~3% no-ball, ~2% bye, ~2% leg-bye, ~6% wicket, rest scoring/dot balls
  if (roll < 0.06) {
    return {
      batter,
      bowler,
      batRuns: 0,
      extraRuns: rng() < 0.15 ? 2 : 1,
      extraType: EXTRA_TYPES.WIDE,
      isWicket: false,
    };
  }
  if (roll < 0.09) {
    const nbBatRoll = rng();
    const batRuns = nbBatRoll < 0.35 ? 0 : nbBatRoll < 0.65 ? 1 : nbBatRoll < 0.85 ? 4 : 6;
    return {
      batter,
      bowler,
      batRuns,
      extraRuns: 1,
      extraType: EXTRA_TYPES.NO_BALL,
      isWicket: false,
    };
  }
  if (roll < 0.11) {
    return {
      batter,
      bowler,
      batRuns: 0,
      extraRuns: rng() < 0.75 ? 1 : 2,
      extraType: EXTRA_TYPES.BYE,
      isWicket: false,
    };
  }
  if (roll < 0.13) {
    return {
      batter,
      bowler,
      batRuns: 0,
      extraRuns: rng() < 0.8 ? 1 : 2,
      extraType: EXTRA_TYPES.LEG_BYE,
      isWicket: false,
    };
  }
  if (roll < 0.19) {
    const wicketTypes = ['caught', 'bowled', 'lbw', 'run out'];
    const wicketType = wicketTypes[Math.floor(rng() * wicketTypes.length)];
    return {
      batter,
      bowler,
      batRuns: 0,
      extraRuns: 0,
      extraType: null,
      isWicket: true,
      wicketType,
      dismissedBatter: batter,
    };
  }

  // Legal scoring / dot distribution (exciting T5/T20 pace)
  const runRoll = rng();
  let batRuns = 0;
  if (runRoll < 0.28) batRuns = 0;
  else if (runRoll < 0.62) batRuns = 1;
  else if (runRoll < 0.75) batRuns = 2;
  else if (runRoll < 0.78) batRuns = 3;
  else if (runRoll < 0.91) batRuns = 4;
  else batRuns = 6;

  return {
    batter,
    bowler,
    batRuns,
    extraRuns: 0,
    extraType: null,
    isWicket: false,
  };
};

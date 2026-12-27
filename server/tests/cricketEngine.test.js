import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EXTRA_TYPES,
  applyDeliveryToInnings,
  applyDeliveryToMatch,
  calculateRunRate,
  createEmptyInningsState,
  createInitialMatchState,
  formatOvers,
  recomputeInningsFromBalls,
} from '../src/services/cricketEngine.js';

describe('cricketEngine — legal deliveries & overs', () => {
  it('formats overs strictly from legal ball count', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(13), '2.1');
    assert.equal(formatOvers(30), '5.0');
  });

  it('tracks runs, boundaries, batter balls, bowler stats and overs for legal balls', () => {
    let state = createEmptyInningsState({ battingTeam: 'IND', bowlingTeam: 'AUS' });
    const deliveries = [
      { batter: 'R. Sharma', bowler: 'M. Starc', batRuns: 0 },
      { batter: 'R. Sharma', bowler: 'M. Starc', batRuns: 4 },
      { batter: 'R. Sharma', bowler: 'M. Starc', batRuns: 6 },
      { batter: 'R. Sharma', bowler: 'M. Starc', batRuns: 1 },
    ];

    for (const d of deliveries) {
      const result = applyDeliveryToInnings(state, d);
      assert.equal(result.ballComputed.isLegal, true);
      assert.equal(result.ballComputed.extraRuns, 0);
      state = result.nextInningsState;
    }

    assert.equal(state.runs, 11);
    assert.equal(state.extras, 0);
    assert.equal(state.wickets, 0);
    assert.equal(state.legalBalls, 4);
    assert.equal(state.overs, '0.4');
    assert.equal(state.runRate, 16.5);
    assert.deepEqual(state.battingStats['R. Sharma'], {
      name: 'R. Sharma',
      runs: 11,
      balls: 4,
      fours: 1,
      sixes: 1,
      out: false,
    });
    assert.deepEqual(state.bowlingStats['M. Starc'], {
      name: 'M. Starc',
      legalBalls: 4,
      runsConceded: 11,
      wickets: 0,
    });
  });
});

describe('cricketEngine — extras', () => {
  it('does not count wides or no-balls as legal deliveries', () => {
    let state = createEmptyInningsState();

    // Wide (default 1 extra run)
    let res = applyDeliveryToInnings(state, {
      batter: 'A',
      bowler: 'B',
      extraType: EXTRA_TYPES.WIDE,
      extraRuns: 1,
    });
    state = res.nextInningsState;
    assert.equal(res.ballComputed.isLegal, false);
    assert.equal(res.ballComputed.totalRuns, 1);
    assert.equal(res.ballComputed.event, 'Wd');
    assert.equal(state.legalBalls, 0);
    assert.equal(state.overs, '0.0');
    assert.equal(state.runs, 1);
    assert.equal(state.extras, 1);
    assert.equal(state.extrasBreakdown.wides, 1);
    assert.equal(state.battingStats.A.balls, 0); // wide is not a ball faced
    assert.equal(state.bowlingStats.B.legalBalls, 0);
    assert.equal(state.bowlingStats.B.runsConceded, 1);

    // Wide with 2 runs
    res = applyDeliveryToInnings(state, {
      batter: 'A',
      bowler: 'B',
      extraType: EXTRA_TYPES.WIDE,
      extraRuns: 2,
    });
    state = res.nextInningsState;
    assert.equal(res.ballComputed.event, '2Wd');
    assert.equal(state.runs, 3);
    assert.equal(state.extras, 3);
    assert.equal(state.extrasBreakdown.wides, 3);
    assert.equal(state.legalBalls, 0);

    // No-ball with boundary off the bat (4 + 1 = 5 total, still illegal!)
    res = applyDeliveryToInnings(state, {
      batter: 'A',
      bowler: 'B',
      extraType: EXTRA_TYPES.NO_BALL,
      batRuns: 4,
      extraRuns: 1,
    });
    state = res.nextInningsState;
    assert.equal(res.ballComputed.isLegal, false);
    assert.equal(res.ballComputed.totalRuns, 5);
    assert.equal(res.ballComputed.event, '5Nb');
    assert.equal(state.legalBalls, 0);
    assert.equal(state.overs, '0.0');
    assert.equal(state.runs, 8);
    assert.equal(state.extras, 4);
    assert.equal(state.extrasBreakdown.noBalls, 1);
    assert.equal(state.battingStats.A.runs, 4);
    assert.equal(state.battingStats.A.balls, 1); // no-ball counts as ball faced
    assert.equal(state.battingStats.A.fours, 1);
    assert.equal(state.bowlingStats.B.runsConceded, 8);
    assert.equal(state.bowlingStats.B.legalBalls, 0);
  });

  it('enforces minimum 1 extra run when wide or no-ball omits extraRuns', () => {
    const state = createEmptyInningsState();
    const wideRes = applyDeliveryToInnings(state, {
      extraType: EXTRA_TYPES.WIDE,
      extraRuns: 0,
    });
    assert.equal(wideRes.nextInningsState.runs, 1);
    assert.equal(wideRes.nextInningsState.extras, 1);

    const nbRes = applyDeliveryToInnings(state, {
      extraType: EXTRA_TYPES.NO_BALL,
      extraRuns: 0,
      batRuns: 2,
    });
    assert.equal(nbRes.nextInningsState.runs, 3);
    assert.equal(nbRes.nextInningsState.extras, 1);
    assert.equal(nbRes.nextInningsState.legalBalls, 0);
  });

  it('counts byes and leg-byes as legal deliveries and excludes them from bowler runs', () => {
    let state = createEmptyInningsState();

    state = applyDeliveryToInnings(state, {
      batter: 'A',
      bowler: 'B',
      extraType: EXTRA_TYPES.BYE,
      extraRuns: 2,
    }).nextInningsState;

    state = applyDeliveryToInnings(state, {
      batter: 'A',
      bowler: 'B',
      extraType: EXTRA_TYPES.LEG_BYE,
      extraRuns: 1,
    }).nextInningsState;

    assert.equal(state.runs, 3);
    assert.equal(state.extras, 3);
    assert.equal(state.extrasBreakdown.byes, 2);
    assert.equal(state.extrasBreakdown.legByes, 1);
    assert.equal(state.legalBalls, 2);
    assert.equal(state.overs, '0.2');
    assert.equal(state.battingStats.A.runs, 0);
    assert.equal(state.bowlingStats.B.runsConceded, 0);
    assert.equal(state.bowlingStats.B.legalBalls, 2);
  });
});

describe('cricketEngine — wickets', () => {
  it('increments wickets, credits bowler on bowled/caught/lbw, not on run out', () => {
    let state = createEmptyInningsState();

    state = applyDeliveryToInnings(state, {
      batter: 'A',
      bowler: 'B',
      isWicket: true,
      wicketType: 'bowled',
    }).nextInningsState;

    state = applyDeliveryToInnings(state, {
      batter: 'C',
      bowler: 'B',
      isWicket: true,
      wicketType: 'run out',
    }).nextInningsState;

    assert.equal(state.wickets, 2);
    assert.equal(state.legalBalls, 2);
    assert.equal(state.battingStats.A.out, true);
    assert.equal(state.battingStats.C.out, true);
    assert.equal(state.bowlingStats.B.wickets, 1);
  });

  it('handles wicket on a wide without incrementing legalBalls', () => {
    const state = createEmptyInningsState();
    const res = applyDeliveryToInnings(state, {
      batter: 'A',
      bowler: 'B',
      extraType: EXTRA_TYPES.WIDE,
      extraRuns: 1,
      isWicket: true,
      wicketType: 'stumped',
    });

    assert.equal(res.ballComputed.event, 'W+Wd');
    assert.equal(res.nextInningsState.wickets, 1);
    assert.equal(res.nextInningsState.runs, 1);
    assert.equal(res.nextInningsState.legalBalls, 0);
    assert.equal(res.nextInningsState.overs, '0.0');
  });

  it('caps wickets at 10 (all out)', () => {
    let state = createEmptyInningsState();
    for (let i = 0; i < 12; i += 1) {
      state = applyDeliveryToInnings(state, {
        batter: `P${i}`,
        bowler: 'B',
        isWicket: true,
      }).nextInningsState;
    }
    assert.equal(state.wickets, 10);
  });
});

describe('cricketEngine — over completion & run rate', () => {
  it('completes over strictly on the 6th legal ball despite extras', () => {
    let state = createEmptyInningsState();
    const sequence = [
      { batRuns: 1 },                                        // 0.1
      { extraType: EXTRA_TYPES.WIDE, extraRuns: 1 },         // still 0.1
      { batRuns: 0 },                                        // 0.2
      { extraType: EXTRA_TYPES.NO_BALL, batRuns: 1, extraRuns: 1 }, // still 0.2
      { batRuns: 2 },                                        // 0.3
      { extraType: EXTRA_TYPES.LEG_BYE, extraRuns: 1 },      // 0.4
      { batRuns: 4 },                                        // 0.5
      { extraType: EXTRA_TYPES.WIDE, extraRuns: 1 },         // still 0.5
      { batRuns: 0 },                                        // 1.0 -> over completed!
    ];

    const completedFlags = [];
    for (const d of sequence) {
      const res = applyDeliveryToInnings(state, d);
      completedFlags.push(res.overCompleted);
      state = res.nextInningsState;
    }

    assert.deepEqual(completedFlags, [
      false, false, false, false, false, false, false, false, true,
    ]);
    assert.equal(state.legalBalls, 6);
    assert.equal(state.overs, '1.0');
    assert.equal(state.runs, 12); // 1 + 1 + 0 + 2 + 2 + 1 + 4 + 1 + 0
    assert.equal(state.extras, 4);
    assert.equal(state.runRate, 12);

    // Next ball starts over 2
    const next = applyDeliveryToInnings(state, { batRuns: 6 });
    assert.equal(next.ballComputed.over, 2);
    assert.equal(next.ballComputed.ballInOver, 1);
    assert.equal(next.nextInningsState.overs, '1.1');

    // Replay matches incremental state exactly
    const replayed = recomputeInningsFromBalls([...sequence, { batRuns: 6 }]);
    assert.equal(replayed.runs, next.nextInningsState.runs);
    assert.equal(replayed.extras, next.nextInningsState.extras);
    assert.equal(replayed.legalBalls, next.nextInningsState.legalBalls);
    assert.equal(replayed.overs, next.nextInningsState.overs);
    assert.equal(replayed.runRate, next.nextInningsState.runRate);
  });

  it('calculates run rate safely from legal balls only', () => {
    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(5, 0), 0); // only extras bowled, no divide-by-zero
    assert.equal(calculateRunRate(9, 3), 18); // 9 runs in 0.5 overs
    assert.equal(calculateRunRate(7, 6), 7);
    assert.equal(calculateRunRate(10, 9), 6.67); // 10 runs in 1.5 overs rounded to 2dp
  });
});

describe('cricketEngine — innings switch, chase & indefinite looping', () => {
  it('transitions innings 1 -> innings 2 -> new cycle with continuous seq', () => {
    let match = createInitialMatchState({
      id: 'demo',
      oversPerInnings: 1,
      homeTeam: 'IND',
      awayTeam: 'AUS',
    });

    const seqs = [];
    const cycles = [];

    // Cycle 1, Innings 1: 6 balls of 2 runs => IND 12/0 in 1.0
    for (let i = 0; i < 6; i += 1) {
      const res = applyDeliveryToMatch(match, { batRuns: 2 });
      seqs.push(res.ball.seq);
      cycles.push(res.ball.cycle);
      match = res.nextMatchState;
      if (i < 5) {
        assert.equal(res.inningsCompleted, false);
      } else {
        assert.equal(res.inningsCompleted, true);
        assert.equal(res.matchCompleted, false);
        assert.equal(res.ball.scoreSnapshot.runs, 12);
        assert.equal(res.ball.scoreSnapshot.overs, '1.0');
      }
    }

    // Cycle 1, Innings 2: target is 13; 2 sixes + 1 single => AUS wins on ball 3!
    let res = applyDeliveryToMatch(match, { batRuns: 6 });
    seqs.push(res.ball.seq);
    cycles.push(res.ball.cycle);
    match = res.nextMatchState;
    assert.equal(match.innings, 2);
    assert.equal(match.battingTeam, 'AUS');
    assert.equal(match.target, 13);
    assert.equal(match.firstInnings.runs, 12);

    res = applyDeliveryToMatch(match, { batRuns: 6 });
    seqs.push(res.ball.seq);
    cycles.push(res.ball.cycle);
    match = res.nextMatchState;
    assert.equal(res.matchCompleted, false);

    res = applyDeliveryToMatch(match, { batRuns: 1 });
    seqs.push(res.ball.seq);
    cycles.push(res.ball.cycle);
    match = res.nextMatchState;
    assert.equal(res.inningsCompleted, true);
    assert.equal(res.matchCompleted, true);
    assert.equal(match.lastResult, 'AUS won by 10 wickets');
    assert.equal(res.ball.scoreSnapshot.runs, 13);
    assert.equal(res.ball.scoreSnapshot.overs, '0.3');

    // Next delivery rolls into Cycle 2 with teams swapped and seq strictly incremented!
    res = applyDeliveryToMatch(match, { batRuns: 4 });
    seqs.push(res.ball.seq);
    cycles.push(res.ball.cycle);
    match = res.nextMatchState;
    assert.equal(match.cycle, 2);
    assert.equal(match.innings, 1);
    assert.equal(match.battingTeam, 'AUS');
    assert.equal(match.bowlingTeam, 'IND');
    assert.equal(match.runs, 4);
    assert.equal(match.legalBalls, 1);
    assert.equal(match.target, null);

    // Every seq across innings & cycle rollover must be strictly 1..10 with no reset
    assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(cycles, [1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);
  });

  it('detects tied matches accurately', () => {
    let match = createInitialMatchState({ id: 'demo', oversPerInnings: 1 });
    for (let i = 0; i < 6; i += 1) {
      match = applyDeliveryToMatch(match, { batRuns: 1 }).nextMatchState;
    }
    for (let i = 0; i < 6; i += 1) {
      const res = applyDeliveryToMatch(match, { batRuns: 1 });
      match = res.nextMatchState;
      if (i === 5) {
        assert.equal(res.matchCompleted, true);
        assert.equal(match.lastResult, 'Match tied');
      }
    }
  });
});

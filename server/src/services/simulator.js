import {
  applyDeliveryToMatch,
  createInitialMatchState,
  generateRandomDelivery,
} from './cricketEngine.js';

export const DEMO_MATCH_ID = 'demo';

export class MatchSimulator {
  constructor({
    repository,
    matchId = DEMO_MATCH_ID,
    intervalMs = 2500,
    oversPerInnings = 5,
    rng = Math.random,
    logger = console,
  }) {
    this.repository = repository;
    this.matchId = matchId;
    this.intervalMs = intervalMs;
    this.oversPerInnings = oversPerInnings;
    this.rng = rng;
    this.logger = logger;

    this.timer = null;
    this.running = false;
    this.tickQueue = Promise.resolve();
    this.matchState = null;
    this.listeners = new Set();
  }

  onBall(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async init() {
    const initial = createInitialMatchState({
      id: this.matchId,
      title: 'India vs Australia — Live Demo',
      homeTeam: 'IND',
      awayTeam: 'AUS',
      oversPerInnings: this.oversPerInnings,
    });

    const match = await this.repository.getOrCreateMatch(initial);

    // Reconcile lastSeq from persisted balls in case of an abrupt restart
    const latestBall = await this.repository.getLatestBall(this.matchId);
    const reconciledSeq = Math.max(match.lastSeq ?? 0, latestBall?.seq ?? 0);
    this.matchState = {
      ...match,
      lastSeq: reconciledSeq,
    };

    return this.matchState;
  }

  tick() {
    // Serialize concurrent timer + admin ticks so neither skips a ball nor collides on seq
    const run = async () => {
      if (!this.matchState) {
        await this.init();
      }

      const delivery = generateRandomDelivery(this.matchState, this.rng);
      const { nextMatchState, ball } = applyDeliveryToMatch(
        this.matchState,
        delivery
      );

      const { ball: savedBall, match: savedMatch } =
        await this.repository.saveBallAndUpdateMatch(ball, nextMatchState);

      this.matchState = savedMatch;

      for (const listener of this.listeners) {
        try {
          listener(savedBall, savedMatch);
        } catch (err) {
          this.logger.error('[simulator] Listener error:', err);
        }
      }

      return { ball: savedBall, match: savedMatch };
    };

    const nextPromise = this.tickQueue.then(run, run);
    this.tickQueue = nextPromise.catch(() => {});
    return nextPromise;
  }

  scheduleNext(delayMs) {
    if (!this.running) return;
    this.timer = setTimeout(async () => {
      const startedAt = Date.now();
      try {
        await Promise.race([
          this.tick(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Simulator tick timed out after 10000ms')), 10_000)
          ),
        ]);
      } catch (err) {
        this.logger.error(
          `[simulator] Failed to generate ball for "${this.matchId}":`,
          err.message
        );
        // Reconcile state from DB on duplicate seq or transient DB error
        try {
          await this.init();
        } catch {
          // Will retry on next scheduled tick
        }
      } finally {
        const elapsed = Date.now() - startedAt;
        const nextDelay = Math.max(100, this.intervalMs - elapsed);
        this.scheduleNext(nextDelay);
      }
    }, delayMs);
  }

  async start() {
    if (this.running) return;
    await this.init();
    this.running = true;

    if (this.intervalMs > 3000) {
      this.logger.warn(
        `[simulator] intervalMs (${this.intervalMs}ms) exceeds the 3000ms requirement.`
      );
    }

    this.logger.log(
      `[simulator] Always-live match "${this.matchId}" running every ${this.intervalMs}ms (repo: ${this.repository.type}, next seq: ${(this.matchState.lastSeq ?? 0) + 1})`
    );

    // Emit the first ball right away if no balls exist yet so clients see live data immediately
    if ((this.matchState.lastSeq ?? 0) === 0) {
      await this.tick();
    }

    this.scheduleNext(this.intervalMs);
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

import {
  REFUSAL_MESSAGE,
  answerQuestionFromFacts,
  areNumbersGrounded,
  buildGroundedMatchFacts,
  isUnavailableDataQuestion,
} from './matchStats.js';
import {
  ModerationService,
  runFallbackModeration,
} from './moderationService.js';

export { runFallbackModeration };

export const buildFallbackCommentary = (ball) => {
  const { bowler, batter, event, batRuns, extraType, extraRuns, isWicket, wicketType, scoreSnapshot } = ball;
  const score = `${scoreSnapshot.runs}/${scoreSnapshot.wickets}`;

  if (isWicket) {
    return `OUT! ${bowler} dismisses ${batter} (${wicketType ?? 'wicket'}) on ${ball.overs} — score now ${score}.`;
  }
  if (extraType === 'wide') {
    return `Wide ball from ${bowler} (${extraRuns} extra) to ${batter}; ${ball.battingTeam} move to ${score}.`;
  }
  if (extraType === 'noball') {
    return batRuns > 0
      ? `No-ball by ${bowler} and ${batter} takes ${batRuns} off the bat (${extraRuns} extra) — ${score}.`
      : `No-ball from ${bowler} to ${batter} (${extraRuns} extra), score moves to ${score}.`;
  }
  if (extraType === 'bye' || extraType === 'legbye') {
    const label = extraType === 'bye' ? 'bye' : 'leg-bye';
    return `${extraRuns} ${label}${extraRuns === 1 ? '' : 's'} off ${bowler} to ${batter} — ${score} (${ball.overs}).`;
  }
  if (batRuns === 6) {
    return `SIX! ${batter} launches ${bowler} over the rope — ${ball.battingTeam} ${score} (${ball.overs}).`;
  }
  if (batRuns === 4) {
    return `FOUR! ${batter} finds the boundary off ${bowler} — ${ball.battingTeam} ${score} (${ball.overs}).`;
  }
  if (batRuns === 0) {
    return `Dot ball: ${bowler} keeps ${batter} quiet on ${ball.overs} (${score}).`;
  }
  return `${batter} takes ${batRuns} (${event}) off ${bowler} — ${ball.battingTeam} ${score} (${ball.overs}).`;
};

const toSingleLine = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);

export class AiService {
  constructor({
    provider,
    matchRepository = null,
    onCommentary = null,
    moderationService = null,
    logger = console,
  }) {
    this.provider = provider;
    this.matchRepository = matchRepository;
    this.onCommentary = onCommentary;
    this.moderationService =
      moderationService ?? new ModerationService({ provider, logger });
    this.logger = logger;
  }

  async moderateChatMessage(text) {
    return this.moderationService.moderate(text);
  }

  async generateBallCommentary(ball) {
    if (!this.provider?.isConfigured) {
      return buildFallbackCommentary(ball);
    }

    const ballFacts = {
      matchId: ball.matchId,
      seq: ball.seq,
      overs: ball.overs,
      battingTeam: ball.battingTeam,
      bowlingTeam: ball.bowlingTeam,
      batter: ball.batter,
      bowler: ball.bowler,
      batRuns: ball.batRuns,
      extraRuns: ball.extraRuns,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isLegal: ball.isLegal,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      event: ball.event,
      score: `${ball.scoreSnapshot.runs}/${ball.scoreSnapshot.wickets}`,
      runRate: ball.scoreSnapshot.runRate,
    };

    try {
      const text = await this.provider.generateText({
        systemPrompt:
          'Write exactly ONE crisp line of cricket commentary grounded strictly in the provided delivery JSON. Do NOT invent any players, speeds, shot locations, crowd reactions, or numbers not present in the JSON.',
        userPrompt: JSON.stringify(ballFacts),
        maxTokens: 80,
        temperature: 0.4,
      });
      const singleLine = toSingleLine(text);
      if (!singleLine || !areNumbersGrounded(singleLine, ballFacts)) {
        return buildFallbackCommentary(ball);
      }
      return singleLine;
    } catch (err) {
      this.logger.warn(
        `[ai] Commentary provider failed for seq ${ball.seq} (${err.code ?? 'error'}), using grounded fallback.`
      );
      return buildFallbackCommentary(ball);
    }
  }

  // Always invoked fire-and-forget after ball persistence & WS broadcast so live feed is NEVER blocked.
  async generateAndBroadcastCommentary(ball) {
    const commentary = await this.generateBallCommentary(ball);

    if (
      this.matchRepository &&
      typeof this.matchRepository.updateBallCommentary === 'function'
    ) {
      try {
        await this.matchRepository.updateBallCommentary(
          ball.matchId,
          ball.seq,
          commentary
        );
      } catch (err) {
        this.logger.warn(
          `[ai] Failed to persist commentary for seq ${ball.seq}:`,
          err.message
        );
      }
    }

    if (typeof this.onCommentary === 'function') {
      this.onCommentary({
        matchId: ball.matchId,
        seq: ball.seq,
        commentary,
      });
    }

    return commentary;
  }

  async answerMatchQuestion({ match, balls, question }) {
    const cleanedQuestion = String(question ?? '').trim();

    // Guardrail 1: Refuse questions asking for facts our database does not store.
    if (isUnavailableDataQuestion(cleanedQuestion)) {
      return { answer: REFUSAL_MESSAGE, source: 'refusal' };
    }

    const facts = buildGroundedMatchFacts(match, balls);

    if (!this.provider?.isConfigured) {
      return {
        answer: answerQuestionFromFacts(cleanedQuestion, facts),
        source: 'grounded-fallback',
      };
    }

    try {
      const rawAnswer = await this.provider.generateText({
        systemPrompt:
          'You are Krikbuzz Live "Ask the Match" assistant. Answer the user question using ONLY the exact numbers and facts in the JSON below. NEVER invent, estimate, or extrapolate any stat, speed, weather, venue, or player attribute. If the JSON does not contain the answer, respond with exactly: REFUSED',
        userPrompt: `MATCH FACTS JSON:\n${JSON.stringify(facts)}\n\nQUESTION: ${cleanedQuestion}`,
        maxTokens: 160,
        temperature: 0,
      });

      const answer = rawAnswer.trim();
      if (!answer || /^REFUSED\b/i.test(answer)) {
        return { answer: REFUSAL_MESSAGE, source: 'refusal' };
      }

      // Guardrail 2: Verify every numeric token emitted by the LLM exists in our DB stats snapshot!
      if (!areNumbersGrounded(answer, facts)) {
        this.logger.warn(
          '[ai] Rejected LLM answer containing ungrounded numbers; using grounded fallback.'
        );
        return {
          answer: answerQuestionFromFacts(cleanedQuestion, facts),
          source: 'grounded-guardrail',
        };
      }

      return { answer, source: 'llm' };
    } catch (err) {
      this.logger.warn(
        `[ai] Ask provider unavailable (${err.code ?? 'error'}), using grounded fallback.`
      );
      return {
        answer: answerQuestionFromFacts(cleanedQuestion, facts),
        source: 'grounded-fallback',
      };
    }
  }
}

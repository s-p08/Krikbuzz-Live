import { asyncHandler } from '../middleware/asyncHandler.js';
import { AppError } from '../middleware/errorHandler.js';
import { getMatchRepository } from '../repositories/index.js';
import { createAiProvider } from '../services/aiProvider.js';
import { AiService } from '../services/aiService.js';

const MAX_QUESTION_LENGTH = 300;

const resolveAiService = (req) => {
  if (req.app?.locals?.aiService) {
    return req.app.locals.aiService;
  }
  return new AiService({
    provider: createAiProvider({ provider: 'disabled' }),
  });
};

export const askMatch = asyncHandler(async (req, res) => {
  const matchId = req.params.id;
  const question =
    typeof req.body?.question === 'string' ? req.body.question.trim() : '';

  if (!question) {
    throw new AppError(400, 'Question is required', 'INVALID_QUESTION');
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    throw new AppError(
      400,
      `Question must be ${MAX_QUESTION_LENGTH} characters or fewer`,
      'QUESTION_TOO_LONG'
    );
  }

  const matchRepo = req.app?.locals?.matchRepository ?? getMatchRepository();
  const match = await matchRepo.getMatch(matchId);
  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
  }

  const balls =
    typeof matchRepo.getBallsForCycle === 'function'
      ? await matchRepo.getBallsForCycle(matchId, match.cycle)
      : await matchRepo.getBallsSince(matchId, 0);
  const aiService = resolveAiService(req);
  const { answer } = await aiService.answerMatchQuestion({
    match,
    balls,
    question,
  });

  // Exact required contract: { "answer": "..." }
  res.status(200).json({ answer });
});

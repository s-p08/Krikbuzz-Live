import { asyncHandler } from '../middleware/asyncHandler.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  getChatRepository,
  getMatchRepository,
} from '../repositories/index.js';
import { createAiProvider } from '../services/aiProvider.js';
import { AiService } from '../services/aiService.js';
import { SlidingWindowRateLimiter } from '../services/rateLimiter.js';

const MAX_CHAT_LENGTH = 500;
const defaultRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 5,
  windowMs: 10_000,
});

const resolveAiService = (req) => {
  if (req.app?.locals?.aiService) {
    return req.app.locals.aiService;
  }
  return new AiService({
    provider: createAiProvider({ provider: 'disabled' }),
  });
};

const resolveRateLimiter = (req) =>
  req.app?.locals?.chatRateLimiter ?? defaultRateLimiter;

export const listChatMessages = asyncHandler(async (req, res) => {
  const matchId = req.params.id;
  const matchRepo = req.app?.locals?.matchRepository ?? getMatchRepository();
  const match = await matchRepo.getMatch(matchId);
  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
  }

  const chatRepo = req.app?.locals?.chatRepository ?? getChatRepository();
  const messages = await chatRepo.listRecentMessages(matchId, 50);
  res.status(200).json({ messages });
});

export const postChatMessage = asyncHandler(async (req, res) => {
  const matchId = req.params.id;
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';

  if (!text) {
    throw new AppError(400, 'Chat message text is required', 'INVALID_MESSAGE');
  }
  if (text.length > MAX_CHAT_LENGTH) {
    throw new AppError(
      400,
      `Chat message must be ${MAX_CHAT_LENGTH} characters or fewer`,
      'MESSAGE_TOO_LONG'
    );
  }

  const matchRepo = req.app?.locals?.matchRepository ?? getMatchRepository();
  const match = await matchRepo.getMatch(matchId);
  if (!match) {
    throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
  }

  // Enforce per-user rate limit: 5 messages per 10 seconds -> HTTP 429
  const rateLimiter = resolveRateLimiter(req);
  const rateResult = rateLimiter.consume(req.user.id);
  if (!rateResult.allowed) {
    res.set('Retry-After', String(rateResult.retryAfterSeconds));
    throw new AppError(
      429,
      `Rate limit exceeded. Maximum 5 messages per 10 seconds. Retry in ${rateResult.retryAfterSeconds}s.`,
      'RATE_LIMITED'
    );
  }

  // Enforce AI moderation -> HTTP 422 on abusive content
  const aiService = resolveAiService(req);
  const moderation = await aiService.moderateChatMessage(text);
  if (!moderation.allowed) {
    throw new AppError(
      422,
      moderation.reason ?? 'Message blocked by content moderation',
      'CONTENT_MODERATED'
    );
  }

  const chatRepo = req.app?.locals?.chatRepository ?? getChatRepository();
  const message = await chatRepo.createMessage({
    matchId,
    userId: req.user.id,
    userName: req.user.name,
    text,
  });

  const wsHub = req.app?.locals?.wsHub;
  if (wsHub && typeof wsHub.broadcastEvent === 'function') {
    wsHub.broadcastEvent(matchId, {
      type: 'chat',
      matchId,
      message,
    });
  }

  res.status(201).json({ message });
});

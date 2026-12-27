import { Router } from 'express';
import { askMatch } from '../controllers/ask.controller.js';
import {
  listChatMessages,
  postChatMessage,
} from '../controllers/chat.controller.js';
import { getMatchBalls, listMatches } from '../controllers/match.controller.js';
import {
  createPrediction,
  getLeaderboard,
} from '../controllers/prediction.controller.js';
import { simulateMatch } from '../controllers/simulate.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();

router.get('/', listMatches);
router.get('/:id/balls', getMatchBalls);
router.post('/:id/predictions', authenticate, createPrediction);
router.get('/:id/leaderboard', getLeaderboard);
router.get('/:id/chat', listChatMessages);
router.post('/:id/chat', authenticate, postChatMessage);
router.post('/:id/ask', askMatch);
router.post('/:id/simulate', authenticate, requireRole('admin'), simulateMatch);

export default router;

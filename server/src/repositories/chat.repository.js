import crypto from 'node:crypto';
import { ChatMessageModel } from '../models/chatMessage.model.js';

const toPlainMessage = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: String(obj._id),
    matchId: obj.matchId,
    userId: obj.userId,
    userName: obj.userName,
    text: obj.text,
    createdAt:
      obj.createdAt instanceof Date
        ? obj.createdAt.toISOString()
        : String(obj.createdAt),
  };
};

export const createMongoChatRepository = () => ({
  type: 'mongodb',

  async createMessage({ matchId, userId, userName, text }) {
    const doc = await ChatMessageModel.create({
      matchId,
      userId,
      userName,
      text: text.trim(),
    });
    return toPlainMessage(doc);
  },

  async listRecentMessages(matchId, limit = 50) {
    const docs = await ChatMessageModel.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    return docs.reverse().map(toPlainMessage);
  },
});

export const createMemoryChatRepository = () => {
  const byMatch = new Map();

  return {
    type: 'memory',

    async createMessage({ matchId, userId, userName, text }) {
      if (!byMatch.has(matchId)) {
        byMatch.set(matchId, []);
      }
      const message = {
        id: crypto.randomUUID(),
        matchId,
        userId,
        userName,
        text: text.trim(),
        createdAt: new Date().toISOString(),
      };
      byMatch.get(matchId).push(message);
      return { ...message };
    },

    async listRecentMessages(matchId, limit = 50) {
      const list = byMatch.get(matchId) ?? [];
      return list.slice(-limit).map((m) => ({ ...m }));
    },
  };
};

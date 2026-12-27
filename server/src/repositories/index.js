import {
  createMemoryChatRepository,
  createMongoChatRepository,
} from './chat.repository.js';
import {
  createMemoryPredictionRepository,
  createMemoryUserRepository,
} from './memoryAuthPrediction.repository.js';
import { createMemoryMatchRepository } from './memoryMatch.repository.js';
import {
  createMongoPredictionRepository,
  createMongoUserRepository,
} from './mongoAuthPrediction.repository.js';
import { createMongoMatchRepository } from './mongoMatch.repository.js';

let activeMatchRepository = null;
let activeUserRepository = null;
let activePredictionRepository = null;
let activeChatRepository = null;

export const initRepositories = ({ mongoConnected }) => {
  if (mongoConnected) {
    activeMatchRepository = createMongoMatchRepository();
    activeUserRepository = createMongoUserRepository();
    activePredictionRepository = createMongoPredictionRepository();
    activeChatRepository = createMongoChatRepository();
  } else {
    console.warn(
      '[repo] MongoDB unavailable — using in-memory dev repositories (data will not persist across restarts).'
    );
    activeMatchRepository = createMemoryMatchRepository();
    activeUserRepository = createMemoryUserRepository();
    activePredictionRepository = createMemoryPredictionRepository();
    activeChatRepository = createMemoryChatRepository();
  }

  return {
    matchRepository: activeMatchRepository,
    userRepository: activeUserRepository,
    predictionRepository: activePredictionRepository,
    chatRepository: activeChatRepository,
  };
};

// Backwards-compatible helper
export const initMatchRepository = ({ mongoConnected }) =>
  initRepositories({ mongoConnected }).matchRepository;

export const getMatchRepository = () => {
  if (!activeMatchRepository) {
    activeMatchRepository = createMemoryMatchRepository();
  }
  return activeMatchRepository;
};

export const getUserRepository = () => {
  if (!activeUserRepository) {
    activeUserRepository = createMemoryUserRepository();
  }
  return activeUserRepository;
};

export const getPredictionRepository = () => {
  if (!activePredictionRepository) {
    activePredictionRepository = createMemoryPredictionRepository();
  }
  return activePredictionRepository;
};

export const getChatRepository = () => {
  if (!activeChatRepository) {
    activeChatRepository = createMemoryChatRepository();
  }
  return activeChatRepository;
};

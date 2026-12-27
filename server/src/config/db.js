import mongoose from 'mongoose';
import { env } from './env.js';

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let listenersAttached = false;

const attachConnectionListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    console.log('[db] MongoDB connected');
  });

  mongoose.connection.on('error', (err) => {
    console.error('[db] MongoDB connection error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[db] MongoDB disconnected');
  });
};

export const connectDB = async () => {
  attachConnectionListeners();

  try {
    await mongoose.connect(env.mongoUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 10000,
      heartbeatFrequencyMS: 10000,
    });
    return true;
  } catch (err) {
    console.error(`[db] Failed to connect to MongoDB: ${err.message}`);
    if (env.mongoRequired) {
      throw err;
    }
    console.warn(
      '[db] Continuing without active MongoDB connection (MONGODB_REQUIRED=false).'
    );
    return false;
  }
};

export const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
};

export const getDBStatus = () =>
  READY_STATE_LABELS[mongoose.connection.readyState] ?? 'unknown';

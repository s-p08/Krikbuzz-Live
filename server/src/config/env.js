import dotenv from 'dotenv';

dotenv.config();

const parseOrigins = (rawOrigins) => {
  if (!rawOrigins) return ['http://localhost:5173'];
  return rawOrigins
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
};

const port = Number.parseInt(process.env.PORT ?? '5000', 10);
if (Number.isNaN(port) || port <= 0 || port > 65535) {
  throw new Error(`Invalid PORT environment variable: "${process.env.PORT}"`);
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const mongoRequiredEnv = process.env.MONGODB_REQUIRED;
const mongoRequired =
  mongoRequiredEnv !== undefined
    ? mongoRequiredEnv.toLowerCase() === 'true'
    : nodeEnv === 'production';

const simulatorIntervalMs = Number.parseInt(
  process.env.SIMULATOR_INTERVAL_MS ?? '2500',
  10
);
if (Number.isNaN(simulatorIntervalMs) || simulatorIntervalMs < 100) {
  throw new Error(
    `Invalid SIMULATOR_INTERVAL_MS environment variable: "${process.env.SIMULATOR_INTERVAL_MS}"`
  );
}

const demoOversPerInnings = Number.parseInt(
  process.env.DEMO_OVERS_PER_INNINGS ?? '5',
  10
);
if (Number.isNaN(demoOversPerInnings) || demoOversPerInnings < 1 || demoOversPerInnings > 50) {
  throw new Error(
    `Invalid DEMO_OVERS_PER_INNINGS environment variable: "${process.env.DEMO_OVERS_PER_INNINGS}"`
  );
}

const jwtSecret = process.env.JWT_SECRET ?? '';
if (nodeEnv === 'production' && !jwtSecret) {
  throw new Error('JWT_SECRET environment variable is required in production');
}

const llmTimeoutMs = Number.parseInt(process.env.LLM_TIMEOUT_MS ?? '8000', 10);
if (Number.isNaN(llmTimeoutMs) || llmTimeoutMs < 100) {
  throw new Error(
    `Invalid LLM_TIMEOUT_MS environment variable: "${process.env.LLM_TIMEOUT_MS}"`
  );
}

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port,
  mongoUri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_live',
  mongoRequired,
  corsOrigins: parseOrigins(process.env.CORS_ORIGIN),
  jwtSecret: jwtSecret || 'dev-only-insecure-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  adminEmail: (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
  adminName: (process.env.ADMIN_NAME ?? 'Admin').trim(),
  llmProvider: (process.env.LLM_PROVIDER ?? 'gemini').trim().toLowerCase(),
  llmApiKey: process.env.LLM_API_KEY ?? '',
  llmModel: process.env.LLM_MODEL ?? '',
  llmBaseUrl: (process.env.LLM_BASE_URL ?? '').trim().replace(/\/+$/, ''),
  llmTimeoutMs,
  simulatorIntervalMs,
  demoOversPerInnings,
  simulatorEnabled:
    (process.env.SIMULATOR_ENABLED ?? 'true').toLowerCase() !== 'false',
});

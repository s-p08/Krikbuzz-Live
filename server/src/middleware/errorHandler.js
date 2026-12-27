import { env } from '../config/env.js';

export class AppError extends Error {
  constructor(statusCode, message, code = 'ERROR', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export const notFoundHandler = (req, _res, next) => {
  next(
    new AppError(
      404,
      `Route not found: ${req.method} ${req.originalUrl}`,
      'NOT_FOUND'
    )
  );
};

const normalizeError = (err) => {
  if (err instanceof AppError) {
    return err;
  }

  // Malformed JSON request body from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return new AppError(400, 'Invalid JSON payload', 'INVALID_JSON');
  }

  // Mongoose validation errors
  if (err?.name === 'ValidationError' && err?.errors) {
    const fields = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    return new AppError(400, 'Validation failed', 'VALIDATION_ERROR', fields);
  }

  // Mongoose invalid ObjectId / cast error
  if (err?.name === 'CastError') {
    return new AppError(
      400,
      `Invalid value for field "${err.path}"`,
      'INVALID_ID'
    );
  }

  // MongoDB duplicate key error
  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern ?? {});
    return new AppError(
      409,
      fields.length
        ? `Duplicate value for: ${fields.join(', ')}`
        : 'Resource already exists',
      'CONFLICT'
    );
  }

  // JWT errors (for M1 auth)
  if (err?.name === 'JsonWebTokenError') {
    return new AppError(401, 'Invalid authentication token', 'UNAUTHORIZED');
  }
  if (err?.name === 'TokenExpiredError') {
    return new AppError(401, 'Authentication token expired', 'TOKEN_EXPIRED');
  }

  return new AppError(
    err?.statusCode ?? 500,
    env.isProduction ? 'Internal server error' : (err?.message ?? 'Internal server error'),
    'INTERNAL_SERVER_ERROR'
  );
};

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, _next) => {
  const normalized = normalizeError(err);

  if (normalized.statusCode >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, err);
  }

  const body = {
    error: {
      code: normalized.code,
      message: normalized.message,
    },
  };

  if (normalized.details !== undefined) {
    body.error.details = normalized.details;
  }

  if (!env.isProduction && normalized.statusCode >= 500 && err?.stack) {
    body.error.stack = err.stack;
  }

  res.status(normalized.statusCode).json(body);
};

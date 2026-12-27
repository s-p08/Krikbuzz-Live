import { env } from '../config/env.js';
import { getUserRepository } from '../repositories/index.js';
import { verifyJwt } from '../utils/jwt.js';
import { AppError } from './errorHandler.js';

const extractBearerToken = (authHeader) => {
  if (typeof authHeader !== 'string') return null;
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') {
    return null;
  }
  return parts[1] || null;
};

export const authenticate = async (req, _res, next) => {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      throw new AppError(401, 'Authentication token required', 'UNAUTHORIZED');
    }

    const payload = verifyJwt(token, env.jwtSecret);
    const userId = payload?.sub;
    if (!userId) {
      throw new AppError(401, 'Invalid authentication token', 'UNAUTHORIZED');
    }

    const userRepo = req.app?.locals?.userRepository ?? getUserRepository();
    const user = await userRepo.findById(userId);
    if (!user) {
      throw new AppError(401, 'Authentication user no longer exists', 'UNAUTHORIZED');
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
};

export const requireRole = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
  }
  if (!allowedRoles.includes(req.user.role)) {
    return next(
      new AppError(
        403,
        'You do not have permission to perform this action',
        'FORBIDDEN'
      )
    );
  }
  return next();
};

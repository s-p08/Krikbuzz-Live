import { env } from '../config/env.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { AppError } from '../middleware/errorHandler.js';
import { getUserRepository } from '../repositories/index.js';
import { signJwt } from '../utils/jwt.js';
import { hashPassword, verifyPassword } from '../utils/password.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const resolveUserRepo = (req) =>
  req.app?.locals?.userRepository ?? getUserRepository();

const buildAuthResponse = (user) => {
  const token = signJwt(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    env.jwtSecret,
    env.jwtExpiresIn
  );
  return {
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
  };
};

export const signup = asyncHandler(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

  if (!email || !EMAIL_RE.test(email)) {
    throw new AppError(400, 'A valid email is required', 'INVALID_EMAIL');
  }
  if (!name || name.length < 2) {
    throw new AppError(400, 'Name must be at least 2 characters', 'INVALID_NAME');
  }
  if (password.length < 6) {
    throw new AppError(
      400,
      'Password must be at least 6 characters',
      'INVALID_PASSWORD'
    );
  }

  const userRepo = resolveUserRepo(req);
  const passwordHash = await hashPassword(password);

  try {
    // Public signup MUST always assign role "fan" (ignore any req.body.role)
    const user = await userRepo.createUser({
      email,
      name,
      passwordHash,
      role: 'fan',
    });
    res.status(201).json(buildAuthResponse(user));
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError(409, 'Email is already registered', 'EMAIL_EXISTS');
    }
    throw err;
  }
});

export const login = asyncHandler(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    throw new AppError(400, 'Email and password are required', 'MISSING_CREDENTIALS');
  }

  const userRepo = resolveUserRepo(req);
  const userWithHash = await userRepo.findByEmailWithPassword(email);

  if (!userWithHash) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const valid = await verifyPassword(password, userWithHash.passwordHash);
  if (!valid) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  res.status(200).json(buildAuthResponse(userWithHash));
});

export const seedAdminIfConfigured = async (userRepo) => {
  if (!env.adminEmail || !env.adminPassword) {
    return null;
  }
  const existing = await userRepo.findByEmailWithPassword(env.adminEmail);
  if (existing) {
    return existing;
  }
  const passwordHash = await hashPassword(env.adminPassword);
  const admin = await userRepo.createUser({
    email: env.adminEmail,
    name: env.adminName || 'Admin',
    passwordHash,
    role: 'admin',
  });
  console.log(`[auth] Seeded admin account: ${admin.email}`);
  return admin;
};

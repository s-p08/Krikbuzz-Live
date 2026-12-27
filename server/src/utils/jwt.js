import crypto from 'node:crypto';

const HEADER_B64 = Buffer.from(
  JSON.stringify({ alg: 'HS256', typ: 'JWT' })
).toString('base64url');

const parseDurationSeconds = (duration) => {
  if (typeof duration === 'number' && Number.isFinite(duration)) {
    return Math.max(1, Math.floor(duration));
  }
  const str = String(duration ?? '7d').trim();
  const match = /^(\d+)([smhd])$/i.exec(str);
  if (!match) {
    return 7 * 24 * 60 * 60;
  }
  const value = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 };
  return value * multipliers[unit];
};

const makeJwtError = (name, message) => {
  const err = new Error(message);
  err.name = name;
  return err;
};

export const signJwt = (payload, secret, expiresIn = '7d') => {
  if (!secret) {
    throw new Error('JWT secret is required to sign tokens');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + parseDurationSeconds(expiresIn);

  const fullPayload = {
    ...payload,
    iat: nowSec,
    exp: expSec,
  };

  const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signingInput = `${HEADER_B64}.${payloadB64}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
};

export const verifyJwt = (token, secret) => {
  if (!secret) {
    throw makeJwtError('JsonWebTokenError', 'JWT secret is not configured');
  }
  if (typeof token !== 'string') {
    throw makeJwtError('JsonWebTokenError', 'Invalid authentication token');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw makeJwtError('JsonWebTokenError', 'Malformed authentication token');
  }

  const [headerB64, payloadB64, sigB64] = parts;

  let header;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  } catch {
    throw makeJwtError('JsonWebTokenError', 'Invalid token header');
  }

  if (header?.alg !== 'HS256' || header?.typ !== 'JWT') {
    throw makeJwtError('JsonWebTokenError', 'Unsupported token algorithm');
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    throw makeJwtError('JsonWebTokenError', 'Invalid token signature');
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw makeJwtError('JsonWebTokenError', 'Invalid token payload');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && nowSec >= payload.exp) {
    throw makeJwtError('TokenExpiredError', 'Authentication token expired');
  }

  return payload;
};

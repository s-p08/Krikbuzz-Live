import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

export const hashPassword = async (plainPassword) => {
  if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
    throw new Error('Password must be a non-empty string');
  }
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = await scryptAsync(plainPassword, salt, KEY_LENGTH);
  return `${salt}:${derived.toString('hex')}`;
};

export const verifyPassword = async (plainPassword, storedHash) => {
  if (
    typeof plainPassword !== 'string' ||
    typeof storedHash !== 'string' ||
    !storedHash.includes(':')
  ) {
    return false;
  }

  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) {
    return false;
  }

  const expectedKey = Buffer.from(keyHex, 'hex');
  if (expectedKey.length !== KEY_LENGTH) {
    return false;
  }

  const derived = await scryptAsync(plainPassword, salt, KEY_LENGTH);
  return crypto.timingSafeEqual(expectedKey, derived);
};

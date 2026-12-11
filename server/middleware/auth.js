import crypto from 'node:crypto';
import { config } from '../config.js';

const tokens = new Map();

const sweeper = setInterval(() => {
  const now = Date.now();
  for (const [token, expiresAt] of tokens) {
    if (expiresAt <= now) tokens.delete(token);
  }
}, 10 * 60 * 1000);
sweeper.unref();

export function issueToken() {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + config.sessionTtlMs;
  tokens.set(token, expiresAt);
  return { token, expiresAt };
}

export function isValidToken(token) {
  if (!token) return false;
  const expiresAt = tokens.get(token);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    tokens.delete(token);
    return false;
  }
  return true;
}

export function checkPassword(input) {
  if (!config.password) return false;
  const provided = Buffer.from(String(input ?? ''));
  const expected = Buffer.from(config.password);
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

export function requireToken(req, res, next) {
  const token = req.get('x-access-token') || req.query.token;
  if (!isValidToken(token)) {
    return res
      .status(401)
      .json({ error: 'Session expired or invalid. Please enter the password again.' });
  }
  return next();
}

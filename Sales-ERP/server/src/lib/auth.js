// Password hashing, JWT creation and the login cookie.
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const COOKIE_NAME = 'mc_session';
const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;

export const hashPassword = (plain) => bcrypt.hash(plain, 12);
export const checkPassword = (plain, hash) => bcrypt.compare(plain, hash);

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.JWT_SECRET, { expiresIn: '8h' });
}

export function verifyToken(token) {
  return jwt.verify(token, env.JWT_SECRET); // throws if invalid/expired
}

/**
 * Cookie settings.
 * - httpOnly: JavaScript in the browser cannot read it (protects against XSS theft).
 * - secure: only sent over HTTPS (in production).
 * - sameSite: 'lax' — in production the front end calls the API through a Netlify
 *   proxy on the SAME domain (see netlify.toml), so a strict-ish setting works and
 *   Safari/iPhone do not block the cookie as "third-party".
 */
export function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: 'lax',
    maxAge: EIGHT_HOURS_MS,
    path: '/',
  };
}

/** The user fields that are safe to send to the browser. */
export function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role, parties: u.parties ?? [] };
}

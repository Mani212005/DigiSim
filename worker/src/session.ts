/**
 * @file session.ts
 * @description Sign-in sessions: a random token in a locked-down cookie, and its keyed hash in D1.
 */

import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, User } from './env';
import { ApiError } from './http';
import { hmac, toHex } from './password';

/** The __Host- prefix makes browsers insist on Secure, Path=/ and no Domain. */
export const SESSION_COOKIE = '__Host-digisim_session';
const SESSION_SECONDS = 30 * 24 * 60 * 60;

/**
 * Hash a session token the way the database stores it.
 *
 * Keyed with SESSION_SECRET, so neither reading nor writing the table is enough
 * to make a working session. Changing the secret signs everyone out.
 * @param c - Request context
 * @param token - Cookie value
 * @returns Stored form of the token
 */
function tokenHash(c: Context<AppEnv>, token: string): Promise<string> {
  return hmac(c.env.SESSION_SECRET, `session:${token}`);
}

/**
 * Sign a user in on this browser.
 * @param c - Request context
 * @param userId - Account to sign in
 */
export async function startSession(c: Context<AppEnv>, userId: number): Promise<void> {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    c.env.DB.prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
    ).bind(await tokenHash(c, token), userId, new Date(now).toISOString(), now + SESSION_SECONDS * 1000),
  ]);
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    maxAge: SESSION_SECONDS,
  });
}

/**
 * End this browser's session on the server and in the cookie.
 * @param c - Request context
 */
export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(await tokenHash(c, token))
      .run();
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
}

/**
 * Find who is signed in.
 * @param c - Request context
 * @returns The user, or null for guests and expired sessions
 */
export async function currentUser(c: Context<AppEnv>): Promise<User | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  return c.env.DB.prepare(
    `SELECT users.id, users.email FROM sessions
     JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`
  )
    .bind(await tokenHash(c, token), Date.now())
    .first<User>();
}

/** Only let signed-in accounts through, with the account on the context. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await currentUser(c);
  if (!user) throw new ApiError(401, 'Sign in to continue');
  c.set('user', user);
  await next();
};

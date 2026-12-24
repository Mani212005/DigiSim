/**
 * @file auth.ts
 * @description Accounts: sign up, sign in, sign out and who am I.
 */

import { Hono } from 'hono';
import type { AppEnv, User } from './env';
import { ApiError, clientIp, enforceLimit, readJson } from './http';
import {
  PASSWORD_ITERATIONS,
  fromHex,
  hmac,
  sameDigest,
  toHex,
  verifierFor,
} from './password';
import { currentUser, endSession, startSession } from './session';

export const auth = new Hono<AppEnv>();

/** Response body for a signed-in user, or for a guest. */
const userBody = (user: User | null) => ({
  user: { id: user?.id ?? null, email: user?.email ?? null, guest: user === null },
});

/**
 * Normalise and check an email field.
 * @param value - Raw request field
 * @returns Lowercase email
 * @throws ApiError 400 when it does not look like an email address
 */
function readEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    throw new ApiError(400, 'Enter a valid email address');
  }
  return email;
}

/** Tell the browser which salt and round count to hash the password with. */
auth.post('/challenge', async (c) => {
  await enforceLimit(c.env.SIGN_IN_IP_LIMIT, clientIp(c));
  const email = readEmail((await readJson(c)).email);
  const row = await c.env.DB.prepare(
    'SELECT password_salt AS salt, password_iterations AS iterations FROM users WHERE email = ?'
  )
    .bind(email)
    .first<{ salt: string; iterations: number }>();
  // Unknown emails get a salt that is made up but never changes, so the answer
  // does not reveal whether an account exists.
  return c.json(
    row ?? {
      salt: (await hmac(c.env.SESSION_SECRET, `salt:${email}`)).slice(0, 32),
      iterations: PASSWORD_ITERATIONS,
    }
  );
});

auth.post('/signup', async (c) => {
  await enforceLimit(c.env.SIGN_IN_IP_LIMIT, clientIp(c));
  const body = await readJson(c);
  const email = readEmail(body.email);
  const salt = fromHex(body.salt, 16);
  const key = fromHex(body.passwordKey, 32);
  if (!salt || !key || body.iterations !== PASSWORD_ITERATIONS) {
    throw new ApiError(400, 'Reload the page and try again');
  }
  const user = await c.env.DB.prepare(
    `INSERT INTO users (email, password_salt, password_iterations, password_verifier, created_at)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING RETURNING id, email`
  )
    .bind(email, toHex(salt), PASSWORD_ITERATIONS, await verifierFor(key), new Date().toISOString())
    .first<User>();
  if (!user) throw new ApiError(409, 'An account with this email already exists');
  await startSession(c, user.id);
  return c.json(userBody(user), 201);
});

auth.post('/login', async (c) => {
  await enforceLimit(c.env.SIGN_IN_IP_LIMIT, clientIp(c));
  const body = await readJson(c);
  const email = readEmail(body.email);
  await enforceLimit(c.env.SIGN_IN_EMAIL_LIMIT, email);
  const key = fromHex(body.passwordKey, 32);
  const row = await c.env.DB.prepare(
    'SELECT id, email, password_verifier AS verifier FROM users WHERE email = ?'
  )
    .bind(email)
    .first<User & { verifier: string }>();
  if (!key || !row || !sameDigest(await verifierFor(key), row.verifier)) {
    throw new ApiError(401, 'Incorrect email or password');
  }
  await startSession(c, row.id);
  return c.json(userBody(row));
});

auth.post('/logout', async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

auth.get('/me', async (c) => c.json(userBody(await currentUser(c))));

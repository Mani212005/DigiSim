/**
 * @file auth.test.ts
 * @description Accounts, session cookies, cross-site requests and sign-in limits.
 */

import { describe, expect, it, vi } from 'vitest';
import { Client, bindings, member } from './client';

describe('accounts', () => {
  it('treats a visitor without a cookie as a guest', async () => {
    const response = await new Client().call('GET', '/auth/me');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: { id: null, email: null, guest: true } });
  });

  it('signs up, signs out and signs back in', async () => {
    const client = new Client();
    const signUp = await client.signUp('  Ada@Example.com ');
    expect(signUp.status).toBe(201);
    expect(await signUp.json()).toMatchObject({ user: { email: 'ada@example.com', guest: false } });

    await client.call('POST', '/auth/logout');
    expect(client.cookie).toBeNull();

    const challenge = await client.call('POST', '/auth/challenge', { email: 'ada@example.com' });
    expect(await challenge.json()).toEqual({ salt: '0f'.repeat(16), iterations: 600_000 });
    const login = await client.call('POST', '/auth/login', {
      email: 'ada@example.com',
      passwordKey: 'ab'.repeat(32),
    });
    expect(login.status).toBe(200);
    expect(await (await client.call('GET', '/auth/me')).json()).toMatchObject({
      user: { email: 'ada@example.com', guest: false },
    });
  });

  it('refuses a second account with the same email', async () => {
    await new Client().signUp('taken@example.com');
    expect((await new Client().signUp('TAKEN@example.com', 'cd'.repeat(32))).status).toBe(409);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await new Client().signUp('known@example.com');
    const answers = await Promise.all(
      ['known@example.com', 'unknown@example.com'].map(async (email) => {
        const response = await new Client().call('POST', '/auth/login', {
          email,
          passwordKey: '00'.repeat(32),
        });
        return [response.status, await response.json()];
      })
    );
    expect(answers[0]).toEqual([401, { error: 'Incorrect email or password' }]);
    expect(answers[1]).toEqual(answers[0]);
  });

  it('does not reveal through the salt whether an account exists', async () => {
    const ask = async (email: string): Promise<{ salt: string; iterations: number }> =>
      (await new Client().call('POST', '/auth/challenge', { email })).json();
    const first = await ask('nobody@example.com');
    expect(first).toEqual(await ask('nobody@example.com'));
    expect(first.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(first.iterations).toBe(600_000);
    expect((await ask('somebody@example.com')).salt).not.toBe(first.salt);
  });

  it('only accepts new accounts hashed at full strength', async () => {
    const body = { email: 'weak@example.com', salt: '0f'.repeat(16), passwordKey: 'ab'.repeat(32) };
    for (const change of [
      { iterations: 1000 },
      { iterations: 600_000, salt: '' },
      { iterations: 600_000, passwordKey: 'hunter2' },
    ]) {
      const response = await new Client().call('POST', '/auth/signup', { ...body, ...change });
      expect(response.status).toBe(400);
    }
  });

  it('stores neither the session token nor the value that signs in', async () => {
    const client = new Client();
    await client.signUp('stored@example.com', 'ef'.repeat(32));
    const dump = JSON.stringify([
      (await bindings.DB.prepare('SELECT * FROM users').all()).results,
      (await bindings.DB.prepare('SELECT * FROM sessions').all()).results,
    ]);
    expect(dump).toContain('stored@example.com');
    expect(dump).not.toContain('ef'.repeat(32));
    expect(dump).not.toContain(client.cookie?.split('=')[1]);
  });
});

describe('sessions', () => {
  it('sets a locked-down cookie', async () => {
    const response = await new Client().signUp('cookie@example.com');
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^__Host-digisim_session=[0-9a-f]{64};/);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) {
      expect(cookie).toContain(flag);
    }
  });

  it('kills the session on the server at sign-out, so a copied cookie is useless', async () => {
    const client = await member();
    const copied = new Client();
    copied.cookie = client.cookie;
    expect((await copied.call('GET', '/projects')).status).toBe(200);
    await client.call('POST', '/auth/logout');
    expect((await copied.call('GET', '/projects')).status).toBe(401);
  });

  it('ends sessions after 30 days', async () => {
    const client = await member();
    vi.useFakeTimers({ now: Date.now() + 31 * 24 * 60 * 60 * 1000, toFake: ['Date'] });
    try {
      expect((await client.call('GET', '/projects')).status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects made-up tokens, and all tokens once the secret changes', async () => {
    const client = await member();
    const other = { env: { SESSION_SECRET: 'a-different-secret-with-enough-characters' } };
    expect((await client.call('GET', '/projects', undefined, other)).status).toBe(401);
    client.cookie = `__Host-digisim_session=${'0'.repeat(64)}`;
    expect((await client.call('GET', '/projects')).status).toBe(401);
  });

  it('refuses to run without a real secret', async () => {
    for (const secret of ['', 'short', undefined]) {
      const response = await new Client().call('GET', '/health', undefined, {
        env: { SESSION_SECRET: secret as string },
      });
      expect(response.status).toBe(500);
    }
  });
});

describe('cross-site requests', () => {
  it('refuses changes started by another site', async () => {
    const client = await member();
    for (const origin of ['https://evil.example', 'null', '']) {
      const response = await client.call('POST', '/projects', { name: 'x' }, { headers: { origin } });
      expect(response.status).toBe(403);
    }
    expect(await (await client.call('GET', '/projects')).json()).toEqual({ projects: [] });
  });
});

/**
 * Repeat a request until it is refused. A limit counts per minute of the clock, so when a new minute
 * starts halfway, up to twice the limit gets through.
 * @param limit - Requests allowed per minute
 * @param send - Sends the nth request
 * @returns The answers before the refusal
 */
async function answersUntilRefused(limit: number, send: (nth: number) => Promise<Response>): Promise<number[]> {
  const answers: number[] = [];
  for (let nth = 0; nth <= 2 * limit; nth += 1) {
    const { status } = await send(nth);
    if (status === 429) return answers;
    answers.push(status);
  }
  throw new Error(`Not refused after ${answers.length} requests`);
}

describe('limits', () => {
  it('stops password guessing against one account, even from many addresses', async () => {
    const body = { email: 'guessed@example.com', passwordKey: '11'.repeat(32) };
    const answers = await answersUntilRefused(10, () => new Client().call('POST', '/auth/login', body));
    expect(answers.length).toBeGreaterThanOrEqual(10);
    expect(new Set(answers)).toEqual(new Set([401]));
  });

  it('limits sign-in traffic from one address', async () => {
    const client = new Client();
    const answers = await answersUntilRefused(60, (nth) => client.call('POST', '/auth/challenge', { email: `u${nth}@example.com` }));
    expect(answers.length).toBeGreaterThanOrEqual(60);
  });

  it.each([
    '/detect_v2',
    '/detect_circuit',
    '/api/detect-circuit',
    '/detect_gates',
    '/api/circuit/photo-to-subcircuit',
  ])('keeps %s behind sign-in and a limit', async (path) => {
    expect((await new Client().call('POST', path, {})).status).toBe(401);
    const client = await member();
    const answers = await answersUntilRefused(10, () => client.call('POST', path, {}));
    expect(answers.length).toBeGreaterThanOrEqual(10);
    expect(new Set(answers)).toEqual(new Set([503]));
  });
});

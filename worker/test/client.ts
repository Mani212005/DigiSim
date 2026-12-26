/**
 * @file client.ts
 * @description A small browser stand-in: keeps cookies, sends Origin, and signs up accounts.
 */

import { env } from 'cloudflare:workers';
import type { D1Migration } from 'cloudflare:test';
import app from '../src/index';
import type { Bindings } from '../src/env';
import { PASSWORD_ITERATIONS } from '../src/password';

export const bindings = env as unknown as Bindings & { MIGRATIONS: D1Migration[] };
export const ORIGIN = 'https://digisim.test';

let nextAddress = 1;

/** Options for one request. */
interface CallOptions {
  headers?: Record<string, string>;
  env?: Partial<Bindings>;
}

/** One visitor with their own cookies and network address. */
export class Client {
  cookie: string | null = null;
  readonly ip = `203.0.113.${(nextAddress += 1)}`;

  /**
   * Send a request to the Worker.
   * @param method - HTTP method
   * @param path - Path on the site
   * @param body - JSON value or form
   * @param options - Extra headers or binding overrides
   */
  async call(method: string, path: string, body?: unknown, options: CallOptions = {}): Promise<Response> {
    const headers = new Headers({ 'cf-connecting-ip': this.ip });
    if (method !== 'GET') headers.set('origin', ORIGIN);
    if (this.cookie) headers.set('cookie', this.cookie);
    const init: RequestInit = { method, headers };
    if (body instanceof FormData) {
      const encoded = new Response(body);
      const bytes = await encoded.arrayBuffer();
      headers.set('content-type', encoded.headers.get('content-type') ?? '');
      headers.set('content-length', String(bytes.byteLength));
      init.body = bytes;
    } else if (body !== undefined) {
      init.body = JSON.stringify(body);
    }
    for (const [name, value] of Object.entries(options.headers ?? {})) headers.set(name, value);
    const response = await app.fetch(new Request(ORIGIN + path, init), { ...bindings, ...options.env });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0] ?? '';
      this.cookie = pair.endsWith('=') ? null : pair;
    }
    return response;
  }

  /** Create an account and stay signed in. */
  signUp(email: string, passwordKey = 'ab'.repeat(32)): Promise<Response> {
    return this.call('POST', '/auth/signup', {
      email,
      salt: '0f'.repeat(16),
      iterations: PASSWORD_ITERATIONS,
      passwordKey,
    });
  }
}

/**
 * Make a signed-in client with a fresh account.
 * @returns The client
 */
export async function member(): Promise<Client> {
  const client = new Client();
  const response = await client.signUp(`${crypto.randomUUID()}@example.com`);
  if (response.status !== 201) throw new Error(`sign-up failed: ${await response.text()}`);
  return client;
}

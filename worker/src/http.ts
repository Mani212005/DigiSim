/**
 * @file http.ts
 * @description Request parsing, API errors, the cross-site request check and rate limits.
 */

import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppEnv } from './env';

/** An error whose message is safe and useful to show to the person using the site. */
export class ApiError extends HTTPException {
  /**
   * @param status - HTTP status
   * @param message - Plain sentence shown in the app
   * @param details - Extra response fields next to `error`
   */
  constructor(
    status: ContentfulStatusCode,
    message: string,
    readonly details: Record<string, unknown> = {}
  ) {
    super(status, { message });
  }
}

/**
 * Check that a value is a plain JSON object.
 * @param value - Any parsed JSON value
 * @returns True for objects, false for arrays, null and primitives
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read a JSON object body.
 * @param c - Request context
 * @param maxBytes - Largest accepted body
 * @returns The parsed object
 * @throws ApiError 413 when the body is too large, 400 when it is not a JSON object
 */
export async function readJson(
  c: Context<AppEnv>,
  maxBytes = 100_000
): Promise<Record<string, unknown>> {
  if (Number(c.req.header('content-length') ?? 0) > maxBytes) {
    throw new ApiError(413, 'That is too large to save');
  }
  const text = await c.req.text();
  if (text.length > maxBytes) throw new ApiError(413, 'That is too large to save');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, 'The request is not valid JSON');
  }
  if (!isRecord(body)) throw new ApiError(400, 'The request must be a JSON object');
  return body;
}

/**
 * Read a numeric id from the path.
 * @param c - Request context
 * @param name - Path parameter
 * @param missing - Error message when it cannot be a real id
 * @returns The id
 */
export function pathId(c: Context<AppEnv>, name: string, missing: string): number {
  const raw = c.req.param(name) ?? '';
  if (!/^[1-9]\d{0,14}$/.test(raw)) throw new ApiError(404, missing);
  return Number(raw);
}

/**
 * Read an optional text field, trimmed.
 * @param value - Raw field
 * @param maxLength - Longest value kept
 * @returns Trimmed text, or empty
 */
export function text(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

/**
 * Refuse state-changing requests that another website started.
 *
 * Browsers always attach Origin to these requests and pages cannot forge it.
 * The session cookie is also SameSite=Strict, so this is the second lock.
 */
export const sameOriginOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    if (c.req.header('origin') !== new URL(c.req.url).origin) {
      throw new ApiError(403, 'This request did not come from DigiSim');
    }
  }
  await next();
};

/**
 * Count a request and stop it once the limit is reached.
 * @param limiter - Rate limit binding
 * @param key - Who is being counted
 * @throws ApiError 429 when over the limit
 */
export async function enforceLimit(limiter: RateLimit, key: string): Promise<void> {
  const { success } = await limiter.limit({ key });
  if (!success) {
    throw new ApiError(429, 'Too many requests. Wait a minute and try again.');
  }
}

/**
 * Address the request came from, as reported by Cloudflare.
 * @param c - Request context
 * @returns IP address, or a shared bucket when absent
 */
export function clientIp(c: Context<AppEnv>): string {
  return c.req.header('cf-connecting-ip') ?? 'unknown';
}

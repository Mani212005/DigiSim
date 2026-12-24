/**
 * @file env.ts
 * @description Bindings, limits and request context shared by every route.
 */

/** Resources declared in wrangler.jsonc. */
export interface Bindings {
  DB: D1Database;
  SESSION_SECRET: string;
  SIGN_IN_IP_LIMIT: RateLimit;
  SIGN_IN_EMAIL_LIMIT: RateLimit;
  AI_LIMIT: RateLimit;
  API_LIMIT: RateLimit;
}

/** A signed-in account. */
export interface User {
  id: number;
  email: string;
}

/** Hono environment: bindings plus the user the session cookie resolved to. */
export interface AppEnv {
  Bindings: Bindings;
  Variables: { user: User };
}

/** Largest circuit one project can hold, in bytes of JSON: about 4,000 parts. 1 MB costs 10 to 15 ms of CPU. */
export const MAX_STATE_BYTES = 500_000;
/** Largest total of all circuits in one account. The free database holds 500 MB. */
export const MAX_ACCOUNT_STATE_BYTES = 20_000_000;
export const MAX_PROJECTS = 100;
export const MAX_INVENTORY_ITEMS = 500;
export const MAX_OWN_COMPONENTS = 200;
export const MAX_NAME_LENGTH = 120;
export const MAX_DESCRIPTION_LENGTH = 2_000;

/** Largest stored photo. D1 rows stop at 2 MB and base64 adds a third. */
export const MAX_IMAGE_BYTES = 300_000;
export const MAX_IMAGES_PER_ACCOUNT = 20;
export const MIN_IMAGE_SIDE = 96;
export const MAX_IMAGE_SIDE = 1280;

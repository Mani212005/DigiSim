/**
 * @file vitest.config.ts
 * @description Runs the tests inside the real Workers runtime with local D1 and rate limits.
 */

import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: './src/index.ts',
      remoteBindings: false,
      miniflare: {
        compatibilityDate: '2026-12-01',
        d1Databases: ['DB'],
        ratelimits: {
          SIGN_IN_IP_LIMIT: { namespace_id: '1', simple: { limit: 60, period: 60 } },
          SIGN_IN_EMAIL_LIMIT: { namespace_id: '2', simple: { limit: 10, period: 60 } },
          AI_LIMIT: { namespace_id: '3', simple: { limit: 10, period: 60 } },
          API_LIMIT: { namespace_id: '4', simple: { limit: 300, period: 60 } },
        },
        bindings: {
          SESSION_SECRET: 'test-only-secret-with-enough-characters',
          MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, 'migrations')),
        },
      },
    })),
  ],
  // Long enough for a busy machine: the usual 5 seconds failed on GitHub now and then.
  test: { setupFiles: ['./test/setup.ts'], testTimeout: 30_000 },
});

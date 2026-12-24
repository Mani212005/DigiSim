/**
 * @file setup.ts
 * @description Applies the real migrations to the test database.
 */

import { applyD1Migrations } from 'cloudflare:test';
import { bindings } from './client';

await applyD1Migrations(bindings.DB, bindings.MIGRATIONS);

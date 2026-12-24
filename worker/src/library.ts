/**
 * @file library.ts
 * @description The component library: a shared read-only catalog plus each account's own parts and photos.
 */

import { Hono } from 'hono';
import {
  MAX_IMAGES_PER_ACCOUNT,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_SIDE,
  MAX_NAME_LENGTH,
  MAX_OWN_COMPONENTS,
  MIN_IMAGE_SIDE,
} from './env';
import type { AppEnv } from './env';
import { tokenSetRatio } from './fuzzy';
import { ApiError, isRecord, pathId, readJson, text } from './http';
import { d1ImageStore } from './imageStore';
import { cleanJpeg } from './jpeg';
import { currentUser, requireUser } from './session';

export const library = new Hono<AppEnv>();

const NOT_FOUND = 'Component not found';
const IMAGE_NOT_FOUND = 'Image not found';
const MIN_SCORE = 45;
const MAX_RESULTS = 20;
const MAX_PINS = 48;
const MAX_PIN_NAME = 24;
const PIN_ROLES = new Set([
  'power', 'ground', 'digital', 'analog', 'pwm', 'data', 'clock', 'io', 'anode', 'cathode', 'passive', 'nc',
]);
const PIN_SIDES = new Set(['left', 'right', 'top', 'bottom']);

/** One library_components row, with the number of photos the reader has on it. */
interface ComponentRow {
  id: number;
  canonical_name: string;
  aliases: string;
  category: string;
  package: string;
  pin_map: string;
  sim_model: string;
  source: 'seed' | 'community';
  verified: number;
  image_count: number;
}

/** Columns for ComponentRow. Takes one parameter: the reader's user id. */
const COLUMNS = `id, canonical_name, aliases, category, package, pin_map, sim_model, source, verified,
  (SELECT COUNT(*) FROM component_images
   WHERE library_component_id = library_components.id AND uploaded_by = ?) AS image_count`;
/** What a reader may see. Takes one parameter: the reader's user id, 0 for guests. */
const VISIBLE = "(source = 'seed' OR created_by = ?)";

/** Convert a row to the API shape. */
const componentBody = (row: ComponentRow) => ({
  ...row,
  aliases: JSON.parse(row.aliases) as string[],
  pin_map: JSON.parse(row.pin_map) as unknown,
  sim_model: JSON.parse(row.sim_model) as unknown,
  verified: row.verified === 1,
});

library.get('/components', async (c) => {
  const reader = (await currentUser(c))?.id ?? 0;
  const category = c.req.query('category');
  const { results } = await c.env.DB.prepare(
    `SELECT ${COLUMNS} FROM library_components
     WHERE ${VISIBLE}${category ? ' AND category = ?' : ''}
     ORDER BY verified DESC, canonical_name`
  )
    .bind(reader, reader, ...(category ? [category] : []))
    .all<ComponentRow>();
  return c.json({ components: results.map(componentBody) });
});

library.get('/search', async (c) => {
  const query = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, MAX_NAME_LENGTH);
  if (!query) throw new ApiError(400, "Query parameter 'q' is required");
  const reader = (await currentUser(c))?.id ?? 0;
  const { results } = await c.env.DB.prepare(
    `SELECT ${COLUMNS} FROM library_components WHERE ${VISIBLE}`
  )
    .bind(reader, reader)
    .all<ComponentRow>();
  const hits = results
    .map((row) => {
      const component = componentBody(row);
      const names = [component.canonical_name, ...component.aliases];
      const score = Math.max(...names.map((name) => tokenSetRatio(query, name.toLowerCase())));
      return { ...component, score: Math.round(score * 10) / 10 };
    })
    .filter(({ score }) => score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.canonical_name.localeCompare(b.canonical_name));
  return c.json({ results: hits.slice(0, MAX_RESULTS) });
});

library.get('/components/:id', async (c) => {
  const id = pathId(c, 'id', NOT_FOUND);
  const reader = (await currentUser(c))?.id ?? 0;
  const row = await c.env.DB.prepare(
    `SELECT ${COLUMNS} FROM library_components WHERE id = ? AND ${VISIBLE}`
  )
    .bind(reader, id, reader)
    .first<ComponentRow>();
  if (!row) throw new ApiError(404, NOT_FOUND);
  const { results } = await c.env.DB.prepare(
    `SELECT id, domain, quality, consent_shared, created_at FROM component_images
     WHERE library_component_id = ? AND uploaded_by = ? ORDER BY id DESC`
  )
    .bind(id, reader)
    .all<{ id: number; domain: string; quality: string; consent_shared: number; created_at: string }>();
  return c.json({
    ...componentBody(row),
    images: results.map((image) => ({
      ...image,
      quality: JSON.parse(image.quality) as unknown,
      consent_shared: image.consent_shared === 1,
    })),
  });
});

library.post('/components', requireUser, async (c) => {
  const body = await readJson(c);
  const name = typeof body.canonical_name === 'string' ? body.canonical_name.trim() : '';
  if (!name || name.length > MAX_NAME_LENGTH) {
    throw new ApiError(400, `A component name is required (${MAX_NAME_LENGTH} characters or fewer)`);
  }
  const aliases = body.aliases ?? [];
  if (!Array.isArray(aliases) || !aliases.every((alias) => typeof alias === 'string')) {
    throw new ApiError(400, 'aliases must be an array of strings');
  }
  const simModel = body.sim_model ?? {};
  if (!isRecord(simModel)) throw new ApiError(400, 'sim_model must be an object');
  const pinMap = body.pin_map ?? { pins: [] };
  if (!isRecord(pinMap)) throw new ApiError(400, 'pin_map must be an object');
  const userId = c.var.user.id;
  const row = await c.env.DB.prepare(
    `INSERT INTO library_components
       (canonical_name, aliases, category, package, pin_map, sim_model, source, verified, created_by, created_at)
     SELECT ?, ?, ?, ?, ?, ?, 'community', 0, ?, ?
     WHERE (SELECT COUNT(*) FROM library_components WHERE created_by = ?) < ?
     RETURNING id, canonical_name, aliases, category, package, pin_map, sim_model, source, verified, 0 AS image_count`
  )
    .bind(
      name, JSON.stringify(aliases), text(body.category, 40) || 'other', text(body.package, 40),
      JSON.stringify({ pins: readPins(pinMap.pins ?? []) }), JSON.stringify(simModel),
      userId, new Date().toISOString(), userId, MAX_OWN_COMPONENTS
    )
    .first<ComponentRow>();
  if (!row) throw new ApiError(413, `You can add up to ${MAX_OWN_COMPONENTS} components`);
  return c.json(componentBody(row), 201);
});

/**
 * Check a pin list.
 * @param value - Raw `pins` field
 * @returns Clean pins
 */
function readPins(value: unknown): { name: string; role: string; side: string }[] {
  if (!Array.isArray(value) || value.length > MAX_PINS) {
    throw new ApiError(400, `pins must be a list of ${MAX_PINS} or fewer`);
  }
  const seen = new Set<string>();
  return value.map((pin: unknown) => {
    if (!isRecord(pin)) throw new ApiError(400, 'Each pin must be an object');
    const name = typeof pin.name === 'string' ? pin.name.trim() : '';
    const role = pin.role ?? 'passive';
    const side = pin.side ?? 'left';
    if (!name || name.length > MAX_PIN_NAME) {
      throw new ApiError(400, `Pin names must be 1 to ${MAX_PIN_NAME} characters`);
    }
    if (seen.has(name.toLowerCase())) throw new ApiError(400, `Duplicate pin name: ${name}`);
    if (typeof role !== 'string' || !PIN_ROLES.has(role)) throw new ApiError(400, 'Invalid pin role');
    if (typeof side !== 'string' || !PIN_SIDES.has(side)) throw new ApiError(400, 'Invalid pin side');
    seen.add(name.toLowerCase());
    return { name, role, side };
  });
}

library.put('/components/:id/pins', requireUser, async (c) => {
  const id = pathId(c, 'id', NOT_FOUND);
  const pins = readPins((await readJson(c)).pins);
  const userId = c.var.user.id;
  const row = await c.env.DB.prepare(
    `UPDATE library_components SET pin_map = ? WHERE id = ? AND created_by = ? RETURNING ${COLUMNS}`
  )
    .bind(JSON.stringify({ pins }), id, userId, userId)
    .first<ComponentRow>();
  if (row) return c.json(componentBody(row));
  const seed = await c.env.DB.prepare(
    "SELECT 1 FROM library_components WHERE id = ? AND source = 'seed'"
  )
    .bind(id)
    .first();
  throw seed
    ? new ApiError(403, 'Catalog components have fixed pins')
    : new ApiError(404, NOT_FOUND);
});

/**
 * Read one of the browser's picture measurements.
 * @param form - Upload form
 * @param name - Field name
 * @returns A finite, non-negative number, or 0
 */
function measurement(form: FormData, name: string): number {
  const value = Number(form.get(name));
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : 0;
}

library.post('/components/:id/images', requireUser, async (c) => {
  const id = pathId(c, 'id', NOT_FOUND);
  const tooLarge = new ApiError(413, `Photos must be ${MAX_IMAGE_BYTES / 1000} KB or smaller`);
  // Checked before the body is read, so an oversized upload costs nothing.
  if (Number(c.req.header('content-length') ?? Infinity) > MAX_IMAGE_BYTES + 10_000) throw tooLarge;
  const form = await c.req.formData().catch(() => null);
  const file = form?.get('image');
  if (!form || !file || typeof file === 'string') throw new ApiError(400, 'No image provided');
  if (file.size > MAX_IMAGE_BYTES) throw tooLarge;
  const domain = form.get('domain') ?? 'photo';
  if (domain !== 'photo' && domain !== 'symbol') {
    throw new ApiError(400, "domain must be 'photo' or 'symbol'");
  }

  const image = cleanJpeg(new Uint8Array(await file.arrayBuffer()));
  if (!image) throw new ApiError(400, 'That file is not a JPEG photo');
  if (Math.min(image.width, image.height) < MIN_IMAGE_SIDE) {
    throw new ApiError(400, `The photo is too small. The shorter side must be at least ${MIN_IMAGE_SIDE} pixels.`);
  }
  if (Math.max(image.width, image.height) > MAX_IMAGE_SIDE) {
    throw new ApiError(400, `The photo is too large. The longer side must be at most ${MAX_IMAGE_SIDE} pixels.`);
  }

  const blurScore = measurement(form, 'blur_score');
  const brightness = measurement(form, 'brightness');
  const warnings: string[] = [];
  if (form.has('blur_score') && blurScore < 60) warnings.push('blurry');
  if (form.has('brightness') && brightness < 30) warnings.push('too_dark');
  if (brightness > 225) warnings.push('too_bright');
  const quality = { width: image.width, height: image.height, blur_score: blurScore, brightness, warnings };
  const consent = form.get('consent_shared') === '1';

  const userId = c.var.user.id;
  const store = d1ImageStore(c.env.DB);
  const key = crypto.randomUUID();
  // The row is claimed first, so an account at its limit never stores bytes.
  const row = await c.env.DB.prepare(
    `INSERT INTO component_images
       (library_component_id, uploaded_by, storage_key, domain, quality, consent_shared, created_at)
     SELECT id, ?, ?, ?, ?, ?, ? FROM library_components
     WHERE id = ? AND ${VISIBLE}
       AND (SELECT COUNT(*) FROM component_images WHERE uploaded_by = ?) < ?
     RETURNING id`
  )
    .bind(
      userId, key, domain, JSON.stringify(quality), consent ? 1 : 0, new Date().toISOString(),
      id, userId, userId, MAX_IMAGES_PER_ACCOUNT
    )
    .first<{ id: number }>();
  if (!row) {
    const exists = await c.env.DB.prepare(`SELECT 1 FROM library_components WHERE id = ? AND ${VISIBLE}`)
      .bind(id, userId)
      .first();
    throw exists
      ? new ApiError(413, `You have ${MAX_IMAGES_PER_ACCOUNT} photos, which is the limit. Remove one first.`)
      : new ApiError(404, NOT_FOUND);
  }
  try {
    await store.put(key, image.bytes);
  } catch (error) {
    await c.env.DB.prepare('DELETE FROM component_images WHERE id = ? AND uploaded_by = ?')
      .bind(row.id, userId)
      .run();
    throw error;
  }
  return c.json({ image: { id: row.id, domain, quality, consent_shared: consent }, warnings }, 201);
});

library.get('/images/:id', requireUser, async (c) => {
  const id = pathId(c, 'id', IMAGE_NOT_FOUND);
  const key = await c.env.DB.prepare(
    'SELECT storage_key FROM component_images WHERE id = ? AND uploaded_by = ?'
  )
    .bind(id, c.var.user.id)
    .first<string>('storage_key');
  const bytes = key === null ? null : await d1ImageStore(c.env.DB).get(key);
  if (!bytes) throw new ApiError(404, IMAGE_NOT_FOUND);
  return c.body(bytes.slice().buffer, 200, {
    'content-type': 'image/jpeg',
    'cache-control': 'private, max-age=86400, immutable',
    vary: 'Cookie',
  });
});

library.delete('/images/:id', requireUser, async (c) => {
  const id = pathId(c, 'id', IMAGE_NOT_FOUND);
  const key = await c.env.DB.prepare(
    'DELETE FROM component_images WHERE id = ? AND uploaded_by = ? RETURNING storage_key'
  )
    .bind(id, c.var.user.id)
    .first<string>('storage_key');
  if (key === null) throw new ApiError(404, IMAGE_NOT_FOUND);
  await d1ImageStore(c.env.DB).delete(key);
  return c.json({ ok: true });
});

/**
 * @file projects.ts
 * @description Project folders. Every query names the signed-in owner, and circuit saves are revision-checked.
 */

import { Hono } from 'hono';
import {
  MAX_ACCOUNT_STATE_BYTES,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  MAX_PROJECTS,
  MAX_STATE_BYTES,
} from './env';
import type { AppEnv } from './env';
import { ApiError, isRecord, pathId, readJson, text } from './http';

export const projects = new Hono<AppEnv>();

const NOT_FOUND = 'Folder not found';
const TOO_LARGE = 'Circuit state is too large to save';
const ACCOUNT_FULL = 'Your account is full. Delete a project you no longer need, then save again.';
const META = 'id, name, description, created_at, updated_at, revision';
/** The account's stored circuit bytes, leaving out the project being saved. */
const OTHER_BYTES =
  '(SELECT COALESCE(SUM(state_bytes), 0) FROM folders WHERE user_id = ? AND id <> ?)';
/** Room for the JSON around the circuit itself. */
const MAX_BODY = MAX_STATE_BYTES + 20_000;

/** Project details without the circuit. */
interface Folder {
  id: number;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
  revision: number;
}

/**
 * Check a folder name.
 * @param value - Raw request field
 * @returns Trimmed name
 */
function readName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new ApiError(400, 'A folder name is required');
  if (name.length > MAX_NAME_LENGTH) {
    throw new ApiError(400, `Folder name must be ${MAX_NAME_LENGTH} characters or fewer`);
  }
  return name;
}

/**
 * Check a circuit and turn it back into JSON for storage.
 * @param value - Raw `state` field
 * @returns JSON text and its size in bytes
 */
function readState(value: unknown): { json: string; bytes: number } {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) {
    throw new ApiError(400, 'A circuit needs lists of nodes and edges');
  }
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json).byteLength;
  if (bytes > MAX_STATE_BYTES) throw new ApiError(413, TOO_LARGE);
  return { json, bytes };
}

projects.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${META} FROM folders WHERE user_id = ? ORDER BY updated_at DESC, id DESC`
  )
    .bind(c.var.user.id)
    .all<Folder>();
  return c.json({ projects: results });
});

projects.post('/', async (c) => {
  const body = await readJson(c, MAX_BODY);
  const name = readName(body.name);
  const description = text(body.description, MAX_DESCRIPTION_LENGTH);
  const state = readState(body.state ?? { nodes: [], edges: [] });
  const now = new Date().toISOString();
  const userId = c.var.user.id;
  const folder = await c.env.DB.prepare(
    `INSERT INTO folders (user_id, name, description, state, state_bytes, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM folders WHERE user_id = ?) < ? AND ${OTHER_BYTES} + ? <= ?
     RETURNING ${META}`
  )
    .bind(
      userId, name, description, state.json, state.bytes, now, now,
      userId, MAX_PROJECTS, userId, 0, state.bytes, MAX_ACCOUNT_STATE_BYTES
    )
    .first<Folder>();
  if (!folder) throw new ApiError(413, ACCOUNT_FULL);
  return c.json(folder, 201);
});

projects.get('/:id', async (c) => {
  const id = pathId(c, 'id', NOT_FOUND);
  const row = await c.env.DB.prepare(
    `SELECT ${META}, state FROM folders WHERE id = ? AND user_id = ?`
  )
    .bind(id, c.var.user.id)
    .first<Folder & { state: string }>();
  if (!row) throw new ApiError(404, NOT_FOUND);
  const { state, ...folder } = row;
  // The circuit is already valid JSON. Splicing it in saves parsing up to 1 MB.
  const body = `${JSON.stringify(folder).slice(0, -1)},"state":${state}}`;
  return c.body(body, 200, { 'content-type': 'application/json' });
});

/**
 * Rename a project, save its circuit, or both.
 *
 * A circuit save carries the `revision` it was based on and a random `writer`
 * id for the page doing the saving. It is stored only when nobody else has saved
 * since. The writer check covers one case: the page's previous save reached the
 * database but the reply got lost, so its revision is one behind.
 */
projects.put('/:id', async (c) => {
  const id = pathId(c, 'id', NOT_FOUND);
  const userId = c.var.user.id;
  const body = await readJson(c, MAX_BODY);

  const set = ['updated_at = ?'];
  const values: (string | number)[] = [new Date().toISOString()];
  if ('name' in body) {
    set.push('name = ?');
    values.push(readName(body.name));
  }
  if ('description' in body) {
    set.push('description = ?');
    values.push(text(body.description, MAX_DESCRIPTION_LENGTH));
  }

  const where = ['id = ?', 'user_id = ?'];
  const conditions: (string | number)[] = [id, userId];
  const savesCircuit = 'state' in body;
  if (savesCircuit) {
    const { revision, writer } = body;
    if (typeof revision !== 'number' || typeof writer !== 'string' || !/^[\w-]{16,64}$/.test(writer)) {
      throw new ApiError(400, 'Reload the page before saving');
    }
    const state = readState(body.state);
    set.push('state = ?', 'state_bytes = ?', 'revision = revision + 1', 'writer = ?');
    values.push(state.json, state.bytes, writer);
    where.push('(revision = ? OR writer = ?)', `${OTHER_BYTES} + ? <= ?`);
    conditions.push(revision, writer, userId, id, state.bytes, MAX_ACCOUNT_STATE_BYTES);
  }
  if (set.length === 1) throw new ApiError(400, 'Nothing to update');

  const folder = await c.env.DB.prepare(
    `UPDATE folders SET ${set.join(', ')} WHERE ${where.join(' AND ')} RETURNING ${META}`
  )
    .bind(...values, ...conditions)
    .first<Folder>();
  if (folder) return c.json(folder);

  const current = await c.env.DB.prepare(
    `SELECT ${META}, writer FROM folders WHERE id = ? AND user_id = ?`
  )
    .bind(id, userId)
    .first<Folder & { writer: string | null }>();
  if (!current) throw new ApiError(404, NOT_FOUND);
  const { writer, ...project } = current;
  if (project.revision !== body.revision && writer !== body.writer) {
    throw new ApiError(409, 'This project was changed somewhere else', { project });
  }
  throw new ApiError(413, ACCOUNT_FULL);
});

projects.delete('/:id', async (c) => {
  const id = pathId(c, 'id', NOT_FOUND);
  const deleted = await c.env.DB.prepare(
    'DELETE FROM folders WHERE id = ? AND user_id = ? RETURNING id'
  )
    .bind(id, c.var.user.id)
    .first();
  if (!deleted) throw new ApiError(404, NOT_FOUND);
  return c.json({ ok: true });
});

/**
 * @file inventory.ts
 * @description A project's parts list. Every query goes through the owning project's user id.
 */

import { Hono } from 'hono';
import { MAX_INVENTORY_ITEMS, MAX_NAME_LENGTH } from './env';
import type { AppEnv } from './env';
import { ApiError, isRecord, pathId, readJson, text } from './http';

export const inventory = new Hono<AppEnv>();

const FOLDER_NOT_FOUND = 'Folder not found';
const ITEM_NOT_FOUND = 'Inventory item not found';
const COLUMNS = 'id, folder_id, designator, name_raw, qty, value, library_component_id';
/** Limits a query to one of the user's own folders. Parameters: folder id, user id. */
const OWN_FOLDER = 'folder_id = (SELECT id FROM folders WHERE id = ? AND user_id = ?)';
/** Keeps a component link only if the user may see the component. Parameters: component id, user id. */
const OWN_COMPONENT =
  "(SELECT id FROM library_components WHERE id = ? AND (source = 'seed' OR created_by = ?))";

/** One parts-list row as stored and returned. */
interface ItemRow {
  id: number;
  folder_id: number;
  designator: string;
  name_raw: string;
  qty: number;
  value: string;
  library_component_id: number | null;
}

/** One checked item from a request. */
interface Item {
  designator: string;
  name: string;
  qty: number;
  value: string;
  libraryId: number | null;
}

/**
 * Check one inventory item.
 * @param raw - Raw request item
 * @returns Clean item
 */
function readItem(raw: unknown): Item {
  const item = isRecord(raw) ? raw : {};
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  if (!name || name.length > MAX_NAME_LENGTH) {
    throw new ApiError(400, `Each item needs a name (${MAX_NAME_LENGTH} characters or fewer)`);
  }
  const qty = item.qty ?? 1;
  if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 999) {
    throw new ApiError(400, 'Quantity must be a whole number from 1 to 999');
  }
  const libraryId = item.library_component_id ?? null;
  if (libraryId !== null && (typeof libraryId !== 'number' || !Number.isInteger(libraryId))) {
    throw new ApiError(400, 'library_component_id must be an integer or null');
  }
  return { designator: text(item.designator, 24), name, qty, value: text(item.value, 64), libraryId };
}

/** Stop unless the folder belongs to the user. */
async function requireOwnFolder(db: D1Database, folderId: number, userId: number): Promise<void> {
  const own = await db
    .prepare('SELECT 1 FROM folders WHERE id = ? AND user_id = ?')
    .bind(folderId, userId)
    .first();
  if (!own) throw new ApiError(404, FOLDER_NOT_FOUND);
}

inventory.get('/:id/inventory', async (c) => {
  const folderId = pathId(c, 'id', FOLDER_NOT_FOUND);
  await requireOwnFolder(c.env.DB, folderId, c.var.user.id);
  const { results } = await c.env.DB.prepare(
    `SELECT ${COLUMNS} FROM project_inventory WHERE ${OWN_FOLDER} ORDER BY id`
  )
    .bind(folderId, c.var.user.id)
    .all<ItemRow>();
  return c.json({ items: results });
});

inventory.post('/:id/inventory', async (c) => {
  const folderId = pathId(c, 'id', FOLDER_NOT_FOUND);
  const userId = c.var.user.id;
  const body = await readJson(c, 200_000);
  const raw = body.items ?? [body];
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_INVENTORY_ITEMS) {
    throw new ApiError(400, `Send between 1 and ${MAX_INVENTORY_ITEMS} items`);
  }
  const items = raw.map(readItem);
  await requireOwnFolder(c.env.DB, folderId, userId);
  const now = new Date().toISOString();
  const insert = c.env.DB.prepare(
    `INSERT INTO project_inventory
       (folder_id, designator, name_raw, qty, value, library_component_id, created_at)
     SELECT id, ?, ?, ?, ?, ${OWN_COMPONENT}, ? FROM folders
     WHERE id = ? AND user_id = ?
       AND (SELECT COUNT(*) FROM project_inventory WHERE folder_id = folders.id) < ?
     RETURNING ${COLUMNS}`
  );
  const results = await c.env.DB.batch<ItemRow>(
    items.map((item) =>
      insert.bind(
        item.designator, item.name, item.qty, item.value, item.libraryId, userId, now,
        folderId, userId, MAX_INVENTORY_ITEMS
      )
    )
  );
  const created = results.flatMap(({ results: rows }) => rows);
  if (created.length === 0) {
    throw new ApiError(413, `A project can list up to ${MAX_INVENTORY_ITEMS} parts`);
  }
  return c.json({ items: created }, 201);
});

inventory.put('/:id/inventory/:itemId', async (c) => {
  const folderId = pathId(c, 'id', FOLDER_NOT_FOUND);
  const itemId = pathId(c, 'itemId', ITEM_NOT_FOUND);
  const userId = c.var.user.id;
  const patch = await readJson(c);
  await requireOwnFolder(c.env.DB, folderId, userId);
  const current = await c.env.DB.prepare(
    `SELECT ${COLUMNS} FROM project_inventory WHERE id = ? AND ${OWN_FOLDER}`
  )
    .bind(itemId, folderId, userId)
    .first<ItemRow>();
  if (!current) throw new ApiError(404, ITEM_NOT_FOUND);
  const item = readItem({ ...current, name: current.name_raw, ...patch });
  const updated = await c.env.DB.prepare(
    `UPDATE project_inventory
     SET designator = ?, name_raw = ?, qty = ?, value = ?, library_component_id = ${OWN_COMPONENT}
     WHERE id = ? AND ${OWN_FOLDER} RETURNING ${COLUMNS}`
  )
    .bind(item.designator, item.name, item.qty, item.value, item.libraryId, userId, itemId, folderId, userId)
    .first<ItemRow>();
  if (!updated) throw new ApiError(404, ITEM_NOT_FOUND);
  return c.json(updated);
});

inventory.delete('/:id/inventory/:itemId', async (c) => {
  const folderId = pathId(c, 'id', FOLDER_NOT_FOUND);
  const itemId = pathId(c, 'itemId', ITEM_NOT_FOUND);
  await requireOwnFolder(c.env.DB, folderId, c.var.user.id);
  const deleted = await c.env.DB.prepare(
    `DELETE FROM project_inventory WHERE id = ? AND ${OWN_FOLDER} RETURNING id`
  )
    .bind(itemId, folderId, c.var.user.id)
    .first();
  if (!deleted) throw new ApiError(404, ITEM_NOT_FOUND);
  return c.json({ ok: true });
});

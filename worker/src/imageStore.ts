/**
 * @file imageStore.ts
 * @description Where photo bytes live. Swap d1ImageStore for an R2 version without touching the routes.
 */

/** Minimal byte storage, shaped so that R2's put, get and delete fit it directly. */
export interface ImageStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

/**
 * Keep photos in D1.
 *
 * Stored as base64 text, because D1 returns a BLOB column as a JSON list of
 * numbers, which costs several times more CPU to read back.
 * @param db - Database binding
 * @returns Image store
 */
export function d1ImageStore(db: D1Database): ImageStore {
  return {
    async put(key, bytes) {
      let binary = '';
      for (let i = 0; i < bytes.length; i += 32_768) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 32_768));
      }
      await db
        .prepare('INSERT INTO image_blobs (storage_key, data) VALUES (?, ?)')
        .bind(key, btoa(binary))
        .run();
    },
    async get(key) {
      const data = await db
        .prepare('SELECT data FROM image_blobs WHERE storage_key = ?')
        .bind(key)
        .first<string>('data');
      return data === null ? null : Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    },
    async delete(key) {
      await db.prepare('DELETE FROM image_blobs WHERE storage_key = ?').bind(key).run();
    },
  };
}

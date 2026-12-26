/**
 * @file imageStore.ts
 * @description Where photo bytes live. Swap d1ImageStore for an R2 version without touching the routes.
 */

// In the runtime, but not yet in TypeScript's library.
declare global {
  interface Uint8Array {
    toBase64(): string;
  }
  interface Uint8ArrayConstructor {
    fromBase64(text: string): Uint8Array<ArrayBuffer>;
  }
}

/** Minimal byte storage, shaped so that R2's put, get and delete fit it directly. */
export interface ImageStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
  delete(key: string): Promise<void>;
}

/**
 * Keep photos in D1.
 *
 * Stored as base64 text, because D1 returns a BLOB column as a JSON list of
 * numbers, which costs several times more CPU to read back. The conversion must be
 * the built-in one: a loop over the characters alone takes 70 ms for a large photo.
 * @param db - Database binding
 * @returns Image store
 */
export function d1ImageStore(db: D1Database): ImageStore {
  return {
    async put(key, bytes) {
      await db
        .prepare('INSERT INTO image_blobs (storage_key, data) VALUES (?, ?)')
        .bind(key, bytes.toBase64())
        .run();
    },
    async get(key) {
      const data = await db
        .prepare('SELECT data FROM image_blobs WHERE storage_key = ?')
        .bind(key)
        .first<string>('data');
      return data === null ? null : Uint8Array.fromBase64(data);
    },
    async delete(key) {
      await db.prepare('DELETE FROM image_blobs WHERE storage_key = ?').bind(key).run();
    },
  };
}

/**
 * @file password.ts
 * @description Password checking for a server that has 10 ms of CPU per request.
 *
 * A sound password hash is slow on purpose and does not fit in that budget, so
 * the slow part runs in the browser: PBKDF2-HMAC-SHA256, 600,000 rounds, with a
 * random salt per account. The browser sends the 32-byte result, never the
 * password, and the server keeps only a SHA-256 digest of it.
 *
 * Someone who steals the database must still run all 600,000 rounds for every
 * guess, exactly as if the server had hashed the password itself. A stolen
 * digest cannot be used to sign in, because signing in needs the value before
 * the digest.
 */

/** Rounds for new accounts: the OWASP minimum for PBKDF2-HMAC-SHA256. */
export const PASSWORD_ITERATIONS = 600_000;

const encoder = new TextEncoder();

/**
 * Hex-encode bytes.
 * @param bytes - Raw bytes
 * @returns Lowercase hex
 */
export function toHex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Decode a fixed-length hex field.
 * @param value - Raw request field
 * @param length - Expected number of bytes
 * @returns The bytes, or null when the field is malformed
 */
export function fromHex(value: unknown, length: number): Uint8Array | null {
  if (typeof value !== 'string' || !new RegExp(`^[0-9a-f]{${length * 2}}$`).test(value)) {
    return null;
  }
  return Uint8Array.from(value.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

/**
 * Digest the key the browser derived, for storage.
 * @param passwordKey - 32-byte PBKDF2 output
 * @returns Hex digest
 */
export async function verifierFor(passwordKey: Uint8Array): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', passwordKey));
}

/**
 * Compare two digests without leaking where they differ.
 * @param a - Hex digest
 * @param b - Hex digest
 * @returns True when equal
 */
export function sameDigest(a: string, b: string): boolean {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  return left.byteLength === right.byteLength && crypto.subtle.timingSafeEqual(left, right);
}

/**
 * Keyed hash used for session tokens and for the salts of unknown emails.
 * @param secret - SESSION_SECRET
 * @param message - Text to sign, prefixed with its purpose
 * @returns Hex HMAC-SHA256
 */
export async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

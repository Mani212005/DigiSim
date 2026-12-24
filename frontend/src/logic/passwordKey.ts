/**
 * @file passwordKey.ts
 * @description Turns a password into the key DigiSim signs in with, on this device. The slow
 * hashing runs here because the server has only 10 ms of CPU time per request, so the
 * password itself is never sent. See worker/src/password.ts for the server half.
 */

/** Rounds for new accounts, and the fewest this browser agrees to. Matches the server. */
export const PASSWORD_ITERATIONS = 600_000;
export const MIN_PASSWORD_LENGTH = 8;

/** Hex-encode bytes. */
const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * Make a random salt for a new account.
 * @returns 16 bytes as hex
 */
export function newSalt(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(16)));
}

/**
 * Derive the sign-in key with PBKDF2-HMAC-SHA256.
 * @param password - What the person typed
 * @param salt - The account's salt as hex
 * @param iterations - Rounds the account was created with
 * @returns 32-byte key as hex
 * @throws When asked for fewer rounds than is safe, so a tampered reply cannot weaken the hash
 */
export async function derivePasswordKey(
  password: string,
  salt: string,
  iterations: number
): Promise<string> {
  if (iterations < PASSWORD_ITERATIONS) throw new Error('Sign-in is not safe right now. Try again later.');
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = Uint8Array.from(salt.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations },
    material,
    256
  );
  return toHex(new Uint8Array(bits));
}

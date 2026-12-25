/**
 * @file bench-sign-in.mjs
 * @description Times password hashing inside the local Workers runtime, next to what DigiSim does instead.
 *
 * Worker clocks stand still while code runs, so each case is timed from outside
 * and the time of an empty request is subtracted. Run: npm run bench:sign-in
 */

import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const script = `
import { pbkdf2Sync, scryptSync } from 'node:crypto';
const password = new TextEncoder().encode('correct horse battery staple');
const salt = new Uint8Array(16).fill(7);
const pbkdf2 = async (iterations) => {
  const key = await crypto.subtle.importKey('raw', password, 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
};
const cases = {
  empty: () => {},
  'pbkdf2-100k': () => pbkdf2(100_000),
  'pbkdf2-600k': () => pbkdf2(600_000),
  'pbkdf2-600k-node': () => pbkdf2Sync(password, salt, 600_000, 32, 'sha256'),
  'scrypt-16mb-p5': () => scryptSync(password, salt, 32, { N: 2 ** 14, r: 8, p: 5, maxmem: 2 ** 27 }),
  digisim: async () => {
    const digest = await crypto.subtle.digest('SHA-256', salt);
    const key = await crypto.subtle.importKey('raw', password, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    await crypto.subtle.sign('HMAC', key, digest);
  },
};
export default {
  async fetch(request) {
    try {
      await cases[new URL(request.url).pathname.slice(1)]();
      return new Response('ok');
    } catch (error) {
      return new Response(String(error));
    }
  },
};`;

const labels = {
  'pbkdf2-100k': 'PBKDF2, 100,000 rounds (6x under the OWASP minimum)',
  'pbkdf2-600k': 'PBKDF2, 600,000 rounds, Web Crypto',
  'pbkdf2-600k-node': 'PBKDF2, 600,000 rounds, node:crypto',
  'scrypt-16mb-p5': 'scrypt, N=2^14 r=8 p=5 (OWASP minimum)',
  digisim: 'DigiSim server side: SHA-256 plus HMAC',
};

const mf = new Miniflare(
  convertV4MiniflareOptions({ modules: true, script, compatibilityDate: '2026-12-01' })
);

/** Median milliseconds for one case, or the runtime's refusal. */
async function time(name, runs = 15) {
  const samples = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const answer = await (await mf.dispatchFetch(`http://bench/${name}`)).text();
    if (answer !== 'ok') return answer;
    samples.push(performance.now() - start);
  }
  return samples.sort((a, b) => a - b)[Math.floor(runs / 2)];
}

await time('empty');
const base = await time('empty', 51);
for (const [name, label] of Object.entries(labels)) {
  const result = await time(name);
  const shown = typeof result === 'string' ? result : `${Math.max(0, result - base).toFixed(1)} ms`;
  console.log(`${label.padEnd(54)} ${shown}`);
}
await mf.dispose();

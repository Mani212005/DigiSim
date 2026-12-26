/**
 * @file fuzzy.ts
 * @description Token-set similarity for library search, matching the scores of rapidfuzz's token_set_ratio.
 */

/** Longest common subsequence length of two short strings. */
function commonLength(a: string, b: string): number {
  let previous = new Array<number>(b.length + 1).fill(0);
  for (const char of a) {
    const row = [0];
    for (let j = 1; j <= b.length; j += 1) {
      row.push(
        char === b[j - 1]
          ? (previous[j - 1] ?? 0) + 1
          : Math.max(previous[j] ?? 0, row[j - 1] ?? 0)
      );
    }
    previous = row;
  }
  return previous[b.length] ?? 0;
}

/** Similarity of two strings from 0 to 100. */
function ratio(a: string, b: string): number {
  const total = a.length + b.length;
  return total === 0 ? 100 : (200 * commonLength(a, b)) / total;
}

/**
 * Score two phrases by the words they share, ignoring order and repeats.
 * @param a - First phrase
 * @param b - Second phrase
 * @returns 0 to 100, where 100 means one phrase's words are all in the other
 */
export function tokenSetRatio(a: string, b: string): number {
  const left = new Set(a.split(/\s+/).filter(Boolean));
  const right = new Set(b.split(/\s+/).filter(Boolean));
  if (left.size === 0 || right.size === 0) return 0;
  const shared = [...left].filter((word) => right.has(word)).sort().join(' ');
  const onlyLeft = [...left].filter((word) => !right.has(word)).sort().join(' ');
  const onlyRight = [...right].filter((word) => !left.has(word)).sort().join(' ');
  if (shared && (!onlyLeft || !onlyRight)) return 100;
  const withLeft = [shared, onlyLeft].filter(Boolean).join(' ');
  const withRight = [shared, onlyRight].filter(Boolean).join(' ');
  if (!shared) return ratio(withLeft, withRight);
  return Math.max(ratio(shared, withLeft), ratio(shared, withRight), ratio(withLeft, withRight));
}

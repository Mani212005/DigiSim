/**
 * @file nextOption.ts
 * @description Moving through tiles and buttons that lie in rows with the arrow keys.
 */

export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';
export type Place = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/**
 * The option an arrow key leads to. Left and right follow the reading order; up and down go to the
 * nearest one in the next row, and past the last row to the other end.
 * @param places - Where the options are, in reading order
 * @param current - The option now, or -1 for none
 * @param key - Arrow key
 * @returns The new option, or -1 when there are none
 */
export function nextOption(places: Place[], current: number, key: ArrowKey): number {
  const isForward = key === 'ArrowDown' || key === 'ArrowRight';
  const last = places.length - 1;
  const from = places[current];
  if (!from) return isForward ? Math.min(0, last) : last;
  if (key === 'ArrowLeft' || key === 'ArrowRight') return (current + (isForward ? 1 : last)) % places.length;

  const middle = (from.left + from.right) / 2;
  const away = places
    .map(({ left, right, top, bottom }, index) => ({
      index,
      rows: isForward ? top - from.bottom : from.top - bottom,
      side: Math.abs((left + right) / 2 - middle),
    }))
    .filter(({ index, rows }) => index !== current && rows >= 0);
  if (away.length === 0) return isForward ? 0 : last;
  const nearest = Math.min(...away.map(({ rows }) => rows));
  // Tiles and buttons in one row may differ a little in height.
  const row = away.filter(({ rows }) => rows < nearest + 20);
  return row.reduce((best, one) => (one.side < best.side ? one : best)).index;
}

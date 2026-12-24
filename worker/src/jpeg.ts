/**
 * @file jpeg.ts
 * @description Checks an uploaded JPEG and removes hidden metadata without decoding the picture.
 */

/** A cleaned picture and its size. */
export interface CleanJpeg {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * Walk the JPEG header, dropping metadata blocks.
 *
 * Phone photos carry the place they were taken. The browser re-encodes photos
 * before upload, and this removes whatever another client left in: every APP1 to
 * APP15 block (EXIF, GPS, XMP) and comments.
 * @param input - Uploaded bytes
 * @returns The cleaned picture, or null when it is not a readable JPEG
 */
export function cleanJpeg(input: Uint8Array): CleanJpeg | null {
  if (input[0] !== 0xff || input[1] !== 0xd8) return null;
  const kept: Uint8Array[] = [input.subarray(0, 2)];
  let size: { width: number; height: number } | null = null;
  let at = 2;
  while (at + 4 <= input.length) {
    const marker = input[at + 1] ?? 0;
    if (input[at] !== 0xff) return null;
    const length = ((input[at + 2] ?? 0) << 8) | (input[at + 3] ?? 0);
    const end = at + 2 + length;
    if (length < 2 || end > input.length) return null;
    // Start of scan: the rest is picture data.
    if (marker === 0xda) {
      if (!size) return null;
      kept.push(input.subarray(at));
      const bytes = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0));
      let offset = 0;
      for (const part of kept) {
        bytes.set(part, offset);
        offset += part.length;
      }
      return { bytes, ...size };
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      size = {
        height: ((input[at + 5] ?? 0) << 8) | (input[at + 6] ?? 0),
        width: ((input[at + 7] ?? 0) << 8) | (input[at + 8] ?? 0),
      };
    }
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) kept.push(input.subarray(at, end));
    at = end;
  }
  return null;
}

/**
 * @file photoUpload.ts
 * @description Shrinks a photo for upload and measures how usable it is. Drawing it again also
 * drops hidden details such as where it was taken.
 */

/** Limits shared with worker/src/env.ts. */
const MAX_BYTES = 300_000;
const MAX_SIDE = 1280;

/** A photo ready to upload. */
export interface PreparedPhoto {
  file: Blob;
  /** Sharpness: variance of the Laplacian. Under 60 looks blurry. */
  blurScore: number;
  /** Average brightness, 0 to 255. */
  brightness: number;
}

/**
 * Measure sharpness and brightness.
 * @param pixels - RGBA pixels
 * @returns Blur score and average brightness
 */
export function measurePhoto({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>): {
  blurScore: number;
  brightness: number;
} {
  const gray = new Float32Array(width * height);
  let total = 0;
  for (let i = 0; i < gray.length; i += 1) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    total += gray[i];
  }
  let sum = 0;
  let squares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const edge = gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * gray[i];
      sum += edge;
      squares += edge * edge;
      count += 1;
    }
  }
  const mean = count ? sum / count : 0;
  return {
    blurScore: count ? squares / count - mean * mean : 0,
    brightness: gray.length ? total / gray.length : 0,
  };
}

/**
 * Resize and compress a photo until it fits the upload limit.
 * @param source - File the person chose
 * @returns JPEG and its measurements
 * @throws When the browser cannot read the file or it will not fit
 */
export async function preparePhoto(source: Blob): Promise<PreparedPhoto> {
  const image = await createImageBitmap(source).catch(() => {
    throw new Error('This browser cannot read that file as a photo');
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot prepare the photo');
  // JPEG has no transparency. White keeps line drawings readable.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const measurements = measurePhoto(context.getImageData(0, 0, canvas.width, canvas.height));
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const file = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', quality);
    });
    if (file && file.size <= MAX_BYTES) return { file, ...measurements };
  }
  throw new Error('That photo is too detailed to store. Crop it and try again.');
}

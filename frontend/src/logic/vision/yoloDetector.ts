/**
 * @file yoloDetector.ts
 * @description Client-side WASM YOLO inference engine using onnxruntime-web.
 * Loads a circuit detection ONNX, letterboxes inputs to its declared tensor size,
 * WebAssembly inference, NMS post-processing, and maps classes to DigiSim node types.
 */

import * as ort from 'onnxruntime-web';
import type { YoloDetection, YoloImageTransform } from '../../types';
import {
  YOLO_CLASS_ALIASES,
  YOLO_CLASS_MAP,
  YOLO_CLASS_NAMES,
  YOLO_LEGACY_CLASS_NAMES,
} from './yoloClassMap.generated';

export { YOLO_CLASS_ALIASES, YOLO_CLASS_MAP, YOLO_CLASS_NAMES, YOLO_LEGACY_CLASS_NAMES };

const DEFAULT_MODEL_URL = `${process.env.PUBLIC_URL ?? ''}/models/digisim-circuit.onnx`;
const MODEL_LOAD_ERROR = 'Browser circuit model unavailable. Use Upload image for server detection or install a circuit detector ONNX.';
const MODEL_FORMAT_ERROR = 'The browser model is incompatible. Install a DigiSim circuit detector ONNX.';

/**
 * Pick the class table for a supported circuit model output.
 * @param numClasses - Number of class scores per prediction
 * @returns The class names indexed by YOLO class id
 */
export function classNamesForModel(numClasses: number): readonly string[] {
  if (numClasses === YOLO_LEGACY_CLASS_NAMES.length) return YOLO_LEGACY_CLASS_NAMES;
  // The 14-class Tier A export ends at XNOR, before the analog classes.
  if (numClasses === 14 || numClasses === YOLO_CLASS_NAMES.length) {
    return YOLO_CLASS_NAMES.slice(0, numClasses);
  }
  throw new Error(MODEL_FORMAT_ERROR);
}

/** Calculate Intersection over Union (IoU) between two bounding boxes. */
function calculateIoU(a: YoloDetection, b: YoloDetection): number {
  const interX1 = Math.max(a.x1, b.x1);
  const interY1 = Math.max(a.y1, b.y1);
  const interX2 = Math.min(a.x2, b.x2);
  const interY2 = Math.min(a.y2, b.y2);

  const interWidth = Math.max(0, interX2 - interX1);
  const interHeight = Math.max(0, interY2 - interY1);
  const interArea = interWidth * interHeight;

  const areaA = (a.x2 - a.x1) * (a.y2 - a.y1);
  const areaB = (b.x2 - b.x1) * (b.y2 - b.y1);

  const unionArea = areaA + areaB - interArea;
  return unionArea > 0 ? interArea / unionArea : 0;
}

/** Perform Non-Maximum Suppression (NMS) to eliminate duplicate overlapping boxes. */
export function applyNMS(detections: YoloDetection[], iouThreshold = 0.45): YoloDetection[] {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept: YoloDetection[] = [];

  for (const det of sorted) {
    let keep = true;
    for (const existing of kept) {
      if (calculateIoU(det, existing) > iouThreshold) {
        keep = false;
        break;
      }
    }
    if (keep) {
      kept.push(det);
    }
  }

  return kept;
}

/**
 * Compute the resized content rectangle for Ultralytics-style letterboxing.
 * @param width - Original image width
 * @param height - Original image height
 * @param inputWidth - ONNX input width
 * @param inputHeight - ONNX input height
 * @returns Content dimensions and top-left padding in model pixels
 */
function letterbox(
  width: number,
  height: number,
  inputWidth: number,
  inputHeight: number,
): YoloImageTransform {
  const scale = Math.min(inputWidth / width, inputHeight / height);
  const resizedWidth = Math.max(1, Math.round(width * scale));
  const resizedHeight = Math.max(1, Math.round(height * scale));
  return {
    resizedWidth,
    resizedHeight,
    left: Math.floor((inputWidth - resizedWidth) / 2),
    top: Math.floor((inputHeight - resizedHeight) / 2),
  };
}

/**
 * Letterbox and normalize an image into an NCHW float tensor for inference.
 * @param source - Decoded schematic image
 * @param inputWidth - ONNX input width
 * @param inputHeight - ONNX input height
 * @returns Tensor for the model and original image dimensions
 */
function preprocessImage(source: HTMLImageElement, inputWidth: number, inputHeight: number) {
  const width = source.naturalWidth;
  const height = source.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = inputWidth;
  canvas.height = inputHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The browser could not prepare the schematic image.');

  const { left, top, resizedWidth, resizedHeight } = letterbox(width, height, inputWidth, inputHeight);
  ctx.fillStyle = 'rgb(114 114 114)';
  ctx.fillRect(0, 0, inputWidth, inputHeight);
  ctx.drawImage(source, left, top, resizedWidth, resizedHeight);
  const { data } = ctx.getImageData(0, 0, inputWidth, inputHeight);
  const imageSize = inputWidth * inputHeight;
  const rgb = new Float32Array(3 * imageSize);
  for (let i = 0; i < imageSize; i++) {
    rgb[i] = data[i * 4] / 255;
    rgb[i + imageSize] = data[i * 4 + 1] / 255;
    rgb[i + 2 * imageSize] = data[i * 4 + 2] / 255;
  }

  return { tensor: new ort.Tensor('float32', rgb, [1, 3, inputHeight, inputWidth]), width, height };
}

/**
 * Decode a YOLO [1, 4 + numClasses, numBoxes] tensor into NMS-filtered detections.
 * @param outputTensor - Raw model output
 * @param origW - Original image width in pixels
 * @param origH - Original image height in pixels
 * @param confidenceThreshold - Minimum class score
 * @param inputWidth - ONNX input width
 * @param inputHeight - ONNX input height
 * @returns Detections in original image space
 */
export function decodeYoloOutput(
  outputTensor: ort.Tensor,
  origW: number,
  origH: number,
  confidenceThreshold: number,
  inputWidth = 640,
  inputHeight = 640,
): YoloDetection[] {
  const [batch, numChannels, numBoxes] = outputTensor.dims;
  const rawData = outputTensor.data;
  if (outputTensor.dims.length !== 3 || batch !== 1 || !(rawData instanceof Float32Array)) {
    throw new Error(MODEL_FORMAT_ERROR);
  }
  const classNames = classNamesForModel(numChannels - 4);
  const { left, top, resizedWidth, resizedHeight } = letterbox(origW, origH, inputWidth, inputHeight);
  const detections: YoloDetection[] = [];

  for (let i = 0; i < numBoxes; i++) {
    let confidence = 0;
    let classIndex = 0;
    for (let j = 0; j < classNames.length; j++) {
      const score = rawData[(4 + j) * numBoxes + i];
      if (score > confidence) {
        confidence = score;
        classIndex = j;
      }
    }
    if (confidence < confidenceThreshold) continue;

    const className = classNames[classIndex];
    const x = (rawData[i] - left) * origW / resizedWidth;
    const y = (rawData[numBoxes + i] - top) * origH / resizedHeight;
    const width = rawData[2 * numBoxes + i] * origW / resizedWidth;
    const height = rawData[3 * numBoxes + i] * origH / resizedHeight;
    detections.push({
      className,
      nodeType: YOLO_CLASS_MAP[className],
      confidence,
      x,
      y,
      width,
      height,
      x1: x - width / 2,
      y1: y - height / 2,
      x2: x + width / 2,
      y2: y + height / 2,
    });
  }

  return applyNMS(detections);
}

/** YOLO circuit detector backed by an ONNX Runtime WASM session. */
export class YoloCircuitDetector {
  private session: ort.InferenceSession | null = null;

  /**
   * Create a detector for a circuit ONNX asset.
   * @param modelUrl - URL of the model
   */
  constructor(private readonly modelUrl = DEFAULT_MODEL_URL) {}

  /** Load the model or report that the asset/runtime is unavailable. */
  async init(): Promise<void> {
    try {
      ort.env.wasm.numThreads = 1;
      this.session = await ort.InferenceSession.create(this.modelUrl, {
        executionProviders: ['wasm'],
      });
    } catch {
      throw new Error(MODEL_LOAD_ERROR);
    }
  }

  /**
   * Detect symbols in a schematic image.
   * @param source - Image URL or data URI
   * @param confidenceThreshold - Minimum class score
   * @returns Model detections in the image coordinate system
   */
  async detect(source: string, confidenceThreshold = 0.50): Promise<YoloDetection[]> {
    if (!this.session) throw new Error(MODEL_LOAD_ERROR);
    const [input] = this.session.inputMetadata;
    if (!input?.isTensor || input.type !== 'float32' || input.shape.length !== 4) {
      throw new Error(MODEL_FORMAT_ERROR);
    }
    const [batch, channels, inputHeight, inputWidth] = input.shape;
    if (batch !== 1 || channels !== 3 || typeof inputHeight !== 'number' || inputHeight < 1 ||
        typeof inputWidth !== 'number' || inputWidth < 1 || this.session.outputNames.length !== 1) {
      throw new Error(MODEL_FORMAT_ERROR);
    }

    const image = new Image();
    image.src = source;
    await image.decode().catch(() => { throw new Error('The browser could not read the schematic image.'); });
    const { tensor, width, height } = preprocessImage(image, inputWidth, inputHeight);
    const results = await this.session.run({ [input.name]: tensor }).catch(() => {
      throw new Error('Browser inference failed. Use Upload image for server detection.');
    });
    const output = results[this.session.outputNames[0]];
    if (!output) throw new Error(MODEL_FORMAT_ERROR);
    return decodeYoloOutput(output, width, height, confidenceThreshold, inputWidth, inputHeight);
  }
}

let loadingDetector: Promise<YoloCircuitDetector> | undefined;

/**
 * Load and share the default detector across browser uploads.
 * @returns The initialized model
 */
export function getDetector(): Promise<YoloCircuitDetector> {
  if (!loadingDetector) {
    const detector = new YoloCircuitDetector();
    loadingDetector = detector.init().then(() => detector).catch((error: unknown) => {
      loadingDetector = undefined;
      throw error;
    });
  }
  return loadingDetector;
}

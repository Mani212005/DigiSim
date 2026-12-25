/**
 * @file netlistGenerator.ts
 * @description Converts browser-detected symbol boxes into canvas components.
 */

import type { CircuitComponent, GeneratedCircuit, YoloDetection } from '../../types';
import { ensureStandardCellsSeeded } from '../library/standardCells';
import { buildDetectedCircuit, IMPORT_SYMBOLS } from './circuitImport';

/**
 * Place detected symbols without wires. The browser model finds symbols only; reading the
 * wires in a picture needs the server's net tracing.
 * @param detections - Browser detector results in image coordinates
 * @returns The canvas nodes and no edges
 */
export function generateNetlistFromDetections(detections: YoloDetection[]): GeneratedCircuit {
  const components = [...detections].sort((a, b) => a.x - b.x)
    .flatMap<CircuitComponent>((det, index) => {
      if (det.nodeType === 'junction') return [];
      return [{
        id: String(index + 1),
        type: det.nodeType,
        label: `${IMPORT_SYMBOLS[det.nodeType].label} ${index + 1}`,
        x: Math.round(det.x1),
        y: Math.round(det.y1),
        confidence: det.confidence,
      }];
    });

  let id = 0;
  return buildDetectedCircuit(
    { status: 'ok', components, connections: [], detections: [] },
    () => String(++id),
    ensureStandardCellsSeeded(),
  );
}

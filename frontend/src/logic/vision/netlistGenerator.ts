/**
 * @file netlistGenerator.ts
 * @description Converts browser-detected symbol boxes into canvas components.
 */

import type { CircuitComponent, CircuitConnection, GeneratedCircuit, YoloDetection } from '../../types';
import { ensureStandardCellsSeeded } from '../library/standardCells';
import { buildDetectedCircuit, IMPORT_SYMBOLS } from './circuitImport';

/**
 * Place detected symbols. The box-only gate heuristic is limited to gate-level diagrams.
 * Transistor and analog diagrams need the server's traced pin nets to place wires.
 * @param detections - Browser detector results in image coordinates
 * @returns The canvas nodes and any guessed gate wires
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

  const connections: CircuitConnection[] = [];
  if (!components.some(({ type }) => IMPORT_SYMBOLS[type].analog)) {
    const inputs = components.filter(({ type }) => type === 'input');
    const outputs = components.filter(({ type }) => type === 'output');
    const gates = components.filter(({ type }) => IMPORT_SYMBOLS[type].inputs && IMPORT_SYMBOLS[type].outputs);

    if (inputs.length > 0) {
      gates.forEach((gate, index) => {
        IMPORT_SYMBOLS[gate.type].inputs?.slice(0, inputs.length).forEach((port, portIndex) => {
          if (port === 'a' || port === 'b') {
            connections.push({
              from: inputs[(index + portIndex) % inputs.length].id,
              to: gate.id,
              fromPort: 'output',
              toPort: port,
            });
          }
        });
      });
    }

    const sources = gates.length > 0 ? gates : inputs;
    if (sources.length > 0) {
      outputs.forEach((output, index) => {
        connections.push({
          from: sources[index % sources.length].id,
          to: output.id,
          fromPort: 'output',
          toPort: null,
        });
      });
    }
  }

  let id = 0;
  return buildDetectedCircuit(
    { status: 'ok', components, connections, detections: [] },
    () => String(++id),
    ensureStandardCellsSeeded(),
  );
}

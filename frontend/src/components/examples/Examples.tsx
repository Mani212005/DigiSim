/**
 * @file Examples.tsx
 * @description Ready circuits to start from, each with a picture of what is in it.
 */

import React from 'react';
import type { SampleCircuit } from '../../types';
import { Dialog } from '../../ui/Dialog';
import { CircuitDrawing } from './CircuitDrawing';
import { SAMPLE_CIRCUITS } from './sampleCircuits';
import './examples.css';

interface ExamplesProps {
  onClose: () => void;
  onOpen: (circuit: SampleCircuit) => void;
}

/** The window with the examples. */
export function Examples({ onClose, onOpen }: ExamplesProps): React.ReactElement {
  return (
    <Dialog title="Examples" size="wide" onClose={onClose}>
      <ul className="dialog__body examples">
        {SAMPLE_CIRCUITS.map((circuit) => (
          <li key={circuit.id}>
            <button type="button" className="example" onClick={() => onOpen(circuit)}>
              <CircuitDrawing nodes={circuit.nodes} edges={circuit.edges} />
              <strong>{circuit.title}</strong>
              <span>{circuit.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

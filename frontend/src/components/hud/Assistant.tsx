/**
 * @file Assistant.tsx
 * @description Three things that save some work: a small circuit to start from, the parts put in rows,
 * and first widths for transistors from a rule of thumb.
 */

import React from 'react';
import type { SampleCircuit } from '../../types';
import { Dialog } from '../../ui/Dialog';
import { CircuitDrawing } from '../examples/CircuitDrawing';
import '../examples/examples.css';
import { START_CIRCUITS } from './startCircuits';
import './Assistant.css';

interface AssistantProps {
  onClose: () => void;
  onOpen: (circuit: SampleCircuit) => void;
  /** Left out while there is nothing to arrange. */
  onArrange?: () => void;
}

/**
 * Channel length of each process, and how much wider the PMOS has to be, because it carries less
 * current at the same width. The NMOS is ten lengths wide.
 */
const PROCESSES: [name: string, length: number, ratio: number][] = [
  ['180 nm', 0.18, 3],
  ['90 nm', 0.09, 2.5],
  ['28 nm', 0.028, 2],
];
const LENGTHS_WIDE = 10;
const micrometres = (width: number): string => `${Number(width.toFixed(2))} µm`;

/** The window of the assistant. */
export function Assistant({ onClose, onOpen, onArrange }: AssistantProps): React.ReactElement {
  return (
    <Dialog title="Assistant" size="wide" onClose={onClose}>
      <div className="dialog__body assistant">
        <section aria-labelledby="assistant-start">
          <h3 id="assistant-start">Start with a small circuit</h3>
          <ul className="examples">
            {START_CIRCUITS.map((circuit) => (
              <li key={circuit.id}>
                <button type="button" className="example" onClick={() => onOpen(circuit)}>
                  <CircuitDrawing nodes={circuit.nodes} edges={circuit.edges} />
                  <strong>{circuit.title}</strong>
                  <span>{circuit.description}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="assistant__arrange" aria-labelledby="assistant-arrange">
          <div>
            <h3 id="assistant-arrange">Put the parts in rows</h3>
            <p>Four parts to a row. The wires follow, and undo takes it back.</p>
          </div>
          <button type="button" className="dialog__button" disabled={!onArrange} onClick={onArrange}>Arrange</button>
        </section>

        <section aria-labelledby="assistant-widths">
          <h3 id="assistant-widths">First widths for transistors</h3>
          <p>A rule of thumb: the NMOS ten lengths wide, the PMOS wider because it carries less current.</p>
          <table>
            <thead>
              <tr><th>Process</th><th>NMOS</th><th>PMOS</th></tr>
            </thead>
            <tbody>
              {PROCESSES.map(([name, length, ratio]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{micrometres(length * LENGTHS_WIDE)}</td>
                  <td>{micrometres(length * LENGTHS_WIDE * ratio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </Dialog>
  );
}

/**
 * @file TableSheet.tsx
 * @description The truth table on the canvas. The row that holds now is marked, and a click on a row
 * sets the inputs to it.
 */

import React, { useMemo, useState } from 'react';
import { withoutResults } from '../../logic/simulation/liveState';
import type { DigiEdge, DigiNode } from '../../types';
import { wordsFor } from '../graph/withUnit';
import { findCases } from './cases';

interface TableSheetProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  onSetInput: (id: string, value: 0 | 1) => void;
}

/** What the table depends on: the circuit as the user made it, not what is running in it. */
const circuitKey = (nodes: DigiNode[], edges: DigiEdge[]): string =>
  JSON.stringify([
    withoutResults(nodes).map(({ id, type, data }) => [id, type, data]),
    edges.map(({ source, sourceHandle, target, targetHandle }) => [source, sourceHandle, target, targetHandle]),
  ]);

/** The table of the circuit on the canvas. */
export function TableSheet({ nodes, edges, onSetInput }: TableSheetProps): React.ReactElement {
  const [outputId, setOutputId] = useState<string>();
  const key = circuitKey(nodes, edges);
  // Solving every case takes a while: only another circuit is worth it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cases = useMemo(() => findCases(nodes, edges, outputId), [key, outputId]);
  if (!cases) return <p className="sheet__none">Wire an input to an output to see every case.</p>;

  const { table, choices, chosen, left } = cases;
  const now = new Map(nodes.map(({ id, data }) => [id, data.value === 1 ? 1 : 0]));
  return (
    <>
      {chosen && (
        <div className="sheet__choice" role="group" aria-label="Output">
          {choices.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={id === chosen.id} onClick={() => setOutputId(id)}>{label}</button>
          ))}
        </div>
      )}
      <table>
        <thead>
          <tr>{[...table.inputs, ...table.outputs].map(({ id, label }) => <th key={id} scope="col" title={label}>{label}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map(({ inputs, outputs }) => {
            const set = (): void => table.inputs.forEach(({ id }, nth) => now.get(id) !== inputs[nth] && onSetInput(id, inputs[nth]));
            const isNow = table.inputs.every(({ id }, nth) => now.get(id) === inputs[nth]);
            return (
              <tr
                key={inputs.join('')}
                tabIndex={0}
                aria-current={isNow || undefined}
                title={inputs.length > 0 ? 'Set the inputs to this row' : undefined}
                onClick={set}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') set();
                }}
              >
                {inputs.map((level, nth) => <td key={table.inputs[nth].id} className={level ? 'is-high' : undefined}>{level}</td>)}
                {outputs.map((reading, nth) => {
                  const { text, explanation } = wordsFor(reading);
                  const isLevel = reading.kind === 'level';
                  return <td key={table.outputs[nth].id} title={explanation} className={isLevel && reading.level === 1 ? 'is-high' : isLevel ? undefined : 'is-words'}>{text}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {chosen && table.inputs.length === 0 && <p className="sheet__none">{`No input reaches ${chosen.label}.`}</p>}
      {chosen && left > 0 && <p className="sheet__note">{`${chosen.label} depends on ${table.inputs.length + left} inputs. The other ${left === 1 ? 'one stays as it is' : `${left} stay as they are`} now.`}</p>}
    </>
  );
}

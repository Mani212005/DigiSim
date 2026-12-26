/**
 * @file PartCard.tsx
 * @description What the card says about one part: its name, what it does right now, its values and
 * what its pins carry.
 */

import React, { useMemo } from 'react';
import { CellRegistry } from '../../logic/hierarchy/CellRegistry';
import { definitionOf, partName } from '../../logic/library/elements';
import { wireReader } from '../../logic/simulation/readings';
import { findNets } from '../../logic/wiring/nets';
import type { DigiEdge, DigiNode, UpdateNodeData } from '../../types';
import { RealPart } from '../../ui/parts/RealPart';
import { isOnNet } from '../graph/picks';
import { wordsFor } from '../graph/withUnit';
import { titleOf } from '../shell/parts';
import { describePart, pinsOf } from './describe';
import type { CardPin } from './describe';
import { FIELDS } from './fields';
import { TransistorMore } from './TransistorMore';
import { ValueRow } from './ValueRow';

const GATE_NAMES: Record<string, string> = { andGate: 'AND gate', nandGate: 'NAND gate', orGate: 'OR gate', norGate: 'NOR gate', xorGate: 'XOR gate', xnorGate: 'XNOR gate', notGate: 'NOT gate' };

/** What kind of part this is, in words. */
export function kindOf(node: DigiNode): string {
  if (definitionOf(node)) return 'Chip';
  if (node.type === 'hardware') return node.data.category ?? 'Board part';
  return titleOf(node.type) ?? GATE_NAMES[node.type ?? ''] ?? 'Part';
}

/** The pins of a part with what their wires carry. */
function usePins(node: DigiNode, nodes: DigiNode[], edges: DigiEdge[]): CardPin[] {
  const nets = useMemo(() => findNets(nodes, edges), [nodes, edges]);
  return useMemo(() => {
    const readWire = wireReader(nodes, edges);
    return pinsOf(node).map((pin) => {
      const net = nets.find((one) => isOnNet(one, { nodeId: node.id, handle: pin.handle }));
      return { ...pin, reading: net && readWire([...net.pins, ...net.junctions.map((nodeId) => ({ nodeId, handle: null }))]) };
    });
  }, [node, nodes, edges, nets]);
}

interface PartCardProps {
  node: DigiNode;
  nodes: DigiNode[];
  edges: DigiEdge[];
  updateNodeData: UpdateNodeData;
}

/** The name, on as many lines as it needs. */
function NameField({ name, onChange }: { name: string; onChange: (name: string) => void }): React.ReactElement {
  return (
    <span className="card__name" data-name={name}>
      <textarea
        value={name}
        rows={1}
        aria-label="Name"
        spellCheck={false}
        onChange={({ target }) => onChange(target.value.replace(/\s*\n\s*/g, ' '))}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
    </span>
  );
}

/** One part. */
export function PartCard({ node, nodes, edges, updateNodeData }: PartCardProps): React.ReactElement {
  const { id, type = '', data } = node;
  const pins = usePins(node, nodes, edges);
  const { state, why, isHigh, isProblem } = describePart(node, pins);
  const element = definitionOf(node);
  const name = partName(node);
  const params: Record<string, number | string> = type === 'subckt' ? data.params ?? { ...CellRegistry.getCell(data.cellName ?? 'INVERTER')?.parameters } : {};
  const setParam = (key: string, typed: string): void => updateNodeData(id, { params: { ...params, [key]: typed.trim() === '' || Number.isNaN(Number(typed)) ? typed : Number(typed) } });

  return (
    <>
      <header className="card__head">
        <div>
          {/* A chip of the user is renamed in the library, for all its copies. */}
          {element ? <h3>{name}</h3> : <NameField name={data.label} onChange={(label) => updateNodeData(id, { label })} />}
          <p>{kindOf(node)}</p>
        </div>
        <RealPart type={type} values={{ label: name, param: data.param, pins: element?.pins }} lit={isHigh || Boolean(data.brightness)} />
      </header>
      {state && (
        <p className={isProblem ? 'card__warning' : 'card__state'}>
          <b className={isHigh ? 'is-high' : undefined}>{state}{!/^across/.test(why) && '.'}</b>
          {why && ` ${why}${why.endsWith('.') ? '' : '.'}`}
        </p>
      )}
      {data.simWarning && !data.notSimulated && !isProblem && <p className="card__warning">{data.simWarning}</p>}
      {data.detectionConfidence !== undefined && <p className="card__state">{`Found in the photo, ${Math.floor(data.detectionConfidence * 100 + 1e-6)}% sure.`}</p>}
      {data.pin && <p className="card__state">{`On board pin ${data.pin}.`}</p>}
      {FIELDS[type]?.map((field) => <ValueRow key={field.key} field={field} partName={data.label} data={data} onChange={(change) => updateNodeData(id, change)} />)}
      {Object.entries(params).map(([key, size]) => (
        <label key={key} className="card__row">
          <span>{key}</span>
          <span />
          <span className="card__number"><input value={String(size)} aria-label={`${key} of ${data.label}`} onChange={({ target }) => setParam(key, target.value)} /></span>
        </label>
      ))}
      {pins.length > 0 && (
        <ul className="card__pins" aria-label="Pins">
          {pins.map(({ handle, name: pin, reading }) => {
            const words = reading && wordsFor(reading);
            return (
              <li key={handle} title={words?.explanation}>
                {pin}
                <b className={reading?.kind === 'level' && reading.level === 1 ? 'is-high' : reading?.kind === 'unknown' || !reading ? 'is-unknown' : undefined}>{words?.text ?? 'No wire'}</b>
              </li>
            );
          })}
        </ul>
      )}
      {(type === 'nmos' || type === 'pmos') && <TransistorMore node={node} onChange={(change) => updateNodeData(id, change)} />}
    </>
  );
}

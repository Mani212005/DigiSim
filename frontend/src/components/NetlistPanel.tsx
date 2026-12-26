/**
 * @file NetlistPanel.tsx
 * @description The parts of the circuit and what connects them, as text, beside the canvas. The left
 * edge can be dragged to make it wider.
 */

import React, { useMemo, useRef, useState } from 'react';
import { buildAllNetlists } from '../logic/circuitAnalysis';
import { sameCircuitInputs, sameLogicNode } from '../logic/circuitCompare';
import { libraryVersion } from '../logic/library/personalLibrary';
import { exportNetlist } from '../logic/netlistIO';
import { generateSpiceNetlist, generateSpectreNetlist } from '../logic/simulation/netlistSpice';
import type { DigiEdge, DigiNode, NetlistPanelProps } from '../types';
import { Icon } from '../ui/Icon';
import '../ui/sidePanel.css';
import './NetlistPanel.css';

type Format = 'logic' | 'json' | 'spice' | 'spectre';
const FORMATS: [Format, string][] = [['logic', 'Circuits'], ['json', 'JSON'], ['spice', 'SPICE'], ['spectre', 'Spectre']];
const WIDTH = { least: 260, usual: 340, most: 520 };

interface Listing {
  name: string;
  text: string;
}

const LISTINGS: Record<Format, (nodes: DigiNode[], edges: DigiEdge[]) => Listing[]> = {
  logic: buildAllNetlists,
  json: (nodes, edges) => [{ name: 'The file that Export writes', text: JSON.stringify(exportNetlist(nodes, edges, 'digisim-circuit'), null, 2) }],
  spice: (nodes, edges) => [{ name: 'SPICE netlist', text: generateSpiceNetlist(nodes, edges) }],
  spectre: (nodes, edges) => [{ name: 'Spectre netlist', text: generateSpectreNetlist(nodes, edges) }],
};

/** The text of the circuit. A part that only moved does not count as a change, except in the JSON, which has the places. */
function useListings(nodes: DigiNode[], edges: DigiEdge[], format: Format): Listing[] {
  const version = libraryVersion();
  const last = useRef<{ nodes: DigiNode[]; edges: DigiEdge[]; format: Format; version: number; listings: Listing[] }>(undefined);
  return useMemo(() => {
    const before = last.current;
    const isSame = format !== 'json' && before?.format === format && before.version === version && sameCircuitInputs(before.nodes, nodes, before.edges, edges, format === 'logic' ? sameLogicNode : undefined);
    if (before && isSame) return before.listings;
    const listings = LISTINGS[format](nodes, edges);
    last.current = { nodes, edges, format, version, listings };
    return listings;
  }, [nodes, edges, format, version]);
}

type OpenPanelProps = Omit<NetlistPanelProps, 'open'>;

function OpenPanel({ nodes, edges, onToggle, onExport, onImportOpen }: OpenPanelProps): React.ReactElement {
  const [width, setWidth] = useState(WIDTH.usual);
  const [format, setFormat] = useState<Format>('logic');
  const listings = useListings(nodes, edges, format);

  const resize = ({ currentTarget, clientX, pointerId }: React.PointerEvent): void => {
    const edge = currentTarget as HTMLElement;
    edge.setPointerCapture(pointerId);
    // One step per frame: more would make the canvas measure itself in a loop.
    let frame = 0;
    const onMove = ({ clientX: x }: PointerEvent): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setWidth(Math.min(WIDTH.most, Math.max(WIDTH.least, width + clientX - x))));
    };
    edge.addEventListener('pointermove', onMove);
    edge.addEventListener('lostpointercapture', () => edge.removeEventListener('pointermove', onMove), { once: true });
  };

  return (
    <section className="side-panel netlist" aria-label="Netlist" style={{ '--netlist-width': `${width}px` } as React.CSSProperties}>
      <div className="netlist__edge" aria-hidden="true" onPointerDown={resize} />
      <header className="side-panel__head">
        <h2>Netlist</h2>
        <button type="button" title="Put a JSON netlist on the canvas, from a file or pasted" onClick={onImportOpen}>Import</button>
        <button type="button" title="Download the circuit as a JSON netlist" onClick={onExport}>Export</button>
        <button type="button" className="side-panel__close" aria-label="Hide netlist" onClick={onToggle}>
          <Icon name="close" size={16} />
        </button>
      </header>
      <div className="side-panel__views" role="group" aria-label="Format">
        {FORMATS.map(([name, words]) => (
          <button key={name} type="button" aria-pressed={format === name} onClick={() => setFormat(name)}>{words}</button>
        ))}
      </div>
      <div className="netlist__body">
        {listings.length === 0 && <p>Wire an input to an output to see what connects them.</p>}
        {listings.map(({ name, text }) => (
          <section key={name}>
            <header>
              <h3>{name}</h3>
              <button type="button" aria-label={`Copy ${name}`} onClick={() => navigator.clipboard?.writeText(text)}>
                <Icon name="copy" size={14} />
                Copy
              </button>
            </header>
            <pre>{text}</pre>
          </section>
        ))}
      </div>
    </section>
  );
}

/**
 * The netlist, or the button that opens it.
 * @param props - The circuit, whether it is open, and what its buttons do
 */
function NetlistPanel({ open, ...props }: NetlistPanelProps): React.ReactElement {
  if (open) return <OpenPanel {...props} />;
  return (
    <button type="button" className="netlist-reveal-btn" aria-label="Show netlist" title="Netlist" onClick={props.onToggle}>
      <Icon name="netlist" size={18} />
    </button>
  );
}

export default React.memo(NetlistPanel);

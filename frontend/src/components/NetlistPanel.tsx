/**
 * @file NetlistPanel.tsx
 * @description Right-hand sidebar that shows a live netlist (component + connection
 * list) for every runnable circuit on the canvas, plus Export/Import for the
 * canonical JSON netlist. Collapsible like the left toolbox: hovering the ⌗
 * reveal button peeks the panel as an overlay, clicking pins it open, and the
 * header button closes it again. The left edge is drag-resizable.
 */

import React, { useMemo, useRef, useState } from 'react';
import { buildAllNetlists } from '../logic/circuitAnalysis';
import { sameCircuitInputs, sameLogicNode } from '../logic/circuitCompare';
import { libraryVersion } from '../logic/library/personalLibrary';
import { generateSpiceNetlist, generateSpectreNetlist } from '../logic/simulation/netlistSpice';
import type { DigiEdge, DigiNode, NetlistCircuit, NetlistPanelProps } from '../types';
import './NetlistPanel.css';

/**
 * Netlist sidebar.
 * @param props - Live nodes/edges, pinned-open state, toggle, and export/import handlers
 * @returns Rendered netlist panel (reveal button, overlay peek, or pinned column)
 */
function NetlistPanel({
  nodes,
  edges,
  open,
  onToggle,
  onExport,
  onImportOpen,
}: NetlistPanelProps): React.ReactElement {
  const [peek, setPeek] = useState(false);
  const [width, setWidth] = useState(300);
  const [format, setFormat] = useState<'logic' | 'spice' | 'spectre'>('logic');
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visible = open || peek;
  const libVer = libraryVersion();

  const logicCache = useRef<{ nodes: DigiNode[]; edges: DigiEdge[]; libVer: number; value: NetlistCircuit[] } | null>(null);
  const spiceCache = useRef<{ nodes: DigiNode[]; edges: DigiEdge[]; libVer: number; value: string } | null>(null);
  const spectreCache = useRef<{ nodes: DigiNode[]; edges: DigiEdge[]; libVer: number; value: string } | null>(null);

  const spiceText = useMemo(() => {
    if (!visible || format !== 'spice') return '';
    const prev = spiceCache.current;
    if (prev && prev.libVer === libVer && sameCircuitInputs(prev.nodes, nodes, prev.edges, edges)) {
      return prev.value;
    }
    const value = generateSpiceNetlist(nodes, edges);
    spiceCache.current = { nodes, edges, libVer, value };
    return value;
  }, [visible, format, nodes, edges, libVer]);

  const spectreText = useMemo(() => {
    if (!visible || format !== 'spectre') return '';
    const prev = spectreCache.current;
    if (prev && prev.libVer === libVer && sameCircuitInputs(prev.nodes, nodes, prev.edges, edges)) {
      return prev.value;
    }
    const value = generateSpectreNetlist(nodes, edges);
    spectreCache.current = { nodes, edges, libVer, value };
    return value;
  }, [visible, format, nodes, edges, libVer]);

  const netlists = useMemo(() => {
    if (!visible || format !== 'logic') return [];
    const prev = logicCache.current;
    if (prev && prev.libVer === libVer && sameCircuitInputs(prev.nodes, nodes, prev.edges, edges, sameLogicNode)) {
      return prev.value;
    }
    const value = buildAllNetlists(nodes, edges);
    logicCache.current = { nodes, edges, libVer, value };
    return value;
  }, [visible, format, nodes, edges, libVer]);


  /** Keep the hover peek open (cancel any scheduled close). */
  const holdPeek = (): void => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    setPeek(true);
  };

  /** Schedule the hover peek to close shortly after mouse-out. */
  const releasePeek = (): void => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), 260);
  };

  /**
   * Drag the panel's left edge to resize it.
   * @param event - Mouse-down on the resize handle
   */
  const startResize = (event: React.MouseEvent): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    // One width update per animation frame — per-mousemove updates make
    // ReactFlow's ResizeObserver loop and trip the CRA dev-error overlay.
    let frame = 0;
    const onMove = (move: MouseEvent): void => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setWidth(Math.min(520, Math.max(220, startWidth - (move.clientX - startX))));
      });
    };
    const onUp = (): void => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <>
      {!open && (
        <button
          className="netlist-reveal-btn"
          aria-label="Show netlist"
          title="Netlist — hover to peek, click to pin"
          onMouseEnter={holdPeek}
          onMouseLeave={releasePeek}
          onClick={() => {
            setPeek(false);
            onToggle();
          }}
        >
          ⌗
        </button>
      )}
      {open && (
        <div className="panel-resizer" aria-hidden="true" onMouseDown={startResize} />
      )}
      {visible && (
        <div
          className={`netlist-panel${!open ? ' netlist-panel--peek' : ''}`}
          style={{ '--netlist-w': `${width}px` } as React.CSSProperties}
          onMouseEnter={!open ? holdPeek : undefined}
          onMouseLeave={!open ? releasePeek : undefined}
        >
          <div className="netlist-head">
            <span className="netlist-head__title">Netlist</span>
            <div className="netlist-head__actions">
              <button
                className="netlist-io-btn"
                title="Download the canvas as a JSON netlist"
                onClick={onExport}
              >
                ⬇ Export
              </button>
              <button
                className="netlist-io-btn"
                title="Import a JSON netlist onto the canvas"
                onClick={onImportOpen}
              >
                ⬆ Import
              </button>
              <button
                className="netlist-collapse-btn"
                aria-label={open ? 'Hide netlist' : 'Pin netlist open'}
                title={open ? 'Close — hover ⌗ to peek' : 'Pin open'}
                onClick={() => {
                  setPeek(false);
                  onToggle();
                }}
              >
                {open ? '»' : '⊙'}
              </button>
            </div>
          </div>

          <div className="netlist-tabs" style={{ display: 'flex', gap: 4, padding: '6px 12px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
            <button
              className={`netlist-tab-btn${format === 'logic' ? ' active' : ''}`}
              onClick={() => setFormat('logic')}
              style={{ flex: 1, padding: '4px 6px', background: format === 'logic' ? 'rgba(74,222,128,0.15)' : 'transparent', border: '1px solid rgba(255,255,255,0.1)', color: format === 'logic' ? '#4ade80' : '#94a3b8', borderRadius: 4, fontSize: '0.75rem', cursor: 'pointer' }}
            >
              JSON
            </button>
            <button
              className={`netlist-tab-btn${format === 'spice' ? ' active' : ''}`}
              onClick={() => setFormat('spice')}
              style={{ flex: 1, padding: '4px 6px', background: format === 'spice' ? 'rgba(74,222,128,0.15)' : 'transparent', border: '1px solid rgba(255,255,255,0.1)', color: format === 'spice' ? '#4ade80' : '#94a3b8', borderRadius: 4, fontSize: '0.75rem', cursor: 'pointer' }}
            >
              SPICE .cir
            </button>
            <button
              className={`netlist-tab-btn${format === 'spectre' ? ' active' : ''}`}
              onClick={() => setFormat('spectre')}
              style={{ flex: 1, padding: '4px 6px', background: format === 'spectre' ? 'rgba(74,222,128,0.15)' : 'transparent', border: '1px solid rgba(255,255,255,0.1)', color: format === 'spectre' ? '#4ade80' : '#94a3b8', borderRadius: 4, fontSize: '0.75rem', cursor: 'pointer' }}
            >
              Spectre
            </button>
          </div>

          <div className="netlist-body">
            {format === 'spice' ? (
              <section className="netlist-section">
                <div className="netlist-section__head">
                  <span className="netlist-section__name">SPICE Netlist</span>
                  <button
                    className="netlist-copy"
                    onClick={() => navigator.clipboard?.writeText(spiceText)}
                  >
                    Copy
                  </button>
                </div>
                <pre className="netlist-pre">{spiceText}</pre>
              </section>
            ) : format === 'spectre' ? (
              <section className="netlist-section">
                <div className="netlist-section__head">
                  <span className="netlist-section__name">Spectre Native Netlist</span>
                  <button
                    className="netlist-copy"
                    onClick={() => navigator.clipboard?.writeText(spectreText)}
                  >
                    Copy
                  </button>
                </div>
                <pre className="netlist-pre">{spectreText}</pre>
              </section>
            ) : netlists.length === 0 ? (
              <p className="netlist-empty">
                No runnable circuits yet. Add input and output nodes and connect them to
                generate a netlist.
              </p>
            ) : (
              netlists.map((nl) => (
                <section key={nl.circuitId} className="netlist-section">
                  <div className="netlist-section__head">
                    <span className="netlist-section__name">{nl.name}</span>
                    <button
                      className="netlist-copy"
                      aria-label={`Copy ${nl.name} netlist`}
                      onClick={() => navigator.clipboard?.writeText(nl.text)}
                    >
                      Copy
                    </button>
                  </div>
                  <pre className="netlist-pre">{nl.text}</pre>
                </section>
              ))
            )}
          </div>

        </div>
      )}
    </>
  );
}

export default React.memo(NetlistPanel);

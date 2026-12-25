/**
 * @file DigiCopilotPanel.tsx
 * @description DigiCopilot HUD panel. Places a few known circuits by name, arranges the
 * canvas on a grid, and suggests starting CMOS transistor sizes from a rule of thumb.
 */

import React, { useState } from 'react';
import type {
  DigiCopilotPanelProps,
  DigiCopilotTab,
  DigiEdge,
  DigiNode,
  WlSuggestion,
} from '../../types';
import { isJunction } from '../../logic/wiring/pins';
import './DigiCopilotPanel.css';

/**
 * DigiCopilot HUD Assistant Panel.
 *
 * @param props - Schematic state, open flag, close handler, and schematic apply callback
 */
export function DigiCopilotPanel({
  nodes,
  open,
  onClose,
  onApplySchematic,
  onArrangeNodes,
}: DigiCopilotPanelProps): React.ReactElement | null {
  const [activeTab, setActiveTab] = useState<DigiCopilotTab>('synthesis');
  const [prompt, setPrompt] = useState('CMOS Inverter');
  const [techNode, setTechNode] = useState<'180nm' | '90nm' | '28nm'>('180nm');
  const [suggestion, setSuggestion] = useState<WlSuggestion | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (!open) return null;

  /** Place the known circuit that the request names, or say that there is none. */
  const handleSynthesize = (): void => {
    const query = prompt.toLowerCase();
    let newNodes: DigiNode[] = [];
    let newEdges: DigiEdge[] = [];
    let synthesizedMsg: string;

    if (query.includes('inverter')) {
      const fet = { techNode: '180nm' as const, length: 0.18, nf: 1, autoBulk: true };
      newNodes = [
        { id: 'syn-in', position: { x: 100, y: 200 }, type: 'input', data: { label: 'IN', value: 0 } },
        { id: 'syn-vdd', position: { x: 320, y: 0 }, type: 'vsource', data: { label: 'VDD', param: 1.8 } },
        { id: 'syn-p', position: { x: 320, y: 120 }, type: 'pmos', data: { label: 'MP', width: 2.4, ...fet } },
        { id: 'syn-n', position: { x: 320, y: 280 }, type: 'nmos', data: { label: 'MN', width: 1.2, ...fet } },
        { id: 'syn-gnd', position: { x: 340, y: 440 }, type: 'ground', data: { label: 'GND' } },
        { id: 'syn-out', position: { x: 560, y: 200 }, type: 'output', data: { label: 'OUT' } },
      ];
      newEdges = [
        { id: 'syn-e1', source: 'syn-in', target: 'syn-p', targetHandle: 't:g' },
        { id: 'syn-e2', source: 'syn-in', target: 'syn-n', targetHandle: 't:g' },
        { id: 'syn-e3', source: 'syn-vdd', sourceHandle: 's:pos', target: 'syn-p', targetHandle: 't:s' },
        { id: 'syn-e4', source: 'syn-vdd', sourceHandle: 's:neg', target: 'syn-gnd', targetHandle: 't:gnd' },
        { id: 'syn-e5', source: 'syn-n', sourceHandle: 's:s', target: 'syn-gnd', targetHandle: 't:gnd' },
        { id: 'syn-e6', source: 'syn-p', sourceHandle: 's:d', target: 'syn-out' },
        { id: 'syn-e7', source: 'syn-n', sourceHandle: 's:d', target: 'syn-out' },
      ];
      synthesizedMsg = 'Synthesized CMOS Inverter schematic!';
    } else if (query.includes('divider')) {
      newNodes = [
        { id: 'div-v', position: { x: 100, y: 200 }, type: 'vsource', data: { label: 'VIN (5V)', param: 5 } },
        { id: 'div-r1', position: { x: 320, y: 100 }, type: 'resistor', data: { label: 'R1 (1k)', param: 1000 } },
        { id: 'div-r2', position: { x: 540, y: 200 }, type: 'resistor', data: { label: 'R2 (1k)', param: 1000 } },
        { id: 'div-gnd', position: { x: 320, y: 340 }, type: 'ground', data: { label: 'GND' } },
      ];
      newEdges = [
        { id: 'div-e1', source: 'div-v', sourceHandle: 's:pos', target: 'div-r1', targetHandle: 't:a' },
        { id: 'div-e2', source: 'div-r1', sourceHandle: 's:b', target: 'div-r2', targetHandle: 't:a' },
        { id: 'div-e3', source: 'div-r2', sourceHandle: 's:b', target: 'div-gnd', targetHandle: 't:gnd' },
        { id: 'div-e4', source: 'div-v', sourceHandle: 's:neg', target: 'div-gnd', targetHandle: 't:gnd' },
      ];
      synthesizedMsg = 'Synthesized Voltage Divider schematic!';
    } else if (/\bnand/.test(query)) {
      newNodes = [
        { id: 'nand-1', position: { x: 100, y: 100 }, type: 'input', data: { label: 'A', value: 1 } },
        { id: 'nand-2', position: { x: 100, y: 220 }, type: 'input', data: { label: 'B', value: 1 } },
        { id: 'nand-3', position: { x: 320, y: 160 }, type: 'nandGate', data: { label: 'NAND2', value: 0 } },
        { id: 'nand-4', position: { x: 540, y: 160 }, type: 'output', data: { label: 'Y', value: 0 } },
      ];
      newEdges = [
        { id: 'nand-e1', source: 'nand-1', target: 'nand-3', targetHandle: 'a' },
        { id: 'nand-e2', source: 'nand-2', target: 'nand-3', targetHandle: 'b' },
        { id: 'nand-e3', source: 'nand-3', target: 'nand-4' },
      ];
      synthesizedMsg = 'Synthesized 2-input NAND Gate schematic!';
    } else {
      setStatusMsg('Not supported. DigiCopilot can place a CMOS inverter, a voltage divider or a 2-input NAND gate.');
      return;
    }

    if (onApplySchematic && !onApplySchematic(newNodes, newEdges)) return;
    setStatusMsg(synthesizedMsg);
  };

  /** Arrange the parts on a grid. */
  const handleAutoRoute = (): void => {
    if (nodes.length === 0) {
      setStatusMsg('No nodes on canvas to arrange!');
      return;
    }

    const gridX = 220;
    const gridY = 140;
    const parts = nodes.filter((node) => !isJunction(node));
    const arrangedNodes = nodes.map((node) => {
      if (isJunction(node)) return node;
      const i = parts.indexOf(node);
      const col = i % 4;
      const row = Math.floor(i / 4);
      return {
        ...node,
        position: {
          x: 100 + col * gridX,
          y: 80 + row * gridY,
        },
      };
    });

    if (onArrangeNodes && !onArrangeNodes(arrangedNodes)) return;
    setStatusMsg(`Arranged ${parts.length} components on a grid.`);
  };

  /** Suggest widths of ten channel lengths, with the PMOS wider by the mobility ratio. */
  const handleSuggestSizes = (): void => {
    const ratio = techNode === '180nm' ? 3.0 : techNode === '90nm' ? 2.5 : 2.0;
    const lengthNm = techNode === '180nm' ? 180 : techNode === '90nm' ? 90 : 28;
    const wnNm = lengthNm * 10;
    setSuggestion({ techNode, wnNm, wpNm: Math.round(wnNm * ratio), ratio });
    setStatusMsg(null);
  };

  return (
    <div className="digicopilot-panel glass">
      <div className="digicopilot-head">
        <div className="digicopilot-title">
          <span className="digicopilot-icon">🤖</span> DigiCopilot AI EDA Assistant
        </div>
        <button className="digicopilot-close" onClick={onClose} aria-label="Close HUD">
          ✕
        </button>
      </div>

      <nav className="digicopilot-tabs">
        <button
          className={`digicopilot-tab${activeTab === 'synthesis' ? ' active' : ''}`}
          onClick={() => setActiveTab('synthesis')}
        >
          ✨ Synthesis
        </button>
        <button
          className={`digicopilot-tab${activeTab === 'routing' ? ' active' : ''}`}
          onClick={() => setActiveTab('routing')}
        >
          🛤️ AI Routing
        </button>
        <button
          className={`digicopilot-tab${activeTab === 'sizing' ? ' active' : ''}`}
          onClick={() => setActiveTab('sizing')}
        >
          📐 W/L Sizing
        </button>
      </nav>

      <div className="digicopilot-body">
        {activeTab === 'synthesis' && (
          <div className="digicopilot-section">
            <label className="digicopilot-label">Natural Language Schematic Prompt:</label>
            <div className="digicopilot-prompt-row">
              <input
                type="text"
                className="digicopilot-input"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. CMOS Inverter, Voltage Divider, 2-input NAND..."
              />
              <button className="btn btn-primary" onClick={handleSynthesize}>
                Synthesize
              </button>
            </div>
            <div className="digicopilot-presets">
              <span className="digicopilot-preset-chip" onClick={() => setPrompt('CMOS Inverter')}>
                CMOS Inverter
              </span>
              <span className="digicopilot-preset-chip" onClick={() => setPrompt('Voltage Divider')}>
                Voltage Divider
              </span>
              <span className="digicopilot-preset-chip" onClick={() => setPrompt('2-input NAND Gate')}>
                NAND2 Gate
              </span>
            </div>
          </div>
        )}

        {activeTab === 'routing' && (
          <div className="digicopilot-section">
            <p className="digicopilot-desc">
              Arranges the parts on a grid, four to a row. The wires follow.
            </p>
            <button className="btn btn-primary" onClick={handleAutoRoute}>
              Run AI Auto-Placement & Trace Routing
            </button>
          </div>
        )}

        {activeTab === 'sizing' && (
          <div className="digicopilot-section">
            <p className="digicopilot-desc">
              Starting widths from a rule of thumb: ten channel lengths, with the PMOS wider to make
              up for its lower mobility. DigiSim does not simulate the result here.
            </p>
            <div className="digicopilot-form-grid">
              <label className="digicopilot-label">
                PDK Node:
                <select
                  className="digicopilot-select"
                  value={techNode}
                  onChange={(e) => setTechNode(e.target.value as '180nm' | '90nm' | '28nm')}
                >
                  <option value="180nm">180nm Bulk CMOS</option>
                  <option value="90nm">90nm Strained CMOS</option>
                  <option value="28nm">28nm HKMG</option>
                </select>
              </label>
            </div>
            <button className="btn btn-primary" onClick={handleSuggestSizes}>
              Suggest W/L
            </button>

            {suggestion && (
              <div className="digicopilot-results">
                <div className="digicopilot-res-card">
                  <span>Rule of thumb for {suggestion.techNode}</span>
                  <span>W_p: <strong>{suggestion.wpNm} nm</strong></span>
                  <span>W_n: <strong>{suggestion.wnNm} nm</strong></span>
                  <span>W_p / W_n Ratio: <strong>{suggestion.ratio}</strong></span>
                </div>
              </div>
            )}
          </div>
        )}

        {statusMsg && <div className="digicopilot-status">{statusMsg}</div>}
      </div>
    </div>
  );
}

export default DigiCopilotPanel;

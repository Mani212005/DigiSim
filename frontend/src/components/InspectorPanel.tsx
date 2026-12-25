/**
 * @file InspectorPanel.tsx
 * @description Dockable 320px glassmorphic HUD Inspector panel displaying component properties,
 * solved readings and hardware constraint warnings.
 */

import React, { useState } from 'react';
import { definitionOf, partName } from '../logic/library/elements';
import type { DigiNode, ElementPin, UpdateNodeData } from '../types';
import './InspectorPanel.css';

export interface InspectorPanelProps {
  node: DigiNode;
  updateNodeData: UpdateNodeData;
  onDelete: () => void;
  onClose?: () => void;
}

const ALL_ANALOG_TYPES: ReadonlySet<string> = new Set([
  'analog',
  'vsource',
  'vdd',
  'ground',
  'resistor',
  'capacitor',
  'inductor',
  'led',
  'analogSwitch',
  'potentiometer',
  'nmos',
  'pmos',
  'subckt',
  'bjt_npn',
  'bjt_pnp',
  'clockSource',
  'clock',
]);

/** Names of the logic levels a part can carry. */
const LOGIC_LEVELS: ReadonlyMap<unknown, string> = new Map<unknown, string>([
  [1, 'HIGH (1)'],
  [0, 'LOW (0)'],
  ['X', 'Undefined (X)'],
  ['Z', 'Floating (Z)'],
]);

/**
 * The reading to show for a part: the solved voltage across an analog part, or the level of a logic part.
 * @param node - Inspected part
 * @returns Text for the readings row
 */
function readingOf(node: DigiNode): string {
  const { type, data } = node;
  const isLogic = !ALL_ANALOG_TYPES.has(type ?? '') || type === 'clockSource' || type === 'clock';
  if (data.notSimulated) return 'Not simulated';
  // An Output among analog parts measures a voltage.
  if (type === 'output' && data.voltages) return data.voltages.a === undefined ? 'Floating (Z)' : `${data.voltages.a.toFixed(2)} V`;
  if (isLogic) return LOGIC_LEVELS.get(data.value) ?? 'Not simulated';
  if (data.voltageDrop !== undefined) return `${data.voltageDrop.toFixed(2)} V`;
  if ((type === 'vsource' || type === 'vdd') && data.param !== undefined) return `${data.param.toFixed(2)} V`;
  if (type === 'ground') return '0.00 V';
  return 'Not simulated';
}

/** The reading on one pin of an element: a voltage among analog parts, otherwise the level it drives. */
function pinReading({ data }: DigiNode, { id, type }: ElementPin): string {
  const volts = data.voltages?.[id];
  if (volts !== undefined) return `${volts.toFixed(2)} V`;
  if (type === 'INPUT') return 'Input';
  const levels = data.value;
  return (typeof levels === 'object' && LOGIC_LEVELS.get(levels[id])) || 'Not simulated';
}

const InspectorPanel: React.FC<InspectorPanelProps> = ({
  node,
  updateNodeData,
  onDelete,
  onClose,
}) => {
  const [isDocked, setIsDocked] = useState(true);
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    updateNodeData(node.id, { label: e.target.value });
  };

  const handleParamChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (!isNaN(val)) {
      updateNodeData(node.id, { param: val });
    }
  };

  const handlePercentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (!isNaN(val)) {
      updateNodeData(node.id, { percent: val });
    }
  };

  const isAnalog = ALL_ANALOG_TYPES.has(node.type ?? '');
  const element = definitionOf(node);

  return (
    <aside
      className={`inspector-hud glass ${isDocked ? 'docked' : 'undocked'}`}
      aria-label="HUD Inspector"
    >
      <div className="inspector-header">
        <div className="header-title-group">
          <span className="hud-status-dot" />
          <h3>{partName(node) || (node.type ? node.type.toUpperCase() : 'UNKNOWN')}</h3>
        </div>
        <div className="header-actions">
          <button
            className="btn-icon"
            onClick={() => setIsDocked(!isDocked)}
            title={isDocked ? 'Undock HUD' : 'Dock HUD'}
          >
            {isDocked ? '⏏' : '📌'}
          </button>
          {onClose && (
            <button className="btn-icon btn-close" onClick={onClose} title="Close Inspector">
              ✕
            </button>
          )}
        </div>
      </div>

      <div className="inspector-body">
        <div className="inspector-section telemetry-section">
          <div className="info-row">
            <span className="info-label">Signal Type</span>
            <span className="info-value signal-type-badge">{isAnalog || node.data.voltages ? 'Analog' : 'Digital CMOS'}</span>
          </div>
          {element ? (
            element.pins.map((pin) => (
              <div className="info-row" key={pin.id}>
                <span className="info-label">{pin.label}</span>
                <span className="info-value highlight">{pinReading(node, pin)}</span>
              </div>
            ))
          ) : (
            <div className="info-row">
              <span className="info-label">{isAnalog ? 'Voltage Across' : node.data.voltages ? 'Voltage' : 'Logic Level'}</span>
              <span className="info-value highlight">{readingOf(node)}</span>
            </div>
          )}
          {node.data.detectionConfidence !== undefined && (
            <div className="info-row">
              <span className="info-label">Detection confidence</span>
              <span className="info-value font-mono">{Math.floor(node.data.detectionConfidence * 100 + 1e-6)}%</span>
            </div>
          )}
          {node.data.pin && (
            <div className="info-row">
              <span className="info-label">Pin Binding</span>
              <span className="info-value font-mono">{node.data.pin}</span>
            </div>
          )}
        </div>

        <div className="inspector-section config-section">
          {/* An element is renamed in My Library, for all its copies. */}
          {!element && (
            <div className="form-group">
              <label htmlFor="node-label-input">Label</label>
              <input
                id="node-label-input"
                type="text"
                value={node.data?.label || ''}
                onChange={handleChange}
                placeholder="Component Label"
              />
            </div>
          )}

          {(node.type === 'vsource' || node.type === 'vdd') && (
            <div className="form-group">
              <label htmlFor="node-voltage-input">Voltage (V)</label>
              <input
                id="node-voltage-input"
                type="number"
                step="0.1"
                value={node.data?.param ?? 5}
                onChange={handleParamChange}
              />
            </div>
          )}

          {(node.type === 'resistor' || node.type === 'potentiometer') && (
            <div className="form-group">
              <label htmlFor="node-res-input">Resistance (Ω)</label>
              <input
                id="node-res-input"
                type="number"
                step="10"
                value={node.data?.param ?? (node.type === 'resistor' ? 220 : 10000)}
                onChange={handleParamChange}
              />
            </div>
          )}

          {node.type === 'potentiometer' && (
            <div className="form-group">
              <label htmlFor="node-wiper-input">Wiper Position (%)</label>
              <input
                id="node-wiper-input"
                type="number"
                step="1"
                min="0"
                max="100"
                value={node.data?.percent ?? 50}
                onChange={handlePercentChange}
              />
            </div>
          )}
        </div>

        {isAnalog && (
          <div className="warning-box">
            <div className="warning-header">
              <span className="warning-icon">⚠️</span>
              <span className="warning-title">Hardware Constraint</span>
            </div>
            <p>Analog signals cannot drive logic gates here. DigiSim has no analog-to-digital converter yet.</p>
          </div>
        )}
      </div>

      <div className="inspector-footer">
        <button className="btn btn-danger" onClick={onDelete}>
          Delete Node
        </button>
      </div>
    </aside>
  );
};

export default InspectorPanel;


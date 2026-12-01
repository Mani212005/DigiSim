/**
 * @file DetectionReview.tsx
 * @description Lets users confirm, correct or discard detected schematic symbols before placement.
 */

import React, { useState } from 'react';
import type { CircuitNodeType, DetectionReviewProps, DetectionRow } from '../types';
import { IMPORT_SYMBOLS, REVIEW_CONFIDENCE } from '../logic/vision/circuitImport';

const TYPE_OPTIONS = Object.keys(IMPORT_SYMBOLS) as CircuitNodeType[];

/**
 * Confirm symbol identities and keep selections before placing an imported schematic.
 * @param props - Detection payload and confirm/cancel callbacks
 * @returns The detection review dialog
 */
function DetectionReview({
  payload,
  onConfirm,
  onCancel,
}: DetectionReviewProps): React.ReactElement {
  const [rows, setRows] = useState<DetectionRow[]>(() =>
    payload.components.map(({ id, type }) => ({ id, type, keep: true }))
  );

  /**
   * Update a component's review choices.
   * @param id - Detected component id
   * @param patch - Review changes
   */
  const updateRow = (id: string, patch: Partial<DetectionRow>): void => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const keptCount = rows.filter((row) => row.keep).length;
  return (
    <div className="review-backdrop" role="dialog" aria-modal="true" aria-labelledby="schematic-review-title">
      <div className="review-card">
        <h2 id="schematic-review-title">Review detections</h2>
        <p className="review-sub">
          Check the highlighted scores. Changing a symbol keeps wires on compatible pins.
        </p>
        <div className="review-list">
          {payload.components.map((component, index) => {
            const row = rows[index];
            const lowConfidence = component.confidence < REVIEW_CONFIDENCE;
            return (
              <div
                key={row.id}
                className={`review-row${row.keep ? '' : ' review-row--dropped'}`}
              >
                <input
                  type="checkbox"
                  checked={row.keep}
                  aria-label={`Keep ${component.label} (${row.id})`}
                  onChange={(e) => updateRow(row.id, { keep: e.target.checked })}
                />
                <span className="review-symbol-label" title={component.label}>
                  {component.label}
                  {component.label !== row.id && <small>{row.id}</small>}
                </span>
                <select
                  value={row.type}
                  aria-label={`Type for ${row.id}`}
                  disabled={!row.keep}
                  onChange={(e) => updateRow(row.id, { type: e.target.value as CircuitNodeType })}
                >
                  {TYPE_OPTIONS.map((type) => (
                    <option key={type} value={type}>{IMPORT_SYMBOLS[type].label}</option>
                  ))}
                </select>
                <span
                  className={`review-conf${lowConfidence ? ' review-conf--low' : ''}`}
                  aria-label={lowConfidence ? 'Low detection confidence' : 'Detection confidence'}
                >
                  {/* Round down so a score below the review bar never reads as passing. */}
                  {Math.floor(component.confidence * 100 + 1e-6)}%
                </span>
              </div>
            );
          })}
        </div>
        <div className="review-actions">
          <button className="review-cancel" onClick={onCancel}>Discard</button>
          <button className="review-confirm" onClick={() => onConfirm(rows)} disabled={keptCount === 0}>
            Place {keptCount} components
          </button>
        </div>
      </div>
    </div>
  );
}

export default DetectionReview;

/**
 * @file NetlistImportDialog.tsx
 * @description The window that adds a circuit from a JSON netlist, from a file or pasted. It says at once
 * what is wrong with it, and imports only what can be read.
 */

import React, { useMemo, useRef, useState } from 'react';
import { parseNetlist } from '../logic/netlistIO';
import type { NetlistImportDialogProps, NetlistImportPayload, NetlistParseResult } from '../types';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import './NetlistImportDialog.css';

/**
 * Netlist import dialog.
 * @param props - Import confirm and cancel callbacks
 */
function NetlistImportDialog({
  onImport,
  onCancel,
}: NetlistImportDialogProps): React.ReactElement {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const result = useMemo<NetlistParseResult | null>(() => {
    if (!text.trim()) return null;
    try {
      return parseNetlist(JSON.parse(text));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, errors: [`This is not JSON. ${message}`] };
    }
  }, [text]);

  /**
   * Load a picked .json file into the textarea for validation.
   * @param event - File input change event
   */
  const onFilePicked = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow re-selecting the same file
    if (!file) return;
    setFileName(file.name);
    file
      .text()
      .then(setText)
      .catch(() => setText('') /* A file that cannot be read leaves the field empty. */);
  };

  /** How many parts will come, in words. */
  const contents = (nodes: NetlistImportPayload['nodes']): string =>
    ([['input', 'inputs'], ['part', 'parts'], ['output', 'outputs']] as const)
      .map(([one, many]) => {
        const count = nodes.filter(({ type }) => (type === 'input' || type === 'output' ? type : 'part') === one).length;
        return `${count} ${count === 1 ? one : many}`;
      })
      .join(', ');

  return (
    <Dialog title="Import netlist" isForm onClose={onCancel}>
      <div className="dialog__body import">
        <p>Choose a JSON file or paste it here. The circuit is added next to what is on the canvas.</p>
        <div className="import__file">
          <button type="button" className="dialog__button" onClick={() => fileInputRef.current?.click()}>
            <Icon name="upload" />
            Choose a file
          </button>
          {fileName && <span>{fileName}</span>}
          <input ref={fileInputRef} type="file" accept=".json,application/json" className="hidden-file-input" aria-label="Netlist JSON file" tabIndex={-1} onChange={onFilePicked} />
        </div>
        <textarea
          className="dialog__input"
          placeholder={'{ "components": [], "nets": [] }'}
          value={text}
          spellCheck={false}
          aria-label="Netlist JSON"
          onChange={(e) => {
            setText(e.target.value);
            setFileName(null);
          }}
        />
        {result && !result.ok && (
          <ul className="import__problems" role="alert">
            {result.errors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        )}
        {result?.ok && <p className="import__found"><strong>{result.circuitName}</strong> {contents(result.nodes)}</p>}
      </div>
      <footer className="dialog__foot">
        <button type="button" className="dialog__button" onClick={onCancel}>Cancel</button>
        <button
          type="button"
          className="dialog__button dialog__button--main"
          disabled={!result?.ok}
          onClick={() => {
            if (result?.ok) onImport(result);
          }}
        >
          Import
        </button>
      </footer>
    </Dialog>
  );
}

export default NetlistImportDialog;

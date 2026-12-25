/**
 * @file ComponentLibraryPanel.tsx
 * @description My Library: the elements a user made, to place again, open, change, delete, export
 * and import.
 */

import React, { useState } from 'react';
import type { CustomComponentDefinition } from '../types';
import { useLibraryElements } from '../hooks/useLibraryElements';
import { openElement } from '../hooks/useCellNavigation';
import type { ElementDesign } from '../logic/library/combine';
import { ELEMENT, elementsIn } from '../logic/library/elements';
import { deleteElement, isOwn, saveElements } from '../logic/library/personalLibrary';
import ElementDialog from './ElementDialog';
import './ComponentLibraryPanel.css';

interface Props {
  onPaletteDragStart: (event: React.DragEvent, type: string, label: string, subcircuitRef: string) => void;
  addNode: (type: string, label: string, subcircuitRef: string) => void;
}

/**
 * Read the elements in an exported library file.
 * @param text - Contents of the file
 * @returns The elements
 * @throws When the file is not a library
 */
function parseLibraryFile(text: string): CustomComponentDefinition[] {
  const parsed: unknown = JSON.parse(text);
  const isElement = (entry: Partial<CustomComponentDefinition> | null): boolean =>
    typeof entry?.id === 'string' &&
    typeof entry.name === 'string' &&
    Array.isArray(entry.pins) &&
    Array.isArray(entry.subcircuit?.nodes) &&
    Array.isArray(entry.subcircuit?.edges);
  if (!Array.isArray(parsed) || !parsed.every(isElement)) throw new Error('not a library');
  return parsed as CustomComponentDefinition[];
}

export function ComponentLibraryPanel({ onPaletteDragStart, addNode }: Props): React.ReactElement {
  const elements = useLibraryElements();
  const [search, setSearch] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [edited, setEdited] = useState<CustomComponentDefinition | null>(null);

  /** Tell the user when a change could not be stored. */
  const report = (isStored: boolean): void => setProblem(isStored ? null : 'This browser could not store the change.');

  const applyDesign = ({ name, pins, shape }: ElementDesign): void => {
    if (!edited) return;
    // Its contents may have changed since the window opened, so take the element as it is now.
    const element = elements.find(({ id }) => id === edited.id) ?? edited;
    report(saveElements([{ ...element, name, pins, symbolShape: shape, updatedAt: new Date().toISOString() }]));
    setEdited(null);
  };

  const askToDelete = (element: CustomComponentDefinition): void => {
    if (window.confirm(`Delete "${element.name}" from My Library? Circuits that use it keep working.`)) report(deleteElement(element));
  };

  const handleExport = (): void => {
    // An element can be built from others, also from deleted ones. They go along.
    const inside = elementsIn(elements.flatMap(({ subcircuit }) => subcircuit.nodes)).filter(({ id }) => isOwn(id));
    const all = Array.from(new Map([...inside, ...elements].map((element) => [element.id, element])).values());
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' }));
    link.download = 'digisim_library.json';
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const isStored = saveElements(parseLibraryFile(await file.text()));
      setProblem(isStored ? null : 'This browser could not store the library.');
    } catch {
      setProblem(`${file.name} is not a DigiSim library.`);
    }
    // The same file can be chosen again.
    input.value = '';
  };

  const wanted = search.trim().toLowerCase();
  const found = elements.filter(({ name }) => name.toLowerCase().includes(wanted));

  return (
    <div className="component-library-panel">
      <div className="library-toolbar">
        {elements.length > 0 && (
          <input
            type="search"
            placeholder="Search my elements"
            aria-label="Search my elements"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="library-search"
          />
        )}
        <div className="library-actions">
          {elements.length > 0 && <button onClick={handleExport}>Export</button>}
          <label className="import-btn">
            Import
            <input type="file" accept=".json" onChange={handleImport} style={{ display: 'none' }} />
          </label>
        </div>
        {problem && <p role="alert">{problem}</p>}
      </div>

      {elements.length === 0 ? (
        <div className="library-empty">
          <h4>No elements yet</h4>
          <p>Make your own parts, for example an inverter:</p>
          <ol>
            <li>Draw it from transistors, VDD and GND, with an Input and an Output.</li>
            <li>Drag a box around all of it.</li>
            <li>Press Combine and give it a name.</li>
          </ol>
          <p>It then waits here, ready to place as often as you like.</p>
        </div>
      ) : (
        <div className="category-items">
          {found.map((element) => {
            const { id, name } = element;
            return (
              <div key={id} className="library-element">
                <button
                  className="component-chip custom-chip"
                  aria-label={`Add ${name}`}
                  title="Click to place it, or drag it to the canvas"
                  draggable
                  onDragStart={(e) => onPaletteDragStart(e, ELEMENT, name, id)}
                  onClick={() => addNode(ELEMENT, name, id)}
                >
                  <span className="chip-label">{name}</span>
                </button>
                <div className="library-element__actions">
                  <button aria-label={`Open ${name}`} title="Look inside and change the circuit" onClick={() => openElement(id)}>
                    Open
                  </button>
                  <button aria-label={`Edit ${name}`} title="Change its name, pins and shape" onClick={() => setEdited(element)}>
                    Edit
                  </button>
                  <button aria-label={`Delete ${name}`} onClick={() => askToDelete(element)}>
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
          {found.length === 0 && <p className="library-empty">Nothing in My Library is called &quot;{search}&quot;.</p>}
        </div>
      )}

      {edited && (
        <ElementDialog
          title={`Edit ${edited.name}`}
          action="Save"
          name={edited.name}
          pins={edited.pins.map((pin) => ({ ...pin, isOptional: false }))}
          shape={edited.symbolShape}
          onDone={applyDesign}
          onClose={() => setEdited(null)}
        />
      )}
    </div>
  );
}

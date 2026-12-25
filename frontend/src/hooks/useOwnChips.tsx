/**
 * @file useOwnChips.tsx
 * @description What can be done with the chips the user made: change, delete, export and import them.
 */

import React, { useRef, useState } from 'react';
import ElementDialog from '../components/ElementDialog';
import type { ElementDesign } from '../logic/library/combine';
import { elementsIn } from '../logic/library/elements';
import { deleteElement, isOwn, saveElements } from '../logic/library/personalLibrary';
import type { CustomComponentDefinition } from '../types';
import { useLibraryElements } from './useLibraryElements';

export interface OwnChips {
  edit: (id: string) => void;
  remove: (id: string) => void;
  /** Left out when there is nothing to export. */
  exportAll?: () => void;
  importFile: () => void;
  /** The window and the file field, to keep on the page. */
  extras: React.ReactElement;
}

/**
 * Read the chips in an exported library file.
 * @param text - Contents of the file
 * @returns The chips
 * @throws When the file is not a library
 */
function parseLibraryFile(text: string): CustomComponentDefinition[] {
  const parsed: unknown = JSON.parse(text);
  const isChip = (entry: Partial<CustomComponentDefinition> | null): boolean =>
    typeof entry?.id === 'string' &&
    typeof entry.name === 'string' &&
    Array.isArray(entry.pins) &&
    Array.isArray(entry.subcircuit?.nodes) &&
    Array.isArray(entry.subcircuit?.edges);
  if (!Array.isArray(parsed) || !parsed.every(isChip)) throw new Error('not a library');
  return parsed as CustomComponentDefinition[];
}

/** Download the chips, with those they are built from, also the deleted ones. */
function download(chips: readonly CustomComponentDefinition[]): void {
  const inside = elementsIn(chips.flatMap(({ subcircuit }) => subcircuit.nodes)).filter(({ id }) => isOwn(id));
  const all = Array.from(new Map([...inside, ...chips].map((chip) => [chip.id, chip])).values());
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' }));
  link.download = 'digisim_library.json';
  link.click();
  URL.revokeObjectURL(link.href);
}

/**
 * Manage the user's own chips.
 * @param onProblem - Tells the user when something went wrong
 * @returns The actions
 */
export function useOwnChips(onProblem: (message: string) => void): OwnChips {
  const chips = useLibraryElements();
  const [edited, setEdited] = useState<CustomComponentDefinition | null>(null);
  const fileField = useRef<HTMLInputElement>(null);

  const report = (isStored: boolean): void => {
    if (!isStored) onProblem('This browser could not store the change.');
  };

  const applyDesign = ({ name, pins, shape }: ElementDesign): void => {
    if (!edited) return;
    // Its contents may have changed since the window opened, so take the chip as it is now.
    const chip = chips.find(({ id }) => id === edited.id) ?? edited;
    report(saveElements([{ ...chip, name, pins, symbolShape: shape, updatedAt: new Date().toISOString() }]));
    setEdited(null);
  };

  const readFile = async ({ target }: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = target.files?.[0];
    if (!file) return;
    try {
      report(saveElements(parseLibraryFile(await file.text())));
    } catch {
      onProblem(`${file.name} is not a DigiSim library.`);
    }
    // The same file can be chosen again.
    target.value = '';
  };

  return {
    edit: (id) => setEdited(chips.find((chip) => chip.id === id) ?? null),
    remove: (id) => {
      const chip = chips.find((one) => one.id === id);
      if (chip && window.confirm(`Delete "${chip.name}" from your chips? Circuits that use it keep working.`)) report(deleteElement(chip));
    },
    exportAll: chips.length > 0 ? () => download(chips) : undefined,
    importFile: () => fileField.current?.click(),
    extras: (
      <>
        <input ref={fileField} className="hidden-file-input" type="file" accept=".json" aria-label="File with chips" tabIndex={-1} onChange={readFile} />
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
      </>
    ),
  };
}

/**
 * @file useCombine.tsx
 * @description Combining the selected parts into an element: asks for the design, stores the element
 * in My Library, and puts it in the place of the parts as one step that undo takes back.
 */

import React, { useCallback, useState } from 'react';
import type { MutableRefObject } from 'react';
import ElementDialog from '../components/ElementDialog';
import { newId } from '../logic/circuitIds';
import { makeElement, proposePins, replaceByElement } from '../logic/library/combine';
import type { ElementDesign, PinProposal } from '../logic/library/combine';
import { saveElements } from '../logic/library/personalLibrary';
import type { ProjectState } from '../types';

interface Options {
  /** The circuit on the canvas. */
  circuit: MutableRefObject<ProjectState>;
  onEdit: (circuit: ProjectState) => void;
  /** Called when the new element is in My Library. */
  onStored: () => void;
  onProblem: (message: string) => void;
}

/**
 * Combine parts.
 * @param options - The canvas and what to do with the result
 * @returns A function that starts it for some parts, and the window while it is open
 */
export function useCombine({ circuit, onEdit, onStored, onProblem }: Options): {
  combine: (ids: ReadonlySet<string>) => void;
  dialog: React.ReactElement | null;
} {
  const [chosen, setChosen] = useState<{ ids: ReadonlySet<string>; pins: PinProposal[] } | null>(null);

  const combine = useCallback(
    (ids: ReadonlySet<string>) => {
      const pins = proposePins(circuit.current, ids);
      if (pins) setChosen({ ids, pins });
      else onProblem('Select at least one part to combine. Inputs, outputs, VDD and GND only become its pins.');
    },
    [circuit, onProblem]
  );

  const finish = (design: ElementDesign): void => {
    if (!chosen) return;
    setChosen(null);
    const element = makeElement(circuit.current, chosen.ids, design, newId);
    if (!saveElements([element])) {
      onProblem('This browser could not store the element. Free some space and try again.');
      return;
    }
    onEdit(replaceByElement(circuit.current, chosen.ids, element, newId));
    onStored();
  };

  return {
    combine,
    dialog: chosen && (
      <ElementDialog title="Combine into one element" action="Combine" pins={chosen.pins} onDone={finish} onClose={() => setChosen(null)} />
    ),
  };
}

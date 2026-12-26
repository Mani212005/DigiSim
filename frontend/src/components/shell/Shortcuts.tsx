/**
 * @file Shortcuts.tsx
 * @description The list of keys and mouse moves. The keys themselves are in useShortcuts.ts and
 * CommandBar.tsx, the moves in Canvas.tsx.
 */

import React from 'react';
import { Dialog } from '../../ui/Dialog';
import { COMMAND_KEY } from './commands';
import './Shortcuts.css';

type Shortcut = [what: string, ...keys: string[]];

const GROUPS: [title: string, shortcuts: Shortcut[]][] = [
  ['Edit', [
    ['Find a part or a command', `${COMMAND_KEY} K`],
    ['Undo', `${COMMAND_KEY} Z`],
    ['Redo', `${COMMAND_KEY} Shift Z`],
    ['Duplicate', `${COMMAND_KEY} D`],
    ['Combine parts', `${COMMAND_KEY} G`],
    ['Select all', `${COMMAND_KEY} A`],
    ['Delete', 'Delete'],
  ]],
  ['Tools', [
    ['Select', 'V'],
    ['Wire', 'W'],
    ['Pan', 'H'],
  ]],
  ['Simulation', [
    ['Run or pause', 'Space'],
    ['Graph', 'G'],
    ['Truth table', 'T'],
    ['Problems', 'P'],
  ]],
  ['View', [
    ['Fit to screen', '0'],
    ['Move the view', 'Scroll', 'Right drag'],
    ['Zoom', 'Pinch', `${COMMAND_KEY} Scroll`],
  ]],
  ['With the mouse', [
    ['Select an area', 'Drag'],
    ['Add to the selection', 'Shift Click'],
    ['Rename a part, open a chip', 'Double-click'],
  ]],
  ['Help', [
    ['This list', '?'],
    ['Close, or leave a chip', 'Esc'],
  ]],
];

/** The window with the shortcuts. */
export function Shortcuts({ onClose }: { onClose: () => void }): React.ReactElement {
  return (
    <Dialog title="Keyboard shortcuts" size="wide" onClose={onClose}>
      <div className="dialog__body shortcuts">
        {GROUPS.map(([title, shortcuts]) => (
          <section key={title} aria-label={title}>
            <h3>{title}</h3>
            <dl>
              {shortcuts.map(([what, ...keys]) => (
                <div key={what}>
                  <dt>{what}</dt>
                  <dd>{keys.map((key) => <kbd key={key}>{key}</kbd>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

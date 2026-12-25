/**
 * @file PartsTray.tsx
 * @description The white sheet above the command bar: every part as it looks in your hand, to drag
 * or click, and under them the commands.
 */

import React, { useEffect, useRef } from 'react';
import { RealPart } from '../../ui/parts/RealPart';
import { Icon } from '../../ui/Icon';
import type { IconName } from '../../ui/Icon';
import { openElement } from '../../hooks/useCellNavigation';
import type { OwnChips } from '../../hooks/useOwnChips';
import { MY_CHIPS } from './commands';
import type { Command, Tile } from './commands';
import './PartsTray.css';

export const TRAY_ID = 'parts-tray';
export const optionId = (index: number): string => `${TRAY_ID}-${index}`;

export interface PartsTrayProps {
  /** What to show, in reading order: tiles first, then the rest. */
  shown: Command[];
  /** The one the arrow keys are at, or -1. */
  current: number;
  onPoint: (index: number) => void;
  onRun: (command: Command) => void;
  onDrag: (isDragging: boolean) => void;
  /** Something was typed, so there are fewer parts and all fitting commands. */
  isSearch: boolean;
  /** Shows every command instead of the parts. */
  onShowAll?: () => void;
  chips: OwnChips;
  onClose: () => void;
}

/** Hand the part to the canvas, with only its drawing under the pointer. */
function startDrag(event: React.DragEvent<HTMLElement>, { drop }: Tile): void {
  event.dataTransfer.setData('application/digisim', JSON.stringify(drop));
  event.dataTransfer.effectAllowed = 'move';
  const drawing = event.currentTarget.querySelector('.tray__drawing');
  if (drawing) event.dataTransfer.setDragImage(drawing, drawing.clientWidth / 2, drawing.clientHeight / 2);
}

/** Open, edit and delete for a chip the user made. */
function ChipActions({ name, id, chips, onClose }: { name: string; id: string; chips: OwnChips; onClose: () => void }): React.ReactElement {
  const actions: [string, IconName, string, () => void][] = [
    ['Open', 'chip', 'Look inside and change the circuit', () => openElement(id)],
    ['Edit', 'edit', 'Change its name, pins and shape', () => chips.edit(id)],
    ['Delete', 'trash', 'Delete', () => chips.remove(id)],
  ];
  return (
    <div className="tray__chip-actions">
      {actions.map(([action, icon, about, run]) => (
        <button
          key={action}
          type="button"
          aria-label={`${action} ${name}`}
          title={about}
          onClick={() => {
            if (action !== 'Delete') onClose();
            run();
          }}
        >
          <Icon name={icon} size={15} />
        </button>
      ))}
    </div>
  );
}

/**
 * The tray.
 * @param props - What to show and what to do with it
 * @returns The sheet, sized by what is in it
 */
export function PartsTray({ shown, current, onPoint, onRun, onDrag, isSearch, onShowAll, chips, onClose }: PartsTrayProps): React.ReactElement {
  const tray = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Not in every browser and not in tests.
    if (current >= 0) tray.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  const tiles = shown.flatMap((command, index) => (command.tile ? [{ command, index, tile: command.tile }] : []));
  const others = shown.flatMap((command, index) => (command.tile ? [] : [{ command, index }]));
  const headings = tiles.map(({ tile }) => tile.section);
  const hasChips = headings.includes(MY_CHIPS);
  if (!hasChips) headings.push(MY_CHIPS);
  const sections = isSearch ? [''] : Array.from(new Set(headings));
  // The few usual commands need no headings.
  const groups = isSearch || onShowAll ? [''] : Array.from(new Set(others.map(({ command }) => command.group)));
  const pointed = shown[current];

  /** What an option needs, whatever it looks like. */
  const option = (command: Command, index: number): React.HTMLAttributes<HTMLElement> => ({
    id: optionId(index),
    role: 'option',
    'aria-selected': index === current,
    onMouseMove: () => index !== current && onPoint(index),
    onClick: () => onRun(command),
  });

  const chipFiles = (
    <span className="tray__files">
      <button type="button" onClick={chips.importFile}>Import</button>
      {chips.exportAll && <button type="button" onClick={chips.exportAll}>Export</button>}
    </span>
  );

  return (
    <div className="tray" ref={tray}>
      <div id={TRAY_ID} role="listbox" aria-label="Parts and commands">
        {shown.length === 0 && <p className="tray__none">Nothing fits that. Try the name of a part, like NMOS, or an action, like export.</p>}
        {tiles.length > 0 && (
          <div className="tray__parts">
            {sections.map((section) => (
              <section key={section} className={`tray__section${section === MY_CHIPS ? ' tray__section--own' : ''}`} role="presentation">
                {section && (
                  <h3>
                    {section}
                    {section === MY_CHIPS && chipFiles}
                  </h3>
                )}
                {section === MY_CHIPS && !hasChips && <p className="tray__hint">Select parts and combine them to make a chip of your own.</p>}
                <div className="tray__tiles">
                  {tiles.filter(({ tile }) => !section || tile.section === section).map(({ command, index, tile }) => (
                    <div key={command.id} className={`tray__place${tile.ownId ? ' tray__place--own' : ''}`}>
                      <div
                        {...option(command, index)}
                        className="tray__tile"
                        aria-label={`Add ${command.title}`}
                        draggable
                        onDragStart={(event) => {
                          startDrag(event, tile);
                          onDrag(true);
                        }}
                        onDragEnd={() => onDrag(false)}
                      >
                        <span className="tray__drawing"><RealPart type={tile.type} values={{ label: tile.name, pins: tile.pins }} /></span>
                        <span className="tray__name">{tile.name}</span>
                      </div>
                      {tile.ownId && <ChipActions name={tile.name} id={tile.ownId} chips={chips} onClose={onClose} />}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {tiles.length > 0 && (
          <p className="tray__about" role="presentation">
            {pointed?.tile ? <><b>{pointed.title}</b> {pointed.description}</> : 'Drag a part onto the canvas, or click to place it.'}
          </p>
        )}
        {groups.map((group) => {
          const commands = others.filter(({ command }) => !group || command.group === group);
          return commands.length > 0 && (
            <div key={group} className={`tray__commands${tiles.length > 0 ? ' tray__commands--under' : ''}`} role="presentation">
              {group && <h3>{group}</h3>}
              {commands.map(({ command, index }) => (
                <div key={command.id} {...option(command, index)} className="tray__command" aria-label={command.title}>
                  {command.title}
                  {(command.shortcut ?? command.description) && <em>{command.shortcut ?? command.description}</em>}
                </div>
              ))}
              {onShowAll && <button type="button" className="tray__all" onClick={onShowAll}>All commands</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

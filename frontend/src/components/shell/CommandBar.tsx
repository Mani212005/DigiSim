/**
 * @file CommandBar.tsx
 * @description The black bar under the canvas: type to add a part or to run any action. The list
 * opens above it. Cmd K or Ctrl K jumps to it from anywhere.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../ui/Icon';
import { COMMAND_KEY, findCommands, listCommands } from './commands';
import type { Command } from './commands';
import type { ShellActions } from './shellActions';
import './CommandBar.css';

const LIST_ID = 'command-list';
const optionId = (index: number): string => `${LIST_ID}-${index}`;

/** The list, only there while the bar is in use. */
function CommandList({ found, current, onPoint, onRun }: {
  found: Command[];
  current: number;
  onPoint: (index: number) => void;
  onRun: (command: Command) => void;
}): React.ReactElement {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Not in every browser and not in tests.
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  return (
    // Keeps the caret in the field, so that a click here does not close the list first.
    <div className="command-list" id={LIST_ID} role="listbox" aria-label="Parts and commands" ref={list} onMouseDown={(event) => event.preventDefault()}>
      {found.length === 0 && <p className="command-list__none">Nothing fits that. Try the name of a part, like NMOS, or an action, like export.</p>}
      {found.map((command, index) => (
        <React.Fragment key={command.id}>
          {command.group !== found[index - 1]?.group && <div className="command-list__group" role="presentation">{command.group}</div>}
          <div
            className="command-list__item"
            id={optionId(index)}
            role="option"
            aria-selected={index === current}
            aria-label={command.title}
            onMouseMove={() => index !== current && onPoint(index)}
            onClick={() => onRun(command)}
          >
            <span className="command-list__title">{command.title}</span>
            {command.description && <span className="command-list__about">{command.description}</span>}
            {command.shortcut && <kbd>{command.shortcut}</kbd>}
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

/**
 * The command bar.
 * @param props - What the app can do now, and a handle on the field for others that point to it
 * @returns The bar, with its list while in use
 */
export function CommandBar({ actions, field }: { actions: ShellActions; field: React.RefObject<HTMLInputElement | null> }): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [current, setCurrent] = useState(0);
  const found = useMemo(() => {
    if (!isOpen) return [];
    const best = findCommands(listCommands(actions), typed);
    // Keep the groups whole, in the order of their best match.
    const groups = Array.from(new Set(best.map(({ group }) => group)));
    return groups.flatMap((group) => best.filter((command) => command.group === group));
  }, [isOpen, typed, actions]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      if (document.activeElement === field.current) field.current?.blur();
      else field.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [field]);

  const close = (): void => {
    setIsOpen(false);
    setTyped('');
    setCurrent(0);
  };

  const run = (command: Command): void => {
    field.current?.blur();
    close();
    command.run();
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') field.current?.blur();
    else if (event.key === 'Enter' && found[current]) run(found[current]);
    else if (event.key === 'ArrowDown') setCurrent((current + 1) % Math.max(1, found.length));
    else if (event.key === 'ArrowUp') setCurrent((current + found.length - 1) % Math.max(1, found.length));
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="command-bar">
      {isOpen && <CommandList found={found} current={current} onPoint={setCurrent} onRun={run} />}
      <label className="command-bar__field">
        <Icon name="search" size={18} />
        <input
          ref={field}
          role="combobox"
          aria-label="Add a part or run a command"
          aria-expanded={isOpen}
          aria-controls={LIST_ID}
          aria-activedescendant={isOpen && found.length > 0 ? optionId(current) : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder="Add a part or run a command"
          value={typed}
          onFocus={() => setIsOpen(true)}
          onBlur={close}
          onChange={(event) => {
            setTyped(event.target.value);
            setCurrent(0);
          }}
          onKeyDown={onKeyDown}
        />
        <kbd>{COMMAND_KEY} K</kbd>
      </label>
    </div>
  );
}

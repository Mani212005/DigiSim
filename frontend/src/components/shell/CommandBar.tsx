/**
 * @file CommandBar.tsx
 * @description The black bar under the canvas: type to add a part or to run any action. The tray
 * with the parts opens above it. Cmd K or Ctrl K jumps to it from anywhere.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../ui/Icon';
import type { IconName } from '../../ui/Icon';
import type { Tool } from '../../hooks/useCanvasTools';
import { useOwnChips } from '../../hooks/useOwnChips';
import { COMMAND_KEY, findCommands, listCommands, USUAL_COMMANDS } from './commands';
import type { Command } from './commands';
import { nextOption } from './nextOption';
import type { ArrowKey } from './nextOption';
import { optionId, PartsTray, TRAY_ID } from './PartsTray';
import type { ShellActions } from './shellActions';
import './CommandBar.css';

const TOOLS: { tool: Tool; icon: IconName; label: string }[] = [
  { tool: 'select', icon: 'cursor', label: 'Select (V)' },
  { tool: 'wire', icon: 'wire', label: 'Wire (W)' },
  { tool: 'pan', icon: 'hand', label: 'Pan (H)' },
];

/**
 * What the tray shows, in reading order, and which of it fits best.
 * @param commands - Everything there is
 * @param typed - What was typed
 * @param isAll - Every command was asked for
 */
function choose(commands: Command[], typed: string, isAll: boolean): { shown: Command[]; best: number } {
  if (typed.trim()) {
    const found = findCommands(commands, typed);
    const shown = [...found.filter(({ tile }) => tile), ...found.filter(({ tile }) => !tile)];
    return { shown, best: shown.indexOf(found[0]) };
  }
  const shown = isAll
    ? commands.filter(({ tile, group }) => !tile && group !== 'In this circuit')
    : [
        ...commands.filter(({ tile }) => tile),
        ...USUAL_COMMANDS.flatMap((title) => commands.filter((command) => command.title === title && command.group !== 'In this circuit' && !command.tile)),
      ];
  return { shown, best: -1 };
}

/**
 * The command bar.
 * @param props - What the app can do now, and a handle on the field for others that point to it
 * @returns The bar, with the tray while in use
 */
export function CommandBar({ actions, field }: { actions: ShellActions; field: React.RefObject<HTMLInputElement | null> }): React.ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isAll, setIsAll] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [typed, setTyped] = useState('');
  /** Where the arrow keys or the pointer went. Until then the best fit counts. */
  const [pointed, setPointed] = useState<number | null>(null);
  const chips = useOwnChips(actions.report);
  const { shown, best } = useMemo(
    () => (isOpen ? choose(listCommands(actions), typed, isAll) : { shown: [], best: -1 }),
    [isOpen, typed, isAll, actions]
  );
  const current = Math.min(pointed ?? best, shown.length - 1);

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
    if (root.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    setIsOpen(false);
    setIsAll(false);
    setIsDragging(false);
    setTyped('');
    setPointed(null);
  };

  const run = (command: Command): void => {
    close();
    command.run();
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (!isOpen) return;
    if (event.key === 'Escape') close();
    // A button in the tray keeps its own keys.
    else if ((event.target as HTMLElement).closest('button')) return;
    else if (event.key === 'Enter' && shown[current]) run(shown[current]);
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || (!typed && (event.key === 'ArrowLeft' || event.key === 'ArrowRight'))) {
      const options = root.current?.querySelectorAll('[role="option"]') ?? [];
      setPointed(nextOption(Array.from(options, (option) => option.getBoundingClientRect()), current, event.key as ArrowKey));
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={root}
      className={`command${isDragging ? ' command--dragging' : ''}`}
      // A click on the tray moves the focus there, so that it stays open.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onBlur={({ relatedTarget }) => {
        if (!root.current?.contains(relatedTarget)) close();
      }}
    >
      {isOpen && (
        <PartsTray
          shown={shown}
          current={current}
          onPoint={setPointed}
          onRun={run}
          onDrag={(isStarting) => {
            // The browser first takes its picture of the part, and only then may the tray go.
            if (isStarting) setTimeout(() => setIsDragging(true));
            else close();
          }}
          isSearch={typed.trim() !== ''}
          onShowAll={typed.trim() || isAll ? undefined : () => {
            setIsAll(true);
            setPointed(null);
            field.current?.focus();
          }}
          chips={chips}
          onClose={close}
        />
      )}
      <div className="command-bar">
        <label className="command-bar__field">
          <Icon name="search" size={18} />
          <input
            ref={field}
            role="combobox"
            aria-label="Add a part or run a command"
            aria-expanded={isOpen}
            aria-controls={TRAY_ID}
            aria-activedescendant={current >= 0 ? optionId(current) : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            placeholder="Add a part or run a command"
            value={typed}
            onFocus={() => setIsOpen(true)}
            onChange={(event) => {
              setTyped(event.target.value);
              setPointed(null);
            }}
          />
          <kbd>{COMMAND_KEY} K</kbd>
        </label>
        <div className="command-bar__tools" role="group" aria-label="Tools">
          {TOOLS.map(({ tool, icon, label }) => (
            <button key={tool} type="button" aria-label={label} title={label} aria-pressed={actions.tool === tool} onClick={() => actions.setTool(tool)}>
              <Icon name={icon} size={18} />
            </button>
          ))}
        </div>
        {/* On a phone: the parts without the keyboard, which would cover them. */}
        <button
          type="button"
          className="command-bar__parts"
          aria-label="Parts"
          aria-expanded={isOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (isOpen) {
              close();
              return;
            }
            setIsOpen(true);
            root.current?.focus();
          }}
        >
          <Icon name="parts" size={20} />
        </button>
      </div>
      {chips.extras}
    </div>
  );
}

/**
 * @file Header.tsx
 * @description The quiet line above the canvas: the file and whether it is saved, undo and redo,
 * help, light or dark, the graph, running or paused, and the account.
 */

import React from 'react';
import { Icon } from '../../ui/Icon';
import type { IconName } from '../../ui/Icon';
import type { SaveStatus } from '../../types';
import { Menu } from './Menu';
import type { ShellActions } from './shellActions';
import './Header.css';

const SAVE_WORDS: Record<SaveStatus, string> = {
  idle: '',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved yet',
  conflict: 'Changed elsewhere',
};

export interface HeaderProps {
  actions: ShellActions;
  /** Name of the open project, if one is open. */
  projectName?: string;
  saveStatus: SaveStatus;
  /** Email of the signed-in user. */
  account?: string;
  /** Nobody is signed in. Neither this nor an account is known while the session loads. */
  isGuest: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

/** One small round button that shows only an icon. */
function IconButton({ icon, label, onClick, className = '' }: { icon: IconName; label: string; onClick?: () => void; className?: string }): React.ReactElement {
  return (
    <button type="button" className={`header__icon ${className}`} aria-label={label} title={label} disabled={!onClick} onClick={onClick}>
      <Icon name={icon} size={18} />
    </button>
  );
}

/** A switch in the wire: closed while the circuit runs. */
function RunSwitch(): React.ReactElement {
  return (
    <svg className="run-switch" viewBox="0 0 30 16" aria-hidden="true">
      <path d="M1 10H6M24 10H29" />
      <path className="run-switch__arm" d="M9 10L22 4" />
      <circle cx="8" cy="10" r="2.4" />
      <circle cx="22" cy="10" r="2.4" />
    </svg>
  );
}

/**
 * The header.
 * @param props - What the app can do now, the open file, and the account
 * @returns The line above the canvas
 */
export function Header({ actions, projectName, saveStatus, account, isGuest, onSignIn, onSignOut }: HeaderProps): React.ReactElement {
  const { isRunning, theme } = actions;
  const name = projectName ?? 'Draft';
  return (
    <header className="header">
      <span className="header__brand">
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
          <path d="M3 3.5V18.5L15 11Z" fill="currentColor" />
          <circle cx="18" cy="11" r="2.4" />
        </svg>
        <span>DigiSim</span>
      </span>

      <Menu
        label={`File: ${name}`}
        className="header__file"
        items={[
          { label: 'Projects', run: actions.openProjects },
          { label: 'Project inventory', run: actions.openInventory },
          { label: 'Close project', run: actions.closeProject },
          { label: 'Examples', run: actions.openExamples, isFirstOfGroup: true },
          { label: 'Import netlist', run: actions.importNetlist },
          { label: 'Export JSON', run: actions.exportJson, isFirstOfGroup: true },
          { label: 'Export SPICE', run: actions.exportSpice },
          { label: 'Export Spectre', run: actions.exportSpectre },
          { label: 'Export Gerber', run: actions.exportGerber },
        ]}
      >
        <Icon name="folder" size={18} />
        <span className="header__file-name">{name}</span>
        <Icon name="chevronDown" size={14} />
      </Menu>
      <span className="header__saved" role="status">{SAVE_WORDS[saveStatus]}</span>

      <span className="header__space" />

      <div className="look-switch" role="group" aria-label="How parts look">
        {(['Symbols', 'Real parts'] as const).map((look) => {
          const isShown = (look === 'Real parts') === actions.isReal;
          return (
            <button key={look} type="button" aria-pressed={isShown} onClick={isShown ? undefined : actions.toggleLook}>
              {look}
            </button>
          );
        })}
      </div>
      <IconButton icon="undo" label="Undo" onClick={actions.undo} />
      <IconButton icon="redo" label="Redo" onClick={actions.redo} className="header__wide-only" />
      <Menu
        label="Help"
        className="header__icon header__wide-only"
        align="right"
        items={[
          { label: 'How it works', run: actions.openGuide },
          { label: 'Keyboard shortcuts', run: actions.openShortcuts, shortcut: '?' },
        ]}
      >
        <Icon name="help" size={18} />
      </Menu>
      <IconButton icon={theme === 'dark' ? 'sun' : 'moon'} label={theme === 'dark' ? 'Light colours' : 'Dark colours'} onClick={actions.toggleTheme} className="header__wide-only" />

      <button type="button" className="header__graph" onClick={actions.toggleGraph} aria-pressed={actions.isGraphOpen} aria-label="Graph" title="Signals over time (G)">
        <Icon name="graph" size={18} />
        <span>Graph</span>
      </button>
      {!isRunning && (
        <>
          <IconButton icon="step" label="Step" onClick={actions.step} />
          <IconButton icon="reset" label="Reset" onClick={actions.restart} />
        </>
      )}
      <button type="button" className={`header__run${isRunning ? ' header__run--on' : ''}`} onClick={actions.toggleRun} aria-pressed={isRunning} title="Run or pause (Space)">
        <RunSwitch />
        {isRunning ? 'Running' : 'Paused'}
      </button>

      {account ? (
        <Menu label="Account" className="header__icon" align="right" heading={account} items={[{ label: 'Sign out', run: onSignOut }]}>
          <Icon name="user" size={18} />
        </Menu>
      ) : (
        isGuest && (
          <button type="button" className="header__sign-in" onClick={onSignIn}>
            Sign in
          </button>
        )
      )}
    </header>
  );
}

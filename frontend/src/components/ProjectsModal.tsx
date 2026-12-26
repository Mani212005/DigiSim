/**
 * @file ProjectsModal.tsx
 * @description The projects of the signed-in user: open, rename, delete, and start a new one. A guest
 * is asked to sign in. The circuit itself stays in App, which is told what to open or create.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useProjects } from '../hooks/useProjects';
import type { ProjectFolder, ProjectsModalProps } from '../types';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import './ProjectsModal.css';

/**
 * Render an ISO timestamp as a compact "how long ago" string.
 * @param iso - ISO-8601 timestamp
 * @returns Relative age like "just now", "5 min ago", "3 days ago", or a date
 */
function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const minutes = Math.floor((Date.now() - then) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (60 * 24));
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`;
  return `on ${new Date(then).toLocaleDateString()}`;
}

/**
 * Projects (folder list / create / rename / delete) modal.
 * @param props - Active folder id, open-folder callback, and close handler
 * @returns Rendered modal
 */
function ProjectsModal({
  activeProjectId,
  onOpenProject,
  onCreateProject,
  onProjectRenamed,
  onProjectDeleted,
  onClose,
}: ProjectsModalProps): React.ReactElement {
  const { user, openSignIn } = useAuth();
  const api = useProjects();

  const [folders, setFolders] = useState<ProjectFolder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // With nothing open, the canvas has no home yet, so saving it is the likely wish.
  const [keepCanvas, setKeepCanvas] = useState(activeProjectId === null);
  const [busy, setBusy] = useState(false);
  const [renameId, setRenameId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setFolders(await api.list());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (user) refresh();
    else setLoading(false);
  }, [user, refresh]);

  /** Create a folder from the form. App opens it. */
  const create = async (): Promise<void> => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onCreateProject(name.trim(), description.trim(), keepCanvas);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  /**
   * Commit an in-place rename.
   * @param folder - Folder being renamed
   */
  const rename = async (folder: ProjectFolder): Promise<void> => {
    const next = renameValue.trim();
    setRenameId(null);
    if (!next || next === folder.name) return;
    try {
      onProjectRenamed(await api.update(folder.id, { name: next }));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  /**
   * Delete a folder after the inline confirmation.
   * @param folder - Folder to delete
   */
  const remove = async (folder: ProjectFolder): Promise<void> => {
    setConfirmDeleteId(null);
    try {
      await api.remove(folder.id);
      onProjectDeleted(folder.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  // A guest's circuit lives in this browser. Projects need an account.
  if (!user) {
    return (
      <Dialog title="Projects need an account" size="small" onClose={onClose}>
        <p className="dialog__body">
          Your circuit is kept in this browser. Sign in or create a free account to save it as a
          project and open it on any device. What is on the canvas stays there.
        </p>
        <footer className="dialog__foot">
          <button type="button" className="dialog__button" onClick={onClose}>
            Not now
          </button>
          <button
            type="button"
            className="dialog__button dialog__button--main"
            onClick={() => {
              onClose();
              openSignIn();
            }}
          >
            Sign in
          </button>
        </footer>
      </Dialog>
    );
  }

  /** One project: its name to open it, or the question whether to delete it, or its new name. */
  const row = (folder: ProjectFolder): React.ReactElement => {
    if (confirmDeleteId === folder.id) {
      return (
        <li key={folder.id} className="project project--asks">
          <p>Delete “{folder.name}” and its circuit? This cannot be undone.</p>
          <button type="button" className="dialog__button" autoFocus onClick={() => setConfirmDeleteId(null)}>Keep</button>
          <button type="button" className="dialog__button dialog__button--problem" onClick={() => remove(folder)}>Delete</button>
        </li>
      );
    }
    if (renameId === folder.id) {
      return (
        <li key={folder.id} className="project">
          <input
            className="dialog__input"
            value={renameValue}
            maxLength={120}
            autoFocus
            aria-label={`New name for ${folder.name}`}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={() => rename(folder)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') rename(folder);
              if (e.key === 'Escape') {
                // It leaves the name, not the window.
                e.stopPropagation();
                setRenameId(null);
              }
            }}
          />
        </li>
      );
    }
    const isOpen = folder.id === activeProjectId;
    return (
      <li key={folder.id} className={`project${isOpen ? ' project--open' : ''}`}>
        <button type="button" className="project__open" onClick={() => onOpenProject(folder)}>
          <strong>{folder.name}</strong>
          {folder.description && <span>{folder.description}</span>}
          <span>{isOpen ? 'Open now' : `Changed ${timeAgo(folder.updated_at)}`}</span>
        </button>
        <button
          type="button"
          className="dialog__icon"
          title="Rename"
          aria-label={`Rename ${folder.name}`}
          onClick={() => {
            setRenameId(folder.id);
            setRenameValue(folder.name);
          }}
        >
          <Icon name="edit" />
        </button>
        <button type="button" className="dialog__icon" title="Delete" aria-label={`Delete ${folder.name}`} onClick={() => setConfirmDeleteId(folder.id)}>
          <Icon name="trash" />
        </button>
      </li>
    );
  };

  return (
    <Dialog title="Projects" isForm={creating && name.trim() !== ''} onClose={onClose}>
      {creating && (
        <form
          className="projects__new"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <label className="dialog__field">
            Name
            <input className="dialog__input" value={name} maxLength={120} autoFocus aria-label="Folder name" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="dialog__field">
            Description, if you like
            <textarea className="dialog__input" value={description} rows={2} aria-label="Folder description" onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label className="dialog__check">
            <input type="checkbox" checked={keepCanvas} onChange={(e) => setKeepCanvas(e.target.checked)} />
            Start with the circuit on the canvas
          </label>
          <button type="submit" className="dialog__button dialog__button--main" disabled={!name.trim() || busy}>
            {busy ? 'Creating' : 'Create'}
          </button>
        </form>
      )}

      {error && <p className="dialog__problem projects__problem" role="alert">{error}</p>}

      <ul className="dialog__body projects" aria-busy={loading}>
        {loading && [1, 2, 3].map((nth) => <li key={nth} className="project project--coming" aria-label="Loading" />)}
        {!loading && !error && folders.length === 0 && !creating && (
          <li><p>No projects yet. Make one to keep the circuit on your canvas.</p></li>
        )}
        {folders.map(row)}
      </ul>

      {!creating && (
        <footer className="dialog__foot">
          <button type="button" className="dialog__button dialog__button--main" onClick={() => setCreating(true)}>
            <Icon name="plus" />
            New project
          </button>
        </footer>
      )}
    </Dialog>
  );
}

export default ProjectsModal;

/**
 * @file InventoryModal.tsx
 * @description Project inventory (parts list) modal. Rows bind to library
 * components via fuzzy search; each bound row can hold private reference photos,
 * with quality feedback. Unbound rows can become your own library entry in one click.
 * Circuit state stays in App; this modal only manages inventory + library data.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLibrary } from '../hooks/useLibrary';
import type {
  EnrollResponse,
  InventoryItem,
  InventoryModalProps,
  LibraryComponentDetail,
  LibrarySearchResult,
} from '../types';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import './InventoryModal.css';

/** Human-readable chip text for an enrollment warning token. */
const WARNING_TEXT: Record<string, string> = {
  blurry: 'It is blurred. Take it again if you can.',
  too_dark: 'It is too dark.',
  too_bright: 'It is too bright.',
};

/**
 * Render one enrollment warning as user-facing text.
 * @param warning - Warning token from the backend
 * @returns Words for the note
 */
function warningLabel(warning: string): string {
  return WARNING_TEXT[warning] ?? warning;
}

/**
 * Project inventory modal.
 * @param props - Folder id/name and close handler
 * @returns Rendered modal
 */
function InventoryModal({
  folderId,
  projectName,
  onClose,
}: InventoryModalProps): React.ReactElement {
  const api = useLibrary();

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add-row form.
  const [designator, setDesignator] = useState('');
  const [name, setName] = useState('');
  const [qty, setQty] = useState('1');
  const [value, setValue] = useState('');
  const [boundId, setBoundId] = useState<number | null>(null);
  const [results, setResults] = useState<LibrarySearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);

  // Enrollment strip.
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<LibraryComponentDetail | null>(null);
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [lastEnroll, setLastEnroll] = useState<EnrollResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fail = useCallback((err: unknown): void => {
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  useEffect(() => {
    api
      .listInventory(folderId)
      .then(setItems)
      .catch(fail)
      .finally(() => setLoading(false));
  }, [api, folderId, fail]);

  // Debounced library search driven by the name field.
  useEffect(() => {
    if (boundId !== null || name.trim().length < 2) {
      setResults([]);
      return undefined;
    }
    const timer = setTimeout(() => {
      api
        .search(name.trim())
        .then((hits) => {
          setResults(hits.slice(0, 6));
          setSearchOpen(true);
        })
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [name, boundId, api]);

  /** Add the drafted row to the inventory. */
  const addItem = async (): Promise<void> => {
    if (!name.trim()) return;
    try {
      const created = await api.addInventory(folderId, [
        {
          designator: designator.trim(),
          name: name.trim(),
          qty: Math.max(1, parseInt(qty, 10) || 1),
          value: value.trim(),
          library_component_id: boundId,
        },
      ]);
      setItems((rows) => rows.concat(created));
      setDesignator('');
      setName('');
      setQty('1');
      setValue('');
      setBoundId(null);
      setSearchOpen(false);
      setError(null);
    } catch (err) {
      fail(err);
    }
  };

  /**
   * Delete one inventory row.
   * @param item - Row to delete
   */
  const removeItem = async (item: InventoryItem): Promise<void> => {
    try {
      await api.deleteInventory(folderId, item.id);
      setItems((rows) => rows.filter((r) => r.id !== item.id));
      if (expandedId === item.id) setExpandedId(null);
    } catch (err) {
      fail(err);
    }
  };

  /**
   * Toggle the enrollment strip for a row, loading its library detail.
   * @param item - Row to expand/collapse
   */
  const toggleEnroll = async (item: InventoryItem): Promise<void> => {
    setLastEnroll(null);
    if (expandedId === item.id) {
      setExpandedId(null);
      setDetail(null);
      return;
    }
    setExpandedId(item.id);
    setDetail(null);
    if (item.library_component_id !== null) {
      try {
        setDetail(await api.getComponent(item.library_component_id));
      } catch (err) {
        fail(err);
      }
    }
  };

  /**
   * Create the user's own library entry for an unbound row and bind it.
   * @param item - Unbound inventory row
   */
  const createAndBind = async (item: InventoryItem): Promise<void> => {
    try {
      const component = await api.createComponent(item.name_raw);
      const updated = await api.updateInventory(folderId, item.id, {
        library_component_id: component.id,
      });
      setItems((rows) => rows.map((r) => (r.id === item.id ? updated : r)));
      setDetail(await api.getComponent(component.id));
      setError(null);
    } catch (err) {
      fail(err);
    }
  };

  /**
   * Enroll a chosen reference image for the expanded row's component.
   * @param event - File input change event
   */
  const onEnrollFile = async (
    event: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !detail) return;
    setEnrollBusy(true);
    setLastEnroll(null);
    try {
      const result = await api.enrollImage(detail.id, file);
      setLastEnroll(result);
      setDetail(await api.getComponent(detail.id));
      setError(null);
    } catch (err) {
      fail(err);
    } finally {
      setEnrollBusy(false);
    }
  };

  /**
   * Delete one reference photo.
   * @param imageId - Photo to delete
   */
  const removePhoto = async (imageId: number): Promise<void> => {
    if (!detail) return;
    try {
      await api.removeImage(imageId);
      setLastEnroll(null);
      setDetail(await api.getComponent(detail.id));
      setError(null);
    } catch (err) {
      fail(err);
    }
  };

  /** The photos of a part, below its row. */
  const photos = (item: InventoryItem): React.ReactElement => {
    if (item.library_component_id === null) {
      return (
        <div className="stock__photos">
          <p>“{item.name_raw}” is not in the library yet. Make your own entry to keep photos of it.</p>
          <button type="button" className="dialog__button" onClick={() => createAndBind(item)}>
            Create library entry
          </button>
        </div>
      );
    }
    if (detail === null) return <div className="stock__photos"><p>Loading photos</p></div>;
    return (
      <div className="stock__photos">
        {detail.images.length === 0 && <p>No photos yet. You can keep up to 20 in your account.</p>}
        {detail.images.map((image) => (
          <div key={image.id} className="stock__photo">
            <img src={api.imageUrl(image.id)} alt={`${detail.canonical_name} reference`} crossOrigin="use-credentials" />
            <button type="button" className="dialog__icon" aria-label={`Remove this photo of ${detail.canonical_name}`} onClick={() => removePhoto(image.id)}>
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
        <button type="button" className="dialog__button" disabled={enrollBusy} onClick={() => fileInputRef.current?.click()}>
          <Icon name="camera" />
          {enrollBusy ? 'Adding' : 'Add photo'}
        </button>
        {lastEnroll && <p role="status">{['Photo added.', ...lastEnroll.warnings.map(warningLabel)].join(' ')}</p>}
      </div>
    );
  };

  return (
    <Dialog title={`Inventory of ${projectName}`} size="wide" isForm onClose={onClose}>
      <form
        className="stock__new"
        onSubmit={(event) => {
          event.preventDefault();
          addItem();
        }}
      >
        <input className="dialog__input" placeholder="U1" value={designator} maxLength={24} aria-label="Designator" onChange={(e) => setDesignator(e.target.value)} />
        <div className="stock__name">
          <input
            className="dialog__input"
            placeholder="Name of the part, such as esp32"
            value={name}
            maxLength={120}
            aria-label="Component name"
            onChange={(e) => {
              setName(e.target.value);
              setBoundId(null);
            }}
            onFocus={() => results.length > 0 && setSearchOpen(true)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || !searchOpen) return;
              // It closes the list, not the window.
              e.stopPropagation();
              setSearchOpen(false);
            }}
          />
          {boundId !== null && <span className="stock__known"><Icon name="check" size={13} />In the library</span>}
          {searchOpen && results.length > 0 && (
            <ul className="stock__found" role="listbox">
              {results.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setName(hit.canonical_name);
                      setBoundId(hit.id);
                      setSearchOpen(false);
                    }}
                  >
                    <strong>{hit.canonical_name}</strong>
                    {hit.verified && <Icon name="check" size={13} label="Checked" />}
                    <span>{hit.category}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <input className="dialog__input" type="number" min={1} max={999} value={qty} aria-label="Quantity" onChange={(e) => setQty(e.target.value)} />
        <input className="dialog__input" placeholder="220 Ω" value={value} maxLength={64} aria-label="Value" onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="dialog__button dialog__button--main" disabled={!name.trim()}>
          Add
        </button>
      </form>

      {error && <p className="dialog__problem stock__problem" role="alert">{error}</p>}

      <ul className="dialog__body stock">
        {loading && <li><p>Loading the parts</p></li>}
        {!loading && !error && items.length === 0 && (
          <li><p>No parts yet. List what this project is built from, and keep photos of the parts. Only you can see your photos.</p></li>
        )}
        {items.map((item) => (
          <li key={item.id} className={expandedId === item.id ? 'is-open' : undefined}>
            <div className="stock__row">
              <span className="stock__mark">{item.designator}</span>
              <strong>{item.name_raw}</strong>
              <span>{item.value}</span>
              <span className="stock__count">{item.qty}</span>
              <button type="button" className="dialog__icon" title="Photos" aria-expanded={expandedId === item.id} aria-label={`Reference images for ${item.name_raw}`} onClick={() => toggleEnroll(item)}>
                <Icon name="camera" />
              </button>
              <button type="button" className="dialog__icon" title="Remove" aria-label={`Remove ${item.name_raw}`} onClick={() => removeItem(item)}>
                <Icon name="trash" />
              </button>
            </div>
            {expandedId === item.id && photos(item)}
          </li>
        ))}
      </ul>
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden-file-input" aria-label="Reference image file" tabIndex={-1} onChange={onEnrollFile} />
    </Dialog>
  );
}

export default InventoryModal;

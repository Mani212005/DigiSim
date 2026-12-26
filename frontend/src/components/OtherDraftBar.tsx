/**
 * @file OtherDraftBar.tsx
 * @description Tells that another tab changed the same circuit, and offers to compare the two.
 */

import React from 'react';
import type { OtherDraft } from '../hooks/useDrafts';

/** Shown until the user keeps only one of the two. */
export function OtherDraftBar({ parts, show, drop }: OtherDraft): React.ReactElement | null {
  if (parts === undefined) return null;
  return (
    <div className="conflict-bar" role="status">
      <p>
        <strong>This circuit was also changed in another tab.</strong> The other version has {parts}{' '}
        {parts === 1 ? 'part' : 'parts'}. Both are kept.
      </p>
      <div className="conflict-bar__actions">
        <button type="button" className="conflict-bar__primary" onClick={show}>
          Show the other version
        </button>
        <button type="button" onClick={drop}>
          Keep only this one
        </button>
      </div>
    </div>
  );
}

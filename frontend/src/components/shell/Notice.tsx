/**
 * @file Notice.tsx
 * @description Words over the canvas that come by themselves: something went wrong, or takes a moment.
 */

import React from 'react';
import { Icon } from '../../ui/Icon';
import './Notice.css';

interface NoticeProps {
  children: React.ReactNode;
  /** For a problem: it stays until the user has read it. Without it the notice is about work under way. */
  onDismiss?: () => void;
}

/** One notice, in the middle at the top of the canvas. */
export function Notice({ children, onDismiss }: NoticeProps): React.ReactElement {
  return (
    <div className={`notice${onDismiss ? ' notice--problem' : ''}`} role={onDismiss ? 'alert' : 'status'}>
      {!onDismiss && <span className="spinner" />}
      <p>{children}</p>
      {onDismiss && (
        <button type="button" aria-label="Dismiss" onClick={onDismiss}>
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}

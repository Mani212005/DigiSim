/**
 * @file ElementPath.tsx
 * @description Shown while an element is open: where the user is, and the way back.
 */

import React from 'react';

interface ElementPathProps {
  /** Names of the open elements, from the outermost. */
  path: string[];
  isReadOnly: boolean;
  /** Go to the main circuit (0) or to an outer element. */
  onLeaveTo: (depth: number) => void;
}

/**
 * Path of the open elements.
 * @param props - Names, and how to go back
 * @returns The bar, or null on the main circuit
 */
function ElementPath({ path, isReadOnly, onLeaveTo }: ElementPathProps): React.ReactElement | null {
  if (path.length === 0) return null;
  return (
    <nav className="element-path" aria-label="Open element">
      <button onClick={() => onLeaveTo(path.length - 1)}>Back</button>
      <ol>
        {['Main circuit', ...path].map((name, depth) => (
          <li key={depth}>
            {depth === path.length ? <strong aria-current="page">{name}</strong> : <button onClick={() => onLeaveTo(depth)}>{name}</button>}
          </li>
        ))}
      </ol>
      <span role="note">
        {isReadOnly ? 'Ready-made cell: you can look and try it, but not change it.' : 'What you change here changes every copy.'}
      </span>
    </nav>
  );
}

export default ElementPath;

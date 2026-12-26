/**
 * @file useExports.ts
 * @description Downloads the canvas in the formats that other programs read.
 */

import { useCallback, useMemo } from 'react';
import { downloadGerberFile } from '../logic/gerberExport';
import { exportNetlist } from '../logic/netlistIO';
import { downloadSpectreNetlist, downloadSpiceNetlist } from '../logic/simulation/netlistSpice';
import type { DigiEdge, DigiNode } from '../types';

/**
 * The four downloads.
 * @param nodes - Parts on the canvas
 * @param edges - Its wires
 * @param projectName - Name for the file, if a project is open
 * @returns One function per format
 */
export function useExports(nodes: DigiNode[], edges: DigiEdge[], projectName?: string) {
  const name = projectName?.replace(/[^\w\- ]+/g, '').trim();

  const json = useCallback((): void => {
    const title = name || 'digisim-circuit';
    const blob = new Blob([JSON.stringify(exportNetlist(nodes, edges, title), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${title}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [nodes, edges, name]);

  return useMemo(
    () => ({
      json,
      spice: () => downloadSpiceNetlist(nodes, edges, name || 'digisim_circuit'),
      spectre: () => downloadSpectreNetlist(nodes, edges, name || 'digisim_circuit'),
      gerber: () => downloadGerberFile(nodes, edges, name || 'digisim_top_copper'),
    }),
    [json, nodes, edges, name]
  );
}

/**
 * @file analogDefaults.ts
 * @description Single table of initial node data per analog node type, shared by palette placement and detection import.
 */

import type { NodeData } from '../types';

/** Initial data.param/percent/closed/device values per analog node type. */
export const ANALOG_DEFAULT_DATA: Record<string, Partial<NodeData>> = {
  vsource: { param: 5 },
  vdd: { param: 5 },
  clockSource: { param: 10 },
  resistor: { param: 220 },
  capacitor: { param: 10 },
  inductor: { param: 100 },
  potentiometer: { param: 10000, percent: 50 },
  analogSwitch: { closed: false },
  nmos: { techNode: '180nm', width: 1.2, length: 0.18, nf: 1, autoBulk: true },
  pmos: { techNode: '180nm', width: 2.4, length: 0.18, nf: 1, autoBulk: true },
  bjtNpn: { label: 'Q1', param: 100 },
  bjtPnp: { label: 'Q2', param: 80 },
  subckt: { cellName: 'INVERTER', params: { W_p: 2.4, W_n: 1.2, L: 0.18 } },
};

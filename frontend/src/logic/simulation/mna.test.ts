/**
 * @file mna.test.ts
 * @description Unit tests for the analog MNA DC solver — voltage divider vs
 * the analytic result, LED series current and brightness, switch open/closed,
 * LED-without-resistor overcurrent, potentiometer scaling, island routing
 * (mixed islands flag analog parts instead of solving them).
 */

import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { simulate } from './index';
import { solveAnalogIsland } from './mna';
import { PDKManager } from '../pdk/PDKManager';

/**
 * Build a test node.
 * @param id - Node id (also used as the label)
 * @param type - ReactFlow node type
 * @param data - Extra data fields (param, closed, …)
 * @returns Canvas node fixture
 */
const node = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, value: 0, ...data },
});

/**
 * Build a wire between two terminals.
 * @param source - Source node id
 * @param sourceTerminal - Source terminal name (e.g. 'pos')
 * @param target - Target node id
 * @param targetTerminal - Target terminal name (e.g. 'a')
 * @returns Edge fixture using the dual-handle id scheme
 */
const wire = (
  source: string,
  sourceTerminal: string,
  target: string,
  targetTerminal: string
): DigiEdge => ({
  id: `${source}:${sourceTerminal}-${target}:${targetTerminal}`,
  source,
  target,
  sourceHandle: `s:${sourceTerminal}`,
  targetHandle: `t:${targetTerminal}`,
});

describe('solveAnalogIsland', () => {
  test('voltage divider matches the analytic result', () => {
    const nodes = [
      node('V1', 'vsource', { param: 5 }),
      node('R1', 'resistor', { param: 1000 }),
      node('R2', 'resistor', { param: 1000 }),
      node('G1', 'ground'),
    ];
    const edges = [
      wire('V1', 'pos', 'R1', 'a'),
      wire('R1', 'b', 'R2', 'a'),
      wire('R2', 'b', 'V1', 'neg'),
      wire('G1', 'gnd', 'V1', 'neg'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    // Equal resistors split 5V in half: 2.5V and 2.5mA each.
    expect(out.get('R1')!.voltageDrop).toBeCloseTo(2.5, 3);
    expect(out.get('R2')!.voltageDrop).toBeCloseTo(2.5, 3);
    expect(out.get('R1')!.current).toBeCloseTo(0.0025, 5);
    expect(out.get('V1')!.current).toBeCloseTo(0.0025, 5);
  });

  test('unequal divider follows the ratio', () => {
    const nodes = [
      node('V1', 'vsource', { param: 9 }),
      node('R1', 'resistor', { param: 6000 }),
      node('R2', 'resistor', { param: 3000 }),
      node('G1', 'ground'),
    ];
    const edges = [
      wire('V1', 'pos', 'R1', 'a'),
      wire('R1', 'b', 'R2', 'a'),
      wire('R2', 'b', 'V1', 'neg'),
      wire('G1', 'gnd', 'V1', 'neg'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    expect(out.get('R1')!.voltageDrop).toBeCloseTo(6, 3);
    expect(out.get('R2')!.voltageDrop).toBeCloseTo(3, 3);
  });

  test('series LED conducts the expected current and lights up', () => {
    const nodes = [
      node('V1', 'vsource', { param: 5 }),
      node('R1', 'resistor', { param: 220 }),
      node('D1', 'led'),
      node('G1', 'ground'),
    ];
    const edges = [
      wire('V1', 'pos', 'R1', 'a'),
      wire('R1', 'b', 'D1', 'anode'),
      wire('D1', 'cathode', 'V1', 'neg'),
      wire('G1', 'gnd', 'V1', 'neg'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    // I = (5 − 1.9) / (220 + 8) ≈ 13.6 mA — bright, but not overdriven.
    expect(out.get('D1')!.current).toBeCloseTo(0.0136, 3);
    expect(out.get('D1')!.brightness).toBe(1);
    expect(out.get('D1')!.simWarning).toBeUndefined();
  });

  test('a big resistor dims the LED', () => {
    const nodes = [
      node('V1', 'vsource', { param: 5 }),
      node('R1', 'resistor', { param: 1000 }),
      node('D1', 'led'),
      node('G1', 'ground'),
    ];
    const edges = [
      wire('V1', 'pos', 'R1', 'a'),
      wire('R1', 'b', 'D1', 'anode'),
      wire('D1', 'cathode', 'V1', 'neg'),
      wire('G1', 'gnd', 'V1', 'neg'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    const brightness = out.get('D1')!.brightness!;
    expect(brightness).toBeGreaterThan(0.15);
    expect(brightness).toBeLessThan(0.5);
  });

  test('reverse-wired LED stays dark', () => {
    const nodes = [
      node('V1', 'vsource', { param: 5 }),
      node('R1', 'resistor', { param: 220 }),
      node('D1', 'led'),
      node('G1', 'ground'),
    ];
    const edges = [
      wire('V1', 'pos', 'R1', 'a'),
      wire('R1', 'b', 'D1', 'cathode'), // backwards
      wire('D1', 'anode', 'V1', 'neg'),
      wire('G1', 'gnd', 'V1', 'neg'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    expect(out.get('D1')!.current).toBeCloseTo(0, 5);
    expect(out.get('D1')!.brightness).toBe(0);
  });

  test('LED without a series resistor is flagged as overcurrent', () => {
    const nodes = [
      node('V1', 'vsource', { param: 5 }),
      node('D1', 'led'),
      node('G1', 'ground'),
    ];
    const edges = [
      wire('V1', 'pos', 'D1', 'anode'),
      wire('D1', 'cathode', 'V1', 'neg'),
      wire('G1', 'gnd', 'V1', 'neg'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    expect(out.get('D1')!.current).toBeGreaterThan(0.025);
    expect(out.get('D1')!.simWarning).toMatch(/overcurrent/i);
  });

  test('open switch blocks current; closed switch conducts', () => {
    const build = (closed: boolean): Map<string, { current: number }> => {
      const nodes = [
        node('V1', 'vsource', { param: 5 }),
        node('S1', 'analogSwitch', { closed }),
        node('R1', 'resistor', { param: 500 }),
        node('G1', 'ground'),
      ];
      const edges = [
        wire('V1', 'pos', 'S1', 'a'),
        wire('S1', 'b', 'R1', 'a'),
        wire('R1', 'b', 'V1', 'neg'),
        wire('G1', 'gnd', 'V1', 'neg'),
      ];
      return solveAnalogIsland(nodes, edges);
    };
    expect(build(false).get('R1')!.current).toBeCloseTo(0, 5);
    expect(build(true).get('R1')!.current).toBeCloseTo(0.01, 4);
  });

  test('potentiometer at 50% of 10k acts as 5k', () => {
    const nodes = [
      node('V1', 'vsource', { param: 10 }),
      node('P1', 'potentiometer', { param: 10000, percent: 50 }),
      node('G1', 'ground'),
    ];
    const edges = [
      wire('V1', 'pos', 'P1', 'a'),
      wire('P1', 'b', 'V1', 'neg'),
      wire('G1', 'gnd', 'V1', 'neg'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    expect(out.get('P1')!.current).toBeCloseTo(0.002, 5); // 10V / 5kΩ
  });

  test('island without a source solves to all zeros', () => {
    const nodes = [node('R1', 'resistor', { param: 100 }), node('G1', 'ground')];
    const edges = [wire('R1', 'b', 'G1', 'gnd')];
    const out = solveAnalogIsland(nodes, edges);
    expect(out.get('R1')!.current).toBe(0);
    expect(out.get('R1')!.voltageDrop).toBe(0);
  });
});

describe('honest answers', () => {
  const divider = (nodes: DigiNode[]): DigiEdge[] => [
    wire('V1', 'pos', nodes[1].id, 'a'),
    wire('R1', 'b', 'R2', 'a'),
    wire('R2', 'b', 'V1', 'neg'),
    wire('G1', 'gnd', 'V1', 'neg'),
  ];

  test('reports the voltage of every terminal', () => {
    const nodes = [node('V1', 'vsource', { param: 9 }), node('R1', 'resistor', { param: 6000 }), node('R2', 'resistor', { param: 3000 }), node('G1', 'ground')];
    const out = solveAnalogIsland(nodes, divider(nodes));
    expect(out.get('R1')!.voltages!.a).toBeCloseTo(9, 4);
    expect(out.get('R1')!.voltages!.b).toBeCloseTo(3, 4);
    expect(out.get('R2')!.voltages!.b).toBeCloseTo(0, 9);
  });

  test('stays accurate with 10 MΩ parts', () => {
    const nodes = [node('V1', 'vsource', { param: 5 }), node('R1', 'resistor', { param: 1e7 }), node('R2', 'resistor', { param: 1e7 }), node('G1', 'ground')];
    expect(solveAnalogIsland(nodes, divider(nodes)).get('R2')!.voltages!.a).toBeCloseTo(2.5, 3);
  });

  test('gives no voltage for a terminal behind an open switch', () => {
    const nodes = [node('V1', 'vsource', { param: 5 }), node('S1', 'analogSwitch', { closed: false }), node('R1', 'resistor', { param: 500 }), node('G1', 'ground')];
    const out = solveAnalogIsland(nodes, [wire('V1', 'pos', 'S1', 'a'), wire('S1', 'b', 'R1', 'a'), wire('G1', 'gnd', 'V1', 'neg')]);
    expect(out.get('S1')!.voltages!.a).toBeCloseTo(5, 4);
    expect(out.get('S1')!.voltages).not.toHaveProperty('b');
    expect(out.get('R1')!.voltages).toEqual({});
  });

  test('refuses a shorted supply and two supplies that disagree', () => {
    const short = solveAnalogIsland([node('V1', 'vsource', { param: 5 }), node('G1', 'ground')], [wire('V1', 'pos', 'G1', 'gnd'), wire('V1', 'neg', 'G1', 'gnd')]);
    expect(short.get('V1')!.unsolved).toMatch(/short/i);
    const clash = solveAnalogIsland(
      [node('V1', 'vsource', { param: 5 }), node('V2', 'vsource', { param: 9 }), node('G1', 'ground')],
      [wire('V1', 'pos', 'V2', 'pos'), wire('V1', 'neg', 'G1', 'gnd'), wire('V2', 'neg', 'G1', 'gnd')],
    );
    expect(clash.get('V1')!.unsolved).toMatch(/supplies/i);
  });

  test('an NMOS pulling a resistor down carries the same current as the resistor', () => {
    const nodes = [
      node('VDD', 'vsource', { param: 1.8 }), node('VG', 'vsource', { param: 0.9 }), node('RD', 'resistor', { param: 1000 }),
      node('M1', 'nmos', { techNode: '180nm', width: 1.2, length: 0.18, nf: 1, autoBulk: true }), node('G1', 'ground'),
    ];
    const edges = [
      wire('VDD', 'pos', 'RD', 'a'), wire('RD', 'b', 'M1', 'd'), wire('VG', 'pos', 'M1', 'g'),
      wire('M1', 's', 'G1', 'gnd'), wire('VDD', 'neg', 'G1', 'gnd'), wire('VG', 'neg', 'G1', 'gnd'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    const fet = out.get('M1')!;
    expect(fet.unsolved).toBeUndefined();
    expect(fet.region).toBe('Saturation');
    expect(fet.current).toBeGreaterThan(1e-5);
    expect(fet.current / out.get('RD')!.current).toBeCloseTo(1, 5);

    // Square law by hand: Id = ½·K'·(W/L)·(Vgs − Vth)²·(1 + λ·Vds).
    const card = PDKManager.getModelCard('180nm', 'nmos');
    const vds = fet.voltages!.d;
    const byHand = 0.5 * card.mu0 * 1e-4 * card.Cox * (1.2 / 0.18) * (0.9 - card.Vth0) ** 2 * (1 + card.lambda * vds);
    expect(fet.current / byHand).toBeCloseTo(1, 5);
  });

  test('refuses an island with a cell it cannot model', () => {
    const nodes = [node('V1', 'vsource', { param: 5 }), node('X1', 'subckt', { cellName: 'INVERTER' }), node('G1', 'ground')];
    const out = solveAnalogIsland(nodes, [wire('V1', 'pos', 'X1', 'vdd'), wire('X1', 'vss', 'G1', 'gnd'), wire('V1', 'neg', 'G1', 'gnd')]);
    expect(out.get('V1')!.unsolved).toMatch(/X1/);
  });

  test('simulate() shows the reason and no reading for a circuit it could not solve', () => {
    const nodes = [node('V1', 'vsource', { param: 5, current: 0.2 }), node('G1', 'ground')];
    const [source] = simulate(nodes, [wire('V1', 'pos', 'G1', 'gnd'), wire('V1', 'neg', 'G1', 'gnd')]);
    expect(source.data.current).toBeUndefined();
    expect(source.data.simWarning).toMatch(/not simulated/i);
  });

  test('a circuit with a capacitor is marked as not simulated, part by part', () => {
    const nodes = [node('V1', 'vsource', { param: 5 }), node('R1', 'resistor', { param: 100 }), node('C1', 'capacitor', { param: 10 })];
    const result = simulate(nodes, [wire('V1', 'pos', 'R1', 'a'), wire('R1', 'b', 'C1', 'a'), wire('C1', 'b', 'V1', 'neg')]);
    for (const { data } of result) {
      expect(data).toMatchObject({ notSimulated: true, simWarning: expect.stringMatching(/capacitor/) });
      expect(data.current).toBeUndefined();
    }
  });

  test('an output on a transistor that is switched off floats instead of reading 0', () => {
    const nodes = [node('I', 'input', { value: 0 }), node('M1', 'nmos'), node('G1', 'ground'), node('Y', 'output')];
    const edges: DigiEdge[] = [
      { id: 'e1', source: 'I', target: 'M1', targetHandle: 't:g' }, wire('M1', 's', 'G1', 'gnd'),
      { id: 'e2', source: 'M1', sourceHandle: 's:d', target: 'Y' },
    ];
    expect(simulate(nodes, edges).find(({ id }) => id === 'Y')!.data.value).toBe('Z');
  });
});

describe('board pin stubs (S3)', () => {
  /** Minimal dev board: 3V3 rail, one GPIO, one GND pin. */
  const board = (pinConfig: NodeData['pinConfig'], logicVoltage?: number): DigiNode =>
    node('U1', 'hardware', {
      pins: [
        { name: '3V3', role: 'power', side: 'left' },
        { name: 'GPIO4', role: 'digital', side: 'right' },
        { name: 'GND', role: 'ground', side: 'left' },
      ],
      pinConfig,
      logicVoltage,
    });

  /** GPIO4 → 220Ω → LED → GND loop around the board. */
  const ledLoop = (): DigiEdge[] => [
    wire('U1', 'GPIO4', 'R1', 'a'),
    wire('R1', 'b', 'D1', 'anode'),
    wire('D1', 'cathode', 'U1', 'GND'),
  ];

  test('GPIO driven HIGH lights an LED through a resistor', () => {
    const nodes = [
      board({ GPIO4: { mode: 'high' } }),
      node('R1', 'resistor', { param: 220 }),
      node('D1', 'led'),
    ];
    const out = solveAnalogIsland(nodes, ledLoop());
    // I = (3.3 − 1.9) / (40 + 220 + 8) ≈ 5.2 mA.
    expect(out.get('D1')!.current).toBeCloseTo(0.0052, 3);
    expect(out.get('D1')!.brightness!).toBeGreaterThan(0.3);
    expect(out.get('U1')!.current).toBeCloseTo(0.0052, 3);
  });

  test('5V logic level raises the current', () => {
    const nodes = [
      board({ GPIO4: { mode: 'high' } }, 5),
      node('R1', 'resistor', { param: 220 }),
      node('D1', 'led'),
    ];
    const out = solveAnalogIsland(nodes, ledLoop());
    // I = (5 − 1.9) / 268 ≈ 11.6 mA.
    expect(out.get('D1')!.current).toBeCloseTo(0.0116, 3);
  });

  test('GPIO LOW and Hi-Z keep the LED dark', () => {
    for (const pinConfig of [{ GPIO4: { mode: 'low' as const } }, undefined]) {
      const nodes = [
        board(pinConfig),
        node('R1', 'resistor', { param: 220 }),
        node('D1', 'led'),
      ];
      const out = solveAnalogIsland(nodes, ledLoop());
      expect(out.get('D1')!.current).toBeCloseTo(0, 4);
    }
  });

  test('power rail pin drives like a supply', () => {
    const nodes = [
      board(undefined),
      node('R1', 'resistor', { param: 330 }),
    ];
    const edges = [
      wire('U1', '3V3', 'R1', 'a'),
      wire('R1', 'b', 'U1', 'GND'),
    ];
    const out = solveAnalogIsland(nodes, edges);
    expect(out.get('R1')!.current).toBeCloseTo(3.3 / 331, 4);
  });

  test('blink pin follows the sim clock', () => {
    const nodes = [
      board({ GPIO4: { mode: 'blink', hz: 1 } }),
      node('R1', 'resistor', { param: 220 }),
      node('D1', 'led'),
    ];
    // 1 Hz: ON during [0, 0.5)s, OFF during [0.5, 1)s.
    const lit = solveAnalogIsland(nodes, ledLoop(), 0.1);
    const dark = solveAnalogIsland(nodes, ledLoop(), 0.6);
    expect(lit.get('D1')!.current).toBeGreaterThan(0.004);
    expect(dark.get('D1')!.current).toBeCloseTo(0, 4);
  });

  test('PWM duty scales LED brightness by time-averaging', () => {
    const run = (duty: number): number => {
      const nodes = [
        board({ GPIO4: { mode: 'pwm', duty } }),
        node('R1', 'resistor', { param: 220 }),
        node('D1', 'led'),
      ];
      return solveAnalogIsland(nodes, ledLoop()).get('D1')!.brightness!;
    };
    const full = run(100);
    expect(run(50)).toBeCloseTo(full / 2, 3);
    expect(run(25)).toBeCloseTo(full / 4, 3);
  });
});

describe('simulate() island routing', () => {
  test('clears stale readings from a board after all analog parts are removed', () => {
    const board = node('U1', 'hardware', { current: 0.01, voltageDrop: 3.3, simWarning: 'stale' });

    const [result] = simulate([board], []);

    expect(result.data.current).toBeUndefined();
    expect(result.data.voltageDrop).toBeUndefined();
    expect(result.data.simWarning).toBeUndefined();
  });

  test('analog island is solved while a digital island keeps gate semantics', () => {
    const nodes = [
      // Digital island: input(1) → NOT → output.
      node('I1', 'input', { value: 1 }),
      node('N1', 'notGate'),
      node('O1', 'output'),
      // Analog island: source + resistor loop.
      node('V1', 'vsource', { param: 5 }),
      node('R1', 'resistor', { param: 1000 }),
      node('G1', 'ground'),
    ];
    const edges: DigiEdge[] = [
      { id: 'e1', source: 'I1', target: 'N1' },
      { id: 'e2', source: 'N1', target: 'O1' },
      wire('V1', 'pos', 'R1', 'a'),
      wire('R1', 'b', 'V1', 'neg'),
      wire('G1', 'gnd', 'V1', 'neg'),
    ];
    const result = simulate(nodes, edges);
    const byId = new Map(result.map((n) => [n.id, n]));
    expect(byId.get('O1')!.data.value).toBe(0); // NOT(1)
    expect(byId.get('R1')!.data.current).toBeCloseTo(0.005, 4); // 5V / 1kΩ
  });

  test('mixing gates with analog parts flags the analog nodes instead of solving', () => {
    const nodes = [
      node('I1', 'input', { value: 1 }),
      node('R1', 'resistor', { param: 100 }),
    ];
    const edges: DigiEdge[] = [{ id: 'e1', source: 'I1', target: 'R1' }];
    const result = simulate(nodes, edges);
    const resistor = result.find((n) => n.id === 'R1')!;
    expect(resistor.data.simWarning).toMatch(/S3/);
    expect(resistor.data.current).toBeUndefined();
  });
});

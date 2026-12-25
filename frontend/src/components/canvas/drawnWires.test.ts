/**
 * @file drawnWires.test.ts
 * @description Which wires light up, and which show that current flows, and in which direction.
 */

import { drawnWires } from './drawnWires';
import type { DigiEdge, DigiNode, NodeData } from '../../types';

const part = (id: string, type: string, data: Partial<NodeData>): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, value: 0, ...data },
});
const wire: DigiEdge = { id: 'w', source: 'a', target: 'b' };
const draw = (source: DigiNode, target: DigiNode): DigiEdge => drawnWires([source, target], [wire])[0];

test('a wire that carries a 1 lights up and shows the flow', () => {
  const drawn = draw(part('a', 'input', { value: 1 }), part('b', 'output', { value: 1 }));
  expect(drawn.className).toContain('edge-on');
  expect(drawn.data).toMatchObject({ backwards: false });
});

test('a wire that carries a 0 stays still', () => {
  const drawn = draw(part('a', 'input', {}), part('b', 'output', {}));
  expect(drawn.className).toContain('edge-off');
  expect(drawn.data).toBeUndefined();
});

test('more current moves faster, and the other way when it is negative', () => {
  const led = part('b', 'led', {});
  const small = draw(part('a', 'resistor', { current: 0.0005 }), led);
  const large = draw(part('a', 'resistor', { current: -0.05 }), led);
  expect(large.data.seconds).toBeLessThan(small.data.seconds);
  expect(large.data.backwards).toBe(true);
});

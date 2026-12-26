/**
 * @file namePlaces.test.ts
 * @description A name moves out of the way of a wire, and stays at its usual place otherwise.
 */

import type { DigiNode } from '../../types';
import { namePlaces } from './namePlaces';

const part = (type: string, label: string, x = 100, id = label): DigiNode => ({ id, type, position: { x, y: 100 }, width: 48, height: 38, data: { label, value: 0 } });
const upright = (x: number): { left: number; right: number; top: number; bottom: number } => ({ left: x, right: x, top: 0, bottom: 120 });

test('a name without a wire near it stays', () => {
  expect(namePlaces([part('vsource', 'Voltage Source')], [upright(20)]).size).toBe(0);
});

test('a long name reaches away from a wire that goes up beside the part', () => {
  const source = part('vsource', 'Voltage Source');
  expect(namePlaces([source], [upright(84)]).get(source.id)).toBe('start');
  expect(namePlaces([source], [upright(164)]).get(source.id)).toBe('end');
  expect(namePlaces([source], [upright(84), upright(164)]).get(source.id)).toBe('below');
});

test('the name of a transistor goes to its other side', () => {
  const fet = part('nmos', 'M1');
  expect(namePlaces([fet], [upright(170)]).get('M1')).toBe('left');
});

test('it does not move onto another part, and stays when nowhere is free', () => {
  const fet = part('nmos', 'M1');
  expect(namePlaces([fet, part('nmos', 'M2', 50)], [upright(170)]).get('M1')).toBeUndefined();
});

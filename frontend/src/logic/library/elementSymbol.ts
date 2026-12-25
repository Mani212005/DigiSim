/**
 * @file elementSymbol.ts
 * @description Size of an element's symbol and where its pins sit on it. The canvas, the preview
 * and the placing of a new element share it.
 */

import type { CustomComponentDefinition, ElementPin, ElementShape } from '../../types';

/** Distance between two pins on one side. */
const PIN_GAP = 28;
/** Smallest width and height. */
const SMALLEST = 72;
const LETTER = 8;

/** What a symbol shows. */
export type DrawnElement = Pick<CustomComponentDefinition, 'name' | 'pins' | 'symbolShape'>;


const onSide = (pins: ElementPin[], ...sides: ElementPin['side'][]): ElementPin[] => pins.filter(({ side }) => sides.includes(side));
const widest = (pins: ElementPin[]): number => Math.max(0, ...pins.map(({ label }) => label.length)) * LETTER;

/**
 * Size of an element's symbol, with room for its name between the pin names.
 * @param element - Name and pins
 * @returns Width and height on the canvas
 */
export function elementSize({ name, pins, symbolShape }: DrawnElement): { width: number; height: number } {
  const count = (side: ElementPin['side']): number => onSide(pins, side).length;
  const text = name.length * LETTER + widest(onSide(pins, 'LEFT')) + widest(onSide(pins, 'RIGHT')) + 32;
  const pinned = (Math.max(count('TOP'), count('BOTTOM')) + 1) * PIN_GAP * 1.5;
  return {
    // A triangle leaves less room for the name, and a line runs from its tip to the pin.
    width: Math.round(Math.max(SMALLEST, text * (symbolShape === 'TRIANGLE' ? 1.4 : 1), pinned)),
    height: Math.max(SMALLEST, (Math.max(count('LEFT'), count('RIGHT')) + 1) * PIN_GAP),
  };
}

/**
 * The lines of an element's symbol: its outline, and for a triangle a line to each pin beside it.
 * @param element - Name, pins and shape
 * @returns SVG path data
 */
export function elementOutline(element: DrawnElement): string {
  const { width, height } = elementSize(element);
  const shape: ElementShape = element.symbolShape ?? 'RECTANGLE';
  if (shape === 'RECTANGLE') return `M0 0H${width}V${height}H0Z`;
  // The notch of a chip.
  if (shape === 'DIP_CHIP') return `M0 0H${width / 2 - 8}a8 8 0 0 0 16 0H${width}V${height}H0Z`;
  const tip = width - Math.max(12, widest(onSide(element.pins, 'RIGHT')) + 8);
  const leads = element.pins.map((pin) => {
    const { x, y } = pinPosition(element, pin);
    if (pin.side === 'RIGHT') return `M${tip * (1 - Math.abs((2 * y) / height - 1))} ${y}H${x}`;
    if (pin.side === 'LEFT') return '';
    const depth = Math.min(1, x / tip) * (height / 2);
    return `M${x} ${y}V${pin.side === 'TOP' ? depth : height - depth}`;
  });
  return `M0 0L${tip} ${height / 2}L0 ${height}Z${leads.join('')}`;
}

/**
 * Place a pin along its side.
 * @param element - Name and pins
 * @param pin - One of the pins
 * @returns Distance from the top left corner
 */
export function pinPosition(element: DrawnElement, pin: ElementPin): { x: number; y: number } {
  const { width, height } = elementSize(element);
  const beside = onSide(element.pins, pin.side);
  const part = (beside.indexOf(pin) + 1) / (beside.length + 1);
  if (pin.side === 'LEFT' || pin.side === 'RIGHT') return { x: pin.side === 'LEFT' ? 0 : width, y: height * part };
  return { x: width * part, y: pin.side === 'TOP' ? 0 : height };
}

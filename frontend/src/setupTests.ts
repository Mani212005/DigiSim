/**
 * @file setupTests.ts
 * @description Jest setup: jest-dom matchers, plus browser features the app needs that JSDOM
 * doesn't provide.
 */

// jest-dom adds custom jest matchers for asserting on DOM nodes.
import '@testing-library/jest-dom';
import { webcrypto } from 'crypto';
import { TextEncoder } from 'util';

// ReactFlow uses ResizeObserver which jsdom doesn't implement.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

global.ResizeObserver = ResizeObserverStub;

Object.defineProperty(global, 'crypto', { value: webcrypto });
Object.defineProperty(global, 'TextEncoder', { value: TextEncoder });

/** ReactFlow reads the zoom from this when it measures connection points. jsdom does not have it. */
window.DOMMatrixReadOnly ??= class {
  m22 = 1;
} as unknown as typeof DOMMatrixReadOnly;

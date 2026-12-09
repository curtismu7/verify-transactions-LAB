import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Once a test dismisses the Real-or-mock modal its seen flag lives in sessionStorage: clear it so the next test starts with the modal open.
afterEach(() => { cleanup(); try { sessionStorage.clear(); } catch { /* no storage */ } });

class RO { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ??= RO;
globalThis.DOMMatrixReadOnly ??= class { constructor() { this.m22 = 1; } };
// React Flow measures nodes; jsdom otherwise reports zero-sized boxes and renders no node details.
Object.defineProperties(HTMLElement.prototype, {
  offsetWidth: { configurable: true, get() { return 200; } },
  offsetHeight: { configurable: true, get() { return 80; } },
});
if (!globalThis.IntersectionObserver) globalThis.IntersectionObserver = RO;
// jsdom does not implement scrolling into view; shared evidence tests spy on this browser method.
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function scrollIntoView() {};
if (typeof window !== 'undefined') window.scrollTo = () => {};
if (typeof Element !== 'undefined' && !Element.prototype.scrollTo) Element.prototype.scrollTo = function scrollTo() {};
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
}

// jsdom lacks a localStorage backing store here; the floating-dialog tests need one.
if (typeof globalThis.localStorage === 'undefined' || !globalThis.localStorage.clear) {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear(), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
}

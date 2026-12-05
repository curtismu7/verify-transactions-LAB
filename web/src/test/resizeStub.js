// Minimal ResizeObserver stub for React Flow and the vendored dialogs under jsdom.
export class ResizeObserver {
  constructor(cb) { this.cb = cb; }
  observe() {}
  unobserve() {}
  disconnect() {}
}

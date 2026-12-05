// Workspace scoping (rule 13): every store is keyed by the X-Workspace id, default "default".
// One visitor's Reset never touches another's data. Pure factory, no I/O.
export const DEFAULT_WORKSPACE = 'default';

export function workspaceFrom(req) {
  const raw = String(req.get('x-workspace') || '').trim();
  if (!raw) return DEFAULT_WORKSPACE;
  // Ids are inert and bounded; hostile input just gets a harmless bucket.
  const clean = raw.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
  return clean || DEFAULT_WORKSPACE;
}

export function createStore() {
  return new Map();
}

export function storeFor(stores, workspace) {
  if (!stores.has(workspace)) stores.set(workspace, new Map());
  return stores.get(workspace);
}

export function resetStore(stores, workspace) {
  stores.delete(workspace);
}

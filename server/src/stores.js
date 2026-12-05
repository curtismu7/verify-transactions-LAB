// Per-workspace stores (rule 13). The lab keeps its state in memory, scoped by X-Workspace.
import { createStore } from './workspaces.js';

export function createStores() {
  return {
    workspaces: createStore(), // workspace -> Map of store name -> state
  };
}

export function workspaceState(stores, workspace) {
  if (!stores.workspaces.has(workspace)) stores.workspaces.set(workspace, new Map());
  const ws = stores.workspaces.get(workspace);
  return {
    get(name, factory) {
      if (!ws.has(name)) ws.set(name, factory());
      return ws.get(name);
    },
    has(name) { return ws.has(name); },
    set(name, value) { ws.set(name, value); },
    reset() { ws.clear(); },
  };
}

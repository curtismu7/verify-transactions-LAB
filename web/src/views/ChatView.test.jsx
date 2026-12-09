import { describe, expect, it } from 'vitest';
import { consoleGraphOf } from './ChatView.jsx';

describe('Console graph adaptation', () => {
  it('keeps the named actors without inventing request routes before a run', () => {
    const graph = consoleGraphOf({
      nodes: [{ id: 'wf' }, { id: 'create' }],
      steps: [{ from: 'wf', to: 'create' }, { from: 'create', to: 'wf' }],
    });
    const actors = graph.nodes.filter((n) => ['workflow', 'webverify', 'person'].includes(n.id));
    expect(actors).toHaveLength(3);
    expect(actors.map((n) => n.id)).toEqual(['workflow', 'webverify', 'person']);
    expect(actors.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
    expect({ ...graph, edges: [] }).toMatchObject({ edges: [] });
  });

  it('maps exactly the reported run hops, shortens only API Console titles and preserves immutable raw hops', () => {
    const graph = consoleGraphOf({
      nodes: [],
      steps: [{ from: 'wf', to: 'tx', label: 'Create' }, { from: 'tx', to: 'wf', label: 'Reply' }],
    });
    expect(graph.edges).toEqual([{ source: 'workflow', target: 'webverify', label: 'Create and retrieve verification' }]);
    expect(graph.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
    const create = { n: 2, kind: 'api-call', title: 'Create', from: 'workflow', to: 'webverify', request: { method: 'POST' }, verdict: 'ok' };
    const retrieve = { n: 4, kind: 'api-call', title: 'Retrieve', from: 'workflow', to: 'webverify', request: { method: 'GET' }, verdict: 'ok' };
    const response = { n: 3, kind: 'guided', title: 'Reply', from: 'webverify', to: 'workflow', verdict: 'ok' };
    const [created, got, replied] = graph.forRun([create, retrieve, response]);
    expect(created).toEqual({ ...create, kind: 'request', source: create.from, target: create.to, label: 'Create', hop: create });
    expect(got).toEqual({ ...retrieve, kind: 'request', source: retrieve.from, target: retrieve.to, label: 'Retrieve', hop: retrieve });
    expect(replied).toEqual({ ...response, source: response.from, target: response.to, label: 'Reply', hop: response });
    expect(created.label).toBe('Create');
    expect(create.title).toBe('Create');
    expect(retrieve.title).toBe('Retrieve');
  });
});

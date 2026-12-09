import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RunIt from './RunIt.jsx';
import { api } from '../api.js';

vi.mock('../api.js', () => ({ api: { scenarios: vi.fn(), listRuns: vi.fn(), webverifyList: vi.fn(), runRecord: vi.fn() }, ApiError: class extends Error {} }));
vi.mock('../run-observability/RunObservability.jsx', () => ({ default: ({ record }) => <div>Observed {record.runId}</div> }));

afterEach(() => { vi.clearAllMocks(); });

describe('Run it Reset generation', () => {
  it('does not restore a record whose response was already pending at Reset', async () => {
    let finishStale;
    let finishFresh;
    api.scenarios.mockResolvedValue({ scenarios: [], policies: [] });
    api.listRuns.mockResolvedValue({ runs: [] });
    api.webverifyList.mockResolvedValue({ transactions: [] });
    api.runRecord.mockResolvedValueOnce(null).mockReturnValueOnce(new Promise((resolve) => { finishStale = resolve; }))
      .mockResolvedValueOnce(null).mockReturnValueOnce(new Promise((resolve) => { finishFresh = resolve; }));
    render(<RunIt mode="mock" vertical="airlines" />);
    await waitFor(() => expect(api.runRecord).toHaveBeenCalledTimes(2));
    fireEvent(window, new CustomEvent('vtl:reset', { detail: { resetComplete: false, epoch: 1 } }));
    fireEvent(window, new CustomEvent('vtl:reset', { detail: { resetComplete: true, epoch: 1 } }));
    await waitFor(() => expect(api.runRecord).toHaveBeenCalledTimes(4));
    finishFresh({ runId: 'post-reset-record' });
    expect(await screen.findByText('Observed post-reset-record')).toBeTruthy();
    finishStale({ runId: 'pre-reset-record' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText('Observed post-reset-record')).toBeTruthy();
    expect(screen.queryByText('Observed pre-reset-record')).toBeNull();
  });
});

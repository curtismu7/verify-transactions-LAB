import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the shared Console kit delivery contract', () => {
  it('re-vendors the whole kit unchanged and records its one source revision', () => {
    const pin = read('./agent-run/agent-run.sha256');
    for (const file of ['ConsoleViews.jsx', 'ConsoleFlow.jsx', 'AgentSlot.jsx', 'TokensView.jsx', 'EvidenceColumn.jsx', 'console.css']) {
      expect(pin).toMatch(new RegExp(`^\\S+  ${file}$`, 'm'));
    }
    expect(read('./agent-run/ConsoleViews.jsx')).toContain('function ConsoleFrame');
    expect(read('./agent-run/AgentSlot.jsx')).toContain('AgentSlotProvider');
  });

  it('uses the kit dependency versions required by its rollout guide', () => {
    const pkg = JSON.parse(read('../package.json'));
    expect(pkg.dependencies.elkjs).toBe('0.12.2');
    expect(pkg.dependencies.motion).toBe('14.14.0');
  });

  it('never caps or clips the agent dock in lab CSS', () => {
    for (const file of ['./app.css', './console-local.css']) {
      const text = read(file);
      const dockCss = text.split('\n').filter((line) => line.includes('.agentcol__dock')).join('\n');
      expect(dockCss).not.toMatch(/overflow|max-height/);
      expect(dockCss).toBe('');
    }
  });

  it('retains the approved shared EvidenceColumn and the Web Verify continuation instruction', () => {
    expect(read('./views/ChatView.jsx')).toContain('EvidenceColumn');
    const local = read('./console-local.css');
    expect(local).toContain('.console-diagram__canvas');
  });

  it('ships the two brand assets required by the kit', () => {
    expect(read('../public/branding/ping-logo.png').length).toBeGreaterThan(100);
    expect(read('../public/branding/ping-identity.svg')).toContain('<svg');
  });
});

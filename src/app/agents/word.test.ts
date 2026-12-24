/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { AgentId } from '../../client/agents';
import type { Kept } from '../../services/agents';
import { agentWord } from './word';

const agent = (fields: Partial<Kept>): Kept => ({
  id: AgentId.make('agent'),
  name: 'Builder',
  status: 'idle',
  bound: true,
  ...fields,
});

describe('the word an agent shows', () => {
  it.each([
    ['working', 'working'],
    ['idle', 'idle'],
    ['blocked', 'blocked'],
    ['error', 'failed'],
    ['offline', 'unknown'],
    ['sleeping', 'unknown'],
    ['', 'unknown'],
  ] as const)('reads status %j as %s when no liveness is sent', (status, word) => {
    expect(agentWord(agent({ status }))).toBe(word);
  });

  it.each([
    ['online', 'working'],
    ['unstable', 'offline'],
    ['offline', 'offline'],
    ['', 'unknown'],
    ['asleep', 'unknown'],
  ] as const)('puts machine liveness %j before a working status', (availability, word) => {
    expect(agentWord(agent({ status: 'working', availability }))).toBe(word);
  });

  it('shows an agent with no machine as offline', () => {
    expect(agentWord(agent({ bound: false }))).toBe('offline');
  });

  it("shows a guest's reduced entry as unknown", () => {
    expect(agentWord(agent({ status: '', bound: false }))).toBe('unknown');
  });
});

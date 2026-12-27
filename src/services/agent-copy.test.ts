/** @module-tag unit */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { Agent } from '../client/agents';
import { tolerantArray } from '../client/tolerant';
import { toCopy } from './agents';

const wire = {
  id: 'one',
  name: 'Builder',
  status: 'idle',
  runtime_bound: true,
  description: 'Writes the code',
  avatar_url: 'https://cdn.test/private.png?sig=1',
  created_at: '2026-12-03T10:00:00Z',
  model: 'opus',
  thinking_level: 'high',
  permission_mode: 'public_to',
  invocation_targets: [
    { target_type: 'member', target_id: 'member-secret-1' },
    { target_type: 'member', target_id: 'member-secret-2' },
    { target_type: 'team', target_id: 'team-secret' },
  ],
  skills: [
    { id: 'review-id', name: 'Review', description: 'how to review', enabled: true },
    { id: 'retired-id', name: 'Retired', enabled: false },
    { id: 'deploy-id', name: 'Deploy', restricted: true },
  ],
  instructions: 'Work carefully.',
};

/** An agent as the phone keeps it from an entry the server sent. */
const kept = (entry: Record<string, unknown>) => {
  const { agents } = toCopy(Schema.decodeUnknownSync(tolerantArray(Agent))([entry]), 0);
  expect(agents).toHaveLength(1);
  return agents[0];
};

describe('the copy of an agent', () => {
  it('holds what its detail shows and nothing else of the entry', () => {
    expect(kept(wire)).toEqual({
      id: 'one',
      name: 'Builder',
      status: 'idle',
      bound: true,
      description: 'Writes the code',
      created: '2026-12-03T10:00:00Z',
      model: 'opus',
      thinking: 'high',
      access: { mode: 'public_to', targets: ['member', 'team'] },
      skills: [
        { id: 'review-id', name: 'Review', enabled: true, restricted: false },
        { id: 'retired-id', name: 'Retired', enabled: false, restricted: false },
        { id: 'deploy-id', name: 'Deploy', enabled: true, restricted: true },
      ],
      instructions: 'Work carefully.',
    });
  });

  it('holds an avatar that is a character', () => {
    expect(kept({ ...wire, avatar_url: 'emoji:🦊' })).toMatchObject({ emoji: '🦊' });
  });

  it('keeps nothing but the avatar of a guest’s reduced entry', () => {
    const guest = {
      id: 'one',
      name: 'Builder',
      status: '',
      runtime_bound: false,
      description: '',
      avatar_url: 'emoji:🦊',
      created_at: '',
      model: '',
      thinking_level: '',
      permission_mode: '',
      invocation_targets: [],
      skills: [],
      instructions: '',
    };
    expect(kept(guest)).toEqual({
      id: 'one',
      name: 'Builder',
      status: '',
      bound: false,
      emoji: '🦊',
    });
  });

  it('tells a value given as empty from one not given', () => {
    const { model: _, ...without } = wire;
    expect(kept({ ...wire, model: '' })).toHaveProperty('model', '');
    expect(kept(without)).not.toHaveProperty('model');
  });

  it.each([
    ['description', 'description'],
    ['avatar_url', 'emoji'],
    ['created_at', 'created'],
    ['model', 'model'],
    ['thinking_level', 'thinking'],
    ['permission_mode', 'access'],
    ['skills', 'skills'],
    ['instructions', 'instructions'],
  ])('reads %s of another form as not given, and keeps the agent', (field, detail) => {
    expect(kept({ ...wire, [field]: 7 })).not.toHaveProperty(detail);
  });

  it.each([
    ['are missing', undefined],
    ['hold one that cannot be read', [{ target_type: 'workspace' }, { target_type: 7 }]],
  ])('holds no targets when they %s, so access is unknown', (_, invocation_targets) => {
    expect(kept({ ...wire, invocation_targets })).toMatchObject({
      access: { mode: 'public_to' },
    });
    expect(kept({ ...wire, invocation_targets })?.access).not.toHaveProperty('targets');
  });

  it('skips a skill that cannot be read and keeps the others', () => {
    expect(kept({ ...wire, skills: [{ name: 7 }, { name: 'Deploy' }] })).toMatchObject({
      skills: [{ name: 'Deploy', enabled: true, restricted: false }],
    });
  });
});

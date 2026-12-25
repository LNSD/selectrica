/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { AgentId } from '../../client/agents';
import type { Kept } from '../../services/agents';
import { accessWords, factsOf, setupOf, startOf } from './details';

const agent = (fields: Partial<Kept>): Kept => ({
  id: AgentId.make('agent'),
  name: 'Builder',
  status: 'idle',
  bound: true,
  ...fields,
});

describe('who may use an agent', () => {
  it.each([
    ['private', [], 'Only its owner'],
    ['private', ['workspace'], 'Only its owner'],
    ['public_to', [], 'Only its owner'],
    ['public_to', ['workspace'], 'Everyone in the workspace'],
    ['public_to', ['member', 'workspace'], 'Everyone in the workspace'],
    ['public_to', ['member'], 'Some members'],
    ['public_to', ['team'], 'Some teams'],
    ['public_to', ['team', 'member'], 'Some members and teams'],
    ['public_to', ['member', 'robot'], 'Unknown'],
    ['open_house', ['member'], 'Unknown'],
    ['public_to', undefined, 'Unknown'],
    ['private', undefined, 'Unknown'],
  ] as const)('with mode %s and targets %j reads %s', (mode, targets, words) => {
    expect(accessWords({ mode, ...(targets === undefined ? {} : { targets }) })).toBe(words);
  });
});

describe('what an agent is set up with', () => {
  it.each([
    ['both given', { model: 'opus', thinking: 'high' }, { model: 'opus', effort: 'High' }],
    ['neither given', {}, {}],
    ['both empty', { model: '', thinking: ' ' }, {}],
    ['an empty effort', { model: 'opus', thinking: '' }, { model: 'opus' }],
    ['an empty model', { model: ' ', thinking: 'low' }, { effort: 'Low' }],
  ])('with %s', (_, fields, setup) => {
    expect(setupOf(agent(fields))).toEqual(setup);
  });
});

describe('the facts of an agent', () => {
  it('leave out what the server did not give', () => {
    expect(factsOf(agent({}), undefined, undefined, false)).toEqual([]);
  });

  it('leave out a creation time that cannot be read', () => {
    expect(factsOf(agent({ created: 'soon' }), undefined, undefined, false)).toEqual([]);
  });
});

describe('the start of a text', () => {
  it.each([
    ['one short line', 'Be kind.', undefined],
    ['three short lines', 'a\nb\nc', undefined],
    ['four short lines', 'a\nb\nc\nd', 3],
    ['one long line', 'x'.repeat(121), 3],
  ])('of %s shows %s', (_, text, lines) => {
    expect(startOf(text)?.lines).toBe(lines);
  });
});

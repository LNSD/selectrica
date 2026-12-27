/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { AgentId } from '../../client/agents';
import { type Kept, LeftOut } from '../../services/agents';
import { accessWords, factsOf, setupOf } from './details';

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
    expect(factsOf(agent({}), undefined, undefined)).toEqual([]);
  });

  it('say that there are no skills and no instructions, and never when the phone left them out', () => {
    expect(factsOf(agent({ skills: [], instructions: ' ' }), undefined, undefined)).toEqual([
      { label: 'Skills', value: 'None' },
      { label: 'Instructions', value: 'None' },
    ]);
    expect(factsOf(agent({ instructions: LeftOut.make({}) }), undefined, undefined)).toEqual([]);
  });
});

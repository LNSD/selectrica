/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { decideFrame, type FrameDecision } from './live-frame';

describe('decideFrame', () => {
  const unknownFrame = { type: 'later:release', payload: { id: '1' } };
  const undecodable = { type: 7, error: { text: 'invalid token' }, payload: { id: '1' } };
  const coded = { type: 'error', error: 'account deleted', code: 'account_deleted' };

  const cases: ReadonlyArray<[string, string, FrameDecision]> = [
    ['accepts the connection on auth_ack', '{"type":"auth_ack"}', { _tag: 'Accepted' }],
    ['answers the ping on pong', '{"type":"pong"}', { _tag: 'Pong' }],
    [
      'reads a pong that carries an error as a pong',
      '{"type":"pong","error":"invalid token"}',
      { _tag: 'Pong' },
    ],
    [
      'keeps the sentence of an error frame with no type',
      '{"error":"invalid token"}',
      { _tag: 'Error', frame: { error: 'invalid token' } },
    ],
    [
      'keeps the code of an error frame that has one',
      JSON.stringify(coded),
      { _tag: 'Error', frame: coded },
    ],
    [
      'forwards a frame of an unknown type whole',
      JSON.stringify(unknownFrame),
      { _tag: 'Forward', value: unknownFrame },
    ],
    [
      'forwards a frame that does not decode as it came',
      JSON.stringify(undecodable),
      { _tag: 'Forward', value: undecodable },
    ],
    [
      'forwards an event, which has neither an error nor a code',
      '{"type":"issue:updated","payload":{"id":"1"}}',
      { _tag: 'Forward', value: { type: 'issue:updated', payload: { id: '1' } } },
    ],
    [
      'forwards a refused subscription, whose error is inside its payload',
      '{"type":"subscribe_error","payload":{"error":"forbidden"}}',
      { _tag: 'Forward', value: { type: 'subscribe_error', payload: { error: 'forbidden' } } },
    ],
    // The servers at both bounds leave an unused field out and never send null.
    [
      'forwards a frame whose code is null as it came',
      '{"error":"invalid token","code":null}',
      { _tag: 'Forward', value: { error: 'invalid token', code: null } },
    ],
    ['forwards JSON that is not an object', 'null', { _tag: 'Forward', value: null }],
    ['ignores text that is not JSON', '{"type":', { _tag: 'Ignore' }],
  ];

  it.each(cases)('%s', (_title, text, expected) => {
    //* When
    const decision = decideFrame(text);

    //* Then
    expect(decision).toEqual(expected);
  });
});

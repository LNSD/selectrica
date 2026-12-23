/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { cloudUrl } from '../../client/server';
import { problemDetail } from './messages';

describe('the detail of "Server unreachable"', () => {
  it('names the VPN for a self-hosted server only', () => {
    //* When
    const selfHosted = problemDetail('server-unreachable', 'https://multica.example.test');
    const cloud = problemDetail('server-unreachable', cloudUrl);

    //* Then
    expect([selfHosted, cloud]).toEqual(['Check VPN or server.', 'Saved copies only']);
  });
});

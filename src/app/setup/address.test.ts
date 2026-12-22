import { describe, expect, it } from '@effect/vitest';
import { Result } from 'effect';
import { parseAddress, rootText } from './address';
import { redirectTarget } from './check';

const root = (input: string) => Result.map(parseAddress(input), rootText);

describe('a typed address', () => {
  it.each([
    ['multica.example.com', 'https://multica.example.com'],
    ['  Multica.Example.com:8443/path?q#f ', 'https://multica.example.com:8443'],
    ['http://box.tailnet-1.ts.net', 'http://box.tailnet-1.ts.net'],
    ['localhost:8080', 'https://localhost:8080'],
    ['http://localhost:8080', 'http://localhost:8080'],
    ['100.64.0.2:8080', 'http://100.64.0.2:8080'],
    ['10.1.2.3', 'http://10.1.2.3'],
    ['172.31.0.1', 'http://172.31.0.1'],
    ['192.168.1.10', 'http://192.168.1.10'],
    ['127.0.0.1', 'http://127.0.0.1'],
    ['8.8.8.8', 'https://8.8.8.8'],
    ['172.32.0.1', 'https://172.32.0.1'],
    ['[::1]:8080', 'http://[::1]:8080'],
    ['[fd7a:115c:a1e0::1]', 'http://[fd7a:115c:a1e0::1]'],
    ['[2001:db8::1]', 'https://[2001:db8::1]'],
  ])('%s has the API root %s', (input, expected) => {
    expect(root(input)).toEqual(Result.succeed(expected));
  });

  it.each([
    ['', 'empty'],
    ['ftp://example.com', 'scheme'],
    ['exa mple.com', 'host'],
    ['user@example.com', 'host'],
    ['example.com:0', 'port'],
    ['example.com:70000', 'port'],
    ['fd7a::1', 'bare-ipv6'],
    ['169.254.1.1', 'link-local'],
    ['[fe80::1]', 'link-local'],
    ['http://example.com', 'http-not-allowed'],
    ['http://8.8.8.8', 'http-not-allowed'],
    ['http://[2001:db8::1]', 'http-not-allowed'],
  ])('%j is refused as %s', (input, problem) => {
    expect(root(input)).toEqual(Result.fail(problem));
  });
});

describe('a redirect during a check', () => {
  const from = { scheme: 'https', host: 'multica.example.com' } as const;

  it.each([
    ['https://api.example.com/api/config', 'https://api.example.com'],
    ['/api/config', 'https://multica.example.com'],
    ['//other.example.com:8443/api/config?x=1', 'https://other.example.com:8443'],
  ])('to %s leads to %s', (location, expected) => {
    expect(Result.map(redirectTarget(from, '/api/config', location), rootText)).toEqual(
      Result.succeed(expected),
    );
  });

  it.each([
    ['http://10.0.0.2/api/config', 'downgrade'],
    ['https://api.example.com/multica/api/config', 'moved'],
    ['ftp://example.com/api/config', 'moved'],
  ])('to %s is refused as %s', (location, reason) => {
    expect(redirectTarget(from, '/api/config', location)).toEqual(
      Result.fail({ step: 'secure', reason }),
    );
  });

  it('from plain HTTP to a public plain-HTTP address is refused', () => {
    expect(
      redirectTarget(
        { scheme: 'http', host: '10.0.0.2' },
        '/api/config',
        'http://example.com/api/config',
      ),
    ).toEqual(Result.fail({ step: 'secure', reason: 'forbidden-http' }));
  });
});

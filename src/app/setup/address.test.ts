/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Result } from 'effect';
import { rootText } from '../../client/api-root';
import { parseAddress } from './address';

const root = (input: string) => Result.map(parseAddress(input), rootText);

describe('a typed address', () => {
  it.each([
    ['multica.example.com', 'https://multica.example.com'],
    ['  Multica.Example.com:8443/path?q#f ', 'https://multica.example.com:8443'],
    ['http://box.tailnet-1.ts.net', 'http://box.tailnet-1.ts.net'],
    ['1box.tailnet-1.ts.net.', 'https://1box.tailnet-1.ts.net.'],
    ['localhost:8080', 'https://localhost:8080'],
    ['http://localhost:8080', 'http://localhost:8080'],
    ['100.64.0.2:8080', 'http://100.64.0.2:8080'],
    ['100.127.255.255', 'http://100.127.255.255'],
    ['10.1.2.3', 'http://10.1.2.3'],
    ['172.16.0.1', 'http://172.16.0.1'],
    ['http://10.0.0.1', 'http://10.0.0.1'],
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
    ['http://010.0.0.1', 'host'],
    ['http://192.168.010.1', 'host'],
    ['010.0.0.1', 'host'],
    ['example.com:0', 'port'],
    ['example.com:70000', 'port'],
    ['fd7a::1', 'bare-ipv6'],
    ['169.254.1.1', 'link-local'],
    ['[fe80::1]', 'link-local'],
    ['http://example.com', 'http-not-allowed'],
    ['http://8.8.8.8', 'http-not-allowed'],
    ['http://100.63.255.255', 'http-not-allowed'],
    ['http://100.128.0.1', 'http-not-allowed'],
    ['http://172.15.0.1', 'http-not-allowed'],
    ['http://8.20.1.1', 'http-not-allowed'],
    ['http://8.168.1.1', 'http-not-allowed'],
    ['http://192.1.1.1', 'http-not-allowed'],
    ['http://8.100.0.1', 'http-not-allowed'],
    ['http://examplets.net', 'http-not-allowed'],
    ['http://box.ts.net.example.com', 'http-not-allowed'],
    ['http://localhost.example.com', 'http-not-allowed'],
    ['http://[2001:db8::1]', 'http-not-allowed'],
  ])('%j is refused as %s', (input, problem) => {
    expect(root(input)).toEqual(Result.fail(problem));
  });
});

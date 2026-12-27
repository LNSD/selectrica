/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, test } from 'vitest';
import { issueAddress } from './issues';

const address = (webApp: string | undefined, slug = 'acme', key = 'ACME-41') =>
  Option.getOrUndefined(issueAddress(Option.fromUndefinedOr(webApp), slug, key));

describe('the web address of an issue', () => {
  test.each([
    ['https://multica.test', 'https://multica.test/acme/issues/ACME-41'],
    ['http://localhost:3000/', 'http://localhost:3000/acme/issues/ACME-41'],
    [' https://multica.test/app/?from=x#y ', 'https://multica.test/app/acme/issues/ACME-41'],
    ['HTTPS://Multica.Test', 'https://multica.test/acme/issues/ACME-41'],
  ])('is under %s', (webApp, expected) => {
    expect(address(webApp)).toBe(expected);
  });

  test.each([
    [undefined],
    [''],
    ['multica.test'],
    ['//multica.test'],
    ['javascript:alert(1)'],
    ['intent://multica.test#Intent;scheme=https;end'],
    ['file:///data/data'],
    ['selectrica://workspace'],
    ['tel:112'],
    ['https://multica.test@evil.test'],
    ['https://person:secret@multica.test'],
  ])('is none for a web app at %s', (webApp) => {
    expect(address(webApp)).toBeUndefined();
  });

  test('is none for a key of another form or a workspace with no slug, and leaves neither out of its place', () => {
    expect(address('https://multica.test', 'acme', '../../logout')).toBeUndefined();
    expect(address('https://multica.test', 'acme', '')).toBeUndefined();
    expect(address('https://multica.test', '')).toBeUndefined();
    expect(address('https://multica.test', '../x?y')).toBe(
      'https://multica.test/..%2Fx%3Fy/issues/ACME-41',
    );
  });
});

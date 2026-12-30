/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, test } from 'vitest';
import { mentionedPage } from './web-app';

const id = '0b7e4c1a-5d2f-4e83-9a6c-3f1d8e2b70ad';
const page = (address: string, webApp: string | undefined = 'https://multica.test') =>
  Option.getOrUndefined(mentionedPage(Option.fromUndefinedOr(webApp), 'acme', address));

describe('the page of what a mention names', () => {
  test.each([
    ['issue', `https://multica.test/acme/issues/${id}`],
    ['project', `https://multica.test/acme/projects/${id}`],
    ['doc', `https://multica.test/acme/docs/${id}`],
  ])('is that of the %s with its ID', (kind, expected) => {
    expect(page(`mention://${kind}/${id}`)).toBe(expected);
  });

  test.each([
    [`mention://agent/${id}`],
    [`mention://member/${id}`],
    ['mention://issue/SEL-1'],
    ['mention://issue/abc-1'],
    [`mention://issue/${id}/../../logout`],
    [`mention://issue/${id}?next=x`],
    [`https://evil.test/issue/${id}`],
  ])('is none for %s', (address) => {
    expect(page(address)).toBeUndefined();
  });

  test('is none while the server names no web app that may be opened', () => {
    expect(page(`mention://issue/${id}`, 'javascript:alert(1)')).toBeUndefined();
    expect(Option.isNone(mentionedPage(Option.none(), 'acme', `mention://issue/${id}`))).toBe(true);
  });
});

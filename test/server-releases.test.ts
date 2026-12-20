// Runs the code-check skill's server-releases checker on fixture sources in a temporary directory, so each form
// it must find, the mark rules and its exit code are checked apart from the app's own tree.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const CHECKER = resolve('.agents/skills/code-check/scripts/server-releases.ts');

const check = (source: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'server-releases-'));
  writeFileSync(join(dir, 'parts.ts'), source);
  const run = spawnSync('node', ['--no-warnings', CHECKER, dir], { encoding: 'utf8' });
  const problems = run.stderr.split('\n').filter((line) => line.includes('parts.ts:'));
  return { status: run.status, problems };
};

// One part of each kind the checker finds, each preceded by `tag` (or nothing).
const parts = (tag: (part: string) => string) => `
${tag('call')}
const readProjects = HttpClientRequest.get('/api/projects');
${tag('schema')}
const Project = Schema.Struct({
  ${tag('flag')}
  project_chat_supported: Schema.optionalKey(Schema.Boolean),
});
${tag('header')}
const projectIdHeader = 'X-Project-ID';
${tag('code')}
const quotaExceededCode = 'quota_exceeded';
${tag('authorization')}
const authorizationHeader = (request: Request, token: Token) => HttpClientRequest.bearerToken(request, token);
`;

describe('the server-releases checker', () => {
  test('fails, naming each part, when no part carries an entry', () => {
    const { status, problems } = check(parts(() => ''));
    expect(status).toBe(1);
    expect(problems).toHaveLength(6);
    for (const name of [
      'the call readProjects',
      'the schema Project',
      'the capability flag project_chat_supported',
      "the header 'X-Project-ID'",
      "the failure code 'quota_exceeded'",
      'the header Authorization in authorizationHeader',
    ])
      expect(problems.some((line) => line.includes(name))).toBe(true);
  });

  test('passes when every part carries an entry, confirmed or unconfirmed', () => {
    const { status, problems } = check(
      parts((part) =>
        part === 'flag'
          ? '/** @server present by Multica v0.6.0, unconfirmed (x) */'
          : '/** @server since Multica v0.6.0 */',
      ),
    );
    expect(problems).toEqual([]);
    expect(status).toBe(0);
  });

  test.each([
    'since Multica v0.6.0, unconfirmed (x)',
    'present by Multica v0.6.0',
    'since v0.6.0',
    'deprecated by Multica v0.7.0, unconfirmed (x)',
  ])('fails for the entry "%s"', (entry) => {
    const tags = entry.startsWith('deprecated')
      ? `@server since Multica v0.6.0\n * @server ${entry}`
      : `@server ${entry}`;
    const { status, problems } = check(
      `/**\n * ${tags}\n */\nconst projectIdHeader = 'X-Project-ID';\n`,
    );
    expect(status).toBe(1);
    expect(problems).toHaveLength(1);
  });

  test('passes a well-formed deprecation', () => {
    const { status } = check(
      `/**\n * @server since Multica v0.6.0\n * @server deprecated by Multica v0.7.0, unconfirmed (x), replaced by \`y\`\n */\nconst projectIdHeader = 'X-Project-ID';\n`,
    );
    expect(status).toBe(0);
  });
});

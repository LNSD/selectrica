// Runs the code-check skill's server-releases checker on fixture sources in a temporary directory, so each form
// it must find, the mark rules and its exit code are checked apart from the app's own tree.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const CHECKER = resolve('.agents/skills/code-check/scripts/server-releases.ts');

const check = (source: string, lower = 'v0.15.0') => {
  const dir = mkdtempSync(join(tmpdir(), 'server-releases-'));
  writeFileSync(join(dir, 'parts.ts'), source);
  // The checker resolves a cover's document from the repository root, its working directory.
  mkdirSync(join(dir, 'docs/arch'), { recursive: true });
  writeFileSync(join(dir, 'docs/arch/prd-000-inbox.md'), '');
  writeFileSync(join(dir, 'README.md'), '');
  const range = join(
    mkdtempSync(join(tmpdir(), 'server-releases-range-')),
    'multica-releases.json',
  );
  writeFileSync(
    range,
    JSON.stringify({
      lower: { tag: lower, sha: '0'.repeat(40) },
      upper: { tag: 'v0.17.0', sha: '1'.repeat(40) },
    }),
  );
  const run = spawnSync('node', ['--no-warnings', CHECKER, dir, range], {
    encoding: 'utf8',
    cwd: dir,
  });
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

  describe('against the lower bound', () => {
    const call = (...entries: string[]) =>
      `/**\n${entries.map((entry) => ` * @server ${entry}\n`).join('')} */\nconst snooze = HttpClientRequest.post('/api/inbox/snooze');\n`;
    const newer = 'since Multica v0.16.0';
    const covered = 'covered by `inbox_snooze_supported` in docs/arch/prd-000-inbox.md';

    // A check that crashes prints no problem line, so a passing case asserts the exit code too.
    const expectPass = ({ status, problems }: ReturnType<typeof check>) => {
      expect(problems).toEqual([]);
      expect(status).toBe(0);
    };

    test.each([
      'since Multica v0.15.0',
      'since Multica v0.9.0',
      'present by Multica v0.14.2, unconfirmed (x)',
    ])('passes a call recorded at or below it: "%s"', (entry) => {
      expectPass(check(call(entry)));
    });

    test.each(['since Multica v0.15.1', 'since Multica v1.0.0'])(
      'fails a call recorded after it in any component: "%s"',
      (entry) => {
        expect(check(call(entry)).status).toBe(1);
      },
    );

    test('fails a call recorded after it, naming the call, its release and the bound', () => {
      const { status, problems } = check(call(newer));
      expect(status).toBe(1);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(
        /the call snooze arrived in Multica v0\.16\.0, after the lower bound v0\.15\.0/,
      );
    });

    test('fails an unconfirmed entry after it like a confirmed one', () => {
      expect(check(call('present by Multica v0.16.1, unconfirmed (x)')).status).toBe(1);
    });

    test('passes the same call once it names a declaration and a document', () => {
      expectPass(check(call(newer, covered)));
    });

    test.each([
      'covered by `inbox_snooze_supported`',
      'covered by docs/arch/prd-000-inbox.md',
      'covered by `inbox_snooze_supported` in docs/arch/missing.md',
      'covered by `inbox_snooze_supported` in README.md',
    ])('fails a cover entry that lacks a declaration or a document in docs/arch: "%s"', (entry) => {
      expect(check(call(newer, entry)).status).toBe(1);
    });

    test('passes the same call once the lower bound is raised to its release', () => {
      expectPass(check(call(newer), 'v0.16.0'));
    });

    test('fails two cover entries even on a call at or below it', () => {
      expect(check(call('since Multica v0.15.0', covered, covered)).status).toBe(1);
    });

    test('fails a cover entry on a part that is not a call', () => {
      const header = `/**\n * @server since Multica v0.6.0\n * @server ${covered}\n */\nconst projectIdHeader = 'X-Project-ID';\n`;
      const { status, problems } = check(header);
      expect(status).toBe(1);
      expect(problems[0]).toMatch(/only a call carries/);
    });

    test('compares calls only', () => {
      const header = `/** @server since Multica v0.17.0 */\nconst projectIdHeader = 'X-Project-ID';\n`;
      expect(check(header).status).toBe(0);
    });
  });
});

// Runs the code-check skill's release-range checker against a fake GitHub, so each fault in
// multica-releases.json is named without calling the network.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  appFiles,
  checkRange,
  type Lookup,
  withoutComments,
} from '../.agents/skills/code-check/scripts/release-range.ts';

const LOWER = { tag: 'v0.15.0', sha: '2e230d5e40549caa4ccafa71fb444274dfaccfbd' };
const UPPER = { tag: 'v0.17.0', sha: '1d0a81802feb37dd60091fd7c365a6035c1ed99e' };
const published = { draft: false, prerelease: false };

// GitHub as it stands: v0.12.2 is a tag with no release.
const upstream: Record<string, Awaited<ReturnType<Lookup>>> = {
  'v0.15.0': { release: published, commit: LOWER.sha },
  'v0.15.1': { release: published, commit: 'a'.repeat(40) },
  'v0.17.0': { release: published, commit: UPPER.sha },
  'v0.12.2': { release: undefined, commit: 'b'.repeat(40) },
};
const lookup: Lookup = async (tag) => upstream[tag] ?? { release: undefined, commit: undefined };

const check = (range: unknown, appFiles: { path: string; text: string }[] = []) =>
  checkRange({ text: JSON.stringify(range), lookup, appFiles });

describe('the release-range checker', () => {
  test('passes for the bounds on main', async () => {
    expect(await check({ lower: LOWER, upper: UPPER })).toEqual([]);
  });

  test('fails for a bound with a short SHA', async () => {
    const problems = await check({ lower: LOWER, upper: { ...UPPER, sha: '1d0a818' } });
    expect(problems).toEqual([
      expect.stringContaining('the upper bound\'s SHA "1d0a818" is not a full 40-character'),
    ]);
  });

  test('fails for a tag with no GitHub release', async () => {
    const problems = await check({ lower: LOWER, upper: { tag: 'v0.12.2', sha: 'b'.repeat(40) } });
    expect(problems).toEqual([
      'the upper bound v0.12.2 has no GitHub release in multica-ai/multica',
    ]);
  });

  test('fails for a lower bound that is a patch release', async () => {
    const problems = await check({ lower: { tag: 'v0.15.1', sha: 'a'.repeat(40) }, upper: UPPER });
    expect(problems).toEqual(['the lower bound v0.15.1 is not the .0 release of its line']);
  });

  test('fails for a third field in the file', async () => {
    const problems = await check({ lower: LOWER, upper: UPPER, proven: [] });
    expect(problems).toEqual([expect.stringContaining('holds "proven"')]);
  });

  test("fails for a bound's tag written in a file under src/", async () => {
    const problems = await check({ lower: LOWER, upper: UPPER }, [
      { path: 'src/client/server.ts', text: "const minimum = 'v0.15.0';" },
    ]);
    expect(problems).toEqual([
      "src/client/server.ts writes the lower bound's v0.15.0; the app never holds a bound",
    ]);
  });

  test('fails for a tag that points at another commit, and for a missing file', async () => {
    expect(await check({ lower: LOWER, upper: { ...UPPER, sha: 'c'.repeat(40) } })).toEqual([
      `the upper bound v0.17.0 points at ${UPPER.sha}, not the recorded ${'c'.repeat(40)}`,
    ]);
    expect(await checkRange({ text: undefined, lookup, appFiles: [] })).toEqual([
      'multica-releases.json is missing',
    ]);
  });

  test('ignores a bound named in a comment', () => {
    expect(withoutComments("/** @server since Multica v0.17.0 */\nconst a = 'x';")).not.toContain(
      'v0.17.0',
    );
  });

  test.each([
    ['client/probe.ts', "export const m = 'Requires Multica v0.15.0.';", 'v0.15.0'],
    ['client/probe.ts', `const n = 1; export const m = \`\${n} needs v0.15.0\`;`, 'v0.15.0'],
    ['client/probe.ts', `const n = 1; export const m = \`\${n}/${UPPER.sha}\`;`, UPPER.sha],
    ['client/probe.tsx', 'export const A = () => <Text>Needs v0.17.0</Text>;', 'v0.17.0'],
  ])('fails for a bound in %s: %s', async (path, source, value) => {
    const problems = await check({ lower: LOWER, upper: UPPER }, [
      { path, text: withoutComments(source, path) },
    ]);
    expect(problems).toEqual([expect.stringContaining(`${path} writes the`)]);
    expect(problems[0]).toContain(value);
  });

  test('passes for a longer version that starts with a bound', async () => {
    const path = 'client/probe.ts';
    const text = withoutComments("export const m = 'v0.15.0.1';", path);
    expect(await check({ lower: LOWER, upper: UPPER }, [{ path, text }])).toEqual([]);
  });

  test('scans only code that runs in the app', async () => {
    const root = mkdtempSync(join(tmpdir(), 'release-range-'));
    const files: Record<string, string> = {
      'app/a.tsx': 'export const A = () => <Text>Needs v0.17.0</Text>;',
      'client/b.ts': "export const b = 'v0.15.0';",
      'client/c.ts': '// v0.15.0\nexport const c = 1;',
      'client/d.test.ts': "const d = 'v0.15.0';",
      'fixtures/e.json': '{"release": "v0.15.0"}',
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const problems = await check({ lower: LOWER, upper: UPPER }, appFiles(root));
    expect(problems).toEqual([
      `${join(root, 'client/b.ts')} writes the lower bound's v0.15.0; the app never holds a bound`,
      `${join(root, 'app/a.tsx')} writes the upper bound's v0.17.0; the app never holds a bound`,
    ]);
  });

  test('fails for a prerelease, a key inside a bound, malformed JSON and a missing bound', async () => {
    const pre = await checkRange({
      text: JSON.stringify({ lower: LOWER, upper: UPPER }),
      lookup: async (tag) => ({
        ...(await lookup(tag)),
        release: { draft: false, prerelease: tag === UPPER.tag },
      }),
      appFiles: [],
    });
    expect(pre).toEqual(['the upper bound v0.17.0 is a prerelease']);
    expect(await check({ lower: { ...LOWER, date: 'x' }, upper: UPPER })).toEqual([
      expect.stringContaining('the lower bound holds "date"'),
    ]);
    expect(await checkRange({ text: '{', lookup, appFiles: [] })).toEqual([
      expect.stringContaining('is not valid JSON'),
    ]);
    expect(await check({ lower: LOWER })).toEqual([
      expect.stringContaining('the upper bound is missing'),
    ]);
  });
});

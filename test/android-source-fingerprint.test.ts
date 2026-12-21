// Runs the real `just android-source-fingerprint` in a temporary Git repository holding a copy of the justfile,
// so a change to its exclusion rule that installs a stale APK, or makes a harmless edit stale an APK, fails here.
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const FILES: Record<string, string> = {
  'src/a.ts': 'export const a = 1;\n',
  'src/a.test.ts': 'test a\n',
  'app.json': '{}\n',
  'package.json': '{}\n',
  'docs/x.md': 'doc\n',
  '.agents/skills/s/SKILL.md': 'skill\n',
  'test/x.ts': 'test x\n',
};

function repository() {
  const dir = mkdtempSync(join(tmpdir(), 'android-fingerprint-'));
  const run = (cmd: string, ...args: string[]) =>
    execFileSync(cmd, args, { cwd: dir, encoding: 'utf8' }).trim();
  const git = (...args: string[]) =>
    run('git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args);
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  };
  copyFileSync(resolve('justfile'), join(dir, 'justfile'));
  for (const [path, content] of Object.entries(FILES)) write(path, content);
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 't');
  const fingerprint = () => run('just', 'android-source-fingerprint');
  // Applies an edit, returns whether the digest changed, then restores the committed tree.
  const changes = (edit: () => void) => {
    const before = fingerprint();
    edit();
    const after = fingerprint();
    git('reset', '-q', '--hard', 'HEAD');
    git('clean', '-qfd');
    expect(fingerprint()).toBe(before);
    return after !== before;
  };
  return { dir, git, write, changes };
}

describe('android-source-fingerprint', () => {
  test('edits that cannot change the app keep the digest', () => {
    const { git, write, changes } = repository();
    expect(changes(() => write('docs/x.md', 'edited\n'))).toBe(false);
    expect(changes(() => write('.agents/skills/s/SKILL.md', 'edited\n'))).toBe(false);
    expect(changes(() => write('test/x.ts', 'edited\n'))).toBe(false);
    expect(changes(() => write('src/a.test.ts', 'edited\n'))).toBe(false);
    expect(changes(() => git('commit', '-q', '--allow-empty', '-m', 'e'))).toBe(false);
  });

  test('edits that can change the app change the digest', () => {
    const { dir, write, changes } = repository();
    expect(changes(() => write('src/a.ts', 'export const a = 2;\n'))).toBe(true);
    expect(changes(() => write('src/b.ts', 'export const b = 1;\n'))).toBe(true);
    expect(changes(() => rmSync(join(dir, 'src/a.ts')))).toBe(true);
    expect(changes(() => write('app.json', '{"a":1}\n'))).toBe(true);
    expect(changes(() => appendFileSync(join(dir, 'justfile'), '# edited\n'))).toBe(true);
  });
});

// Decides, per record, whether evidence taken at one revision still covers another. See ../references/evidence.md.
// A record is kept only when no rule finds a reason against it: a needless recheck costs time, stale evidence hides a bug.
import { execFileSync } from 'node:child_process';
import { isBuiltin } from 'node:module';
import { posix } from 'node:path';
import type { EvidenceRecord, Reviewed } from './evidence.ts';

type Rule =
  | 'not-reusable'
  | 'unknown-candidate'
  | 'scenario-changed'
  | 'dependency-changed'
  | 'import-changed'
  | 'uncertain-dependency'
  | 'shared-input-changed'
  | 'reviewer-request';

interface Reason {
  readonly rule: Rule;
  readonly detail: string;
  /** The changed files behind the reason, or the files whose imports could not be followed. */
  readonly paths: ReadonlyArray<string>;
}

interface Decision {
  readonly criterion: string;
  readonly decision: 'keep' | 'recheck';
  readonly level?: string;
  readonly owner?: string;
  /** The revision the check ran at, never one it was carried to. */
  readonly tested?: string;
  readonly reasons: ReadonlyArray<Reason>;
  /** What repeats the check, only for a recheck whose scenario still exists. */
  readonly command?: string;
}

/** The contract of the JSON that `just evidence compare` writes. */
export interface Comparison {
  readonly version: 1;
  readonly candidate: string;
  readonly decisions: ReadonlyArray<Decision>;
  /** The tests that changed or import a changed test helper, and the mutation run, by tested revision. */
  readonly testChanges: ReadonlyArray<{
    readonly tested: string;
    readonly commands: ReadonlyArray<string>;
  }>;
  readonly notCarried: string;
}

const NOT_CARRIED =
  'Keep covers only the named criterion. Complete missing tier checks, independent review and QA on the candidate.';

/** `./src/` and `src` name the same files, and a record may hold either. */
const plain = (path: string) => posix.normalize(path).replace(/(?<=.)\/+$/, '');

const git = (args: ReadonlyArray<string>) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });

// --- The files of a revision and what they refer to -------------------------------------------

// Imports are read from the text of both revisions. Vitest's own graph, which `mobile-loop --changed` uses, knows only
// the files on disk and starts from tests, so it can follow neither a deleted import nor a declared dependency.

const CODE = /\.(?:[cm]?[jt]s|tsx)$/;
const TEST = /\.test\.tsx?$/;
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.mjs', '.json', '.d.ts'].flatMap((extension) =>
  extension === ''
    ? ['']
    : [extension, ...['android', 'ios', 'native', 'web'].map((os) => `.${os}${extension}`)],
);
// Any quoted path counts, not only an import: `vi.mock`, `new URL` and a list of setup files name files too.
const QUOTED =
  /(?<=['"`])(?:\.{1,2}\/|@\/|@selectrica\/|(?:src|test|assets|packages)\/)[^'"`$\s]*/g;
const IMPORTED = /\b(?:from|import|require(?:\.resolve)?)\s*\(?\s*['"]([^'"\n]+)['"]/g;
const COMPUTED = /\b(?:import|require(?:\.resolve)?)\(\s*(?!['"\s])/;

/** The files at a path of a revision: itself, or everything under a directory. */
const filesUnder = (files: ReadonlySet<string>, path: string): ReadonlyArray<string> => {
  const name = plain(path);
  if (name === '.') return [...files];
  return files.has(name) ? [name] : [...files].filter((file) => file.startsWith(`${name}/`));
};

/** The files that `name`, quoted in the file `from`, can mean. */
const resolve = (files: ReadonlySet<string>, from: string, name: string): ReadonlyArray<string> => {
  const workspace = /^@selectrica\/([^/]+)/.exec(name);
  if (workspace) return filesUnder(files, `packages/${workspace[1]}`);
  const relative = name.startsWith('.');
  const target = relative
    ? posix.join(posix.dirname(from), name)
    : posix.normalize(name.replace(/^@\//, 'src/'));
  // `./fixtures/` is the directory even beside a `fixtures.ts`.
  if (relative && name.endsWith('/'))
    return target.startsWith('.') ? [] : filesUnder(files, target);
  // Every platform's variant counts, since the host and the phone pick different ones.
  const found = [plain(target), `${target}/index`].flatMap((base) =>
    EXTENSIONS.map((extension) => base + extension).filter((path) => files.has(path)),
  );
  // A directory is read whole, as fixtures are. One named from the root is only prose, such as `src/`.
  return found.length > 0 || !relative || target.startsWith('.')
    ? found
    : filesUnder(files, target);
};

interface Read {
  readonly to: ReadonlyArray<string>;
  /** Whether an import could not be followed, so the file may use more than `to`. */
  readonly unclear: boolean;
}

/** What the code file `path` refers to. `packages` are the installed ones, whose changes show in the lockfile. */
const readCode = (
  files: ReadonlySet<string>,
  packages: ReadonlySet<string>,
  path: string,
  text: string,
): Read => {
  const imports = [...text.matchAll(IMPORTED)].map(([, name]) => ({
    name,
    to: resolve(files, path, name),
  }));
  const isPackage = (name: string) =>
    isBuiltin(name) || packages.has(/^(?:@[^/]+\/)?[^/]+/.exec(name)?.[0] ?? '');
  return {
    to: [
      ...new Set([
        ...imports.flatMap(({ to }) => to),
        ...[...text.matchAll(QUOTED)].flatMap(([name]) => resolve(files, path, name)),
      ]),
    ],
    // An alias this does not know is neither a file nor a package, so it ends here too.
    unclear:
      COMPUTED.test(text) || imports.some(({ name, to }) => to.length === 0 && !isPackage(name)),
  };
};

/** The text of each file, read in one Git call: one call per file takes seconds. */
const textsAt = (revision: string, paths: ReadonlyArray<string>) => {
  const output = execFileSync('git', ['cat-file', '--batch'], {
    input: paths.map((path) => `${revision}:${path}\n`).join(''),
    maxBuffer: 1 << 28,
  });
  const texts = new Map<string, string>();
  let at = 0;
  for (const path of paths) {
    // `<object> blob <bytes>`, the content and a line end.
    const start = output.indexOf('\n', at) + 1;
    const end = start + Number(output.toString('utf8', at, start).trim().split(' ')[2]);
    texts.set(path, output.toString('utf8', start, end));
    at = end + 1;
  }
  return texts;
};

const packagesIn = (manifest: string): ReadonlyArray<string> => {
  const { dependencies, devDependencies, peerDependencies, optionalDependencies } =
    JSON.parse(manifest);
  return Object.keys({
    ...dependencies,
    ...devDependencies,
    ...peerDependencies,
    ...optionalDependencies,
  });
};

interface Tree {
  readonly files: ReadonlySet<string>;
  readonly reads: ReadonlyMap<string, Read>;
  /** The files that any code file refers to. */
  readonly named: ReadonlySet<string>;
}

const trees = new Map<string, Tree>();
const treeAt = (revision: string): Tree => {
  const known = trees.get(revision);
  if (known) return known;
  const paths = git(['ls-tree', '-r', '-z', '--name-only', revision]).split('\0').filter(Boolean);
  const files = new Set(paths);
  const manifests = textsAt(
    revision,
    paths.filter((path) => posix.basename(path) === 'package.json'),
  );
  const packages = new Set([...manifests.values()].flatMap(packagesIn));
  const texts = textsAt(
    revision,
    paths.filter((path) => CODE.test(path)),
  );
  const reads = new Map(
    [...texts].map(([path, text]) => [path, readCode(files, packages, path, text)] as const),
  );
  const tree = { files, reads, named: new Set([...reads.values()].flatMap(({ to }) => to)) };
  trees.set(revision, tree);
  return tree;
};

/** The files reached from `roots`, themselves included, and those of them with an import that was not followed. */
const reach = ({ files, reads }: Tree, roots: ReadonlyArray<string>) => {
  const reached = new Set<string>();
  const unclear = new Set<string>();
  const queue = roots.flatMap((root) => filesUnder(files, root));
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    if (reached.has(path)) continue;
    reached.add(path);
    const read = reads.get(path);
    if (read?.unclear) unclear.add(path);
    queue.push(...(read?.to ?? []));
  }
  return { files: reached, unclear };
};

// --- Which changes matter to a record ---------------------------------------------------------

type Runner = 'vitest-host' | 'vitest-device' | 'android-loop';
const runnerOf = (record: EvidenceRecord): Runner =>
  'runner' in record && record.runner === 'android-loop'
    ? 'android-loop'
    : record.level === 'L3' || record.level === 'L4'
      ? 'vitest-device'
      : 'vitest-host';

// Inputs of every run that no import shows: dependencies, configuration, the toolchain and the recipes.
const SHARED =
  /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|tsconfig\.json|app\.json|(?!stryker\.|vitest\.mutation\.)[^/]+\.config\.[cm]?[jt]s|flake\.nix|flake\.lock|justfile)$/;
const SHARED_BY: Record<Runner, RegExp> = {
  'vitest-host':
    /^(?:test\/(?!device\/).*\.setup\.ts|packages\/android-runner\/src\/(?:verification|watch)\.ts|\.agents\/skills\/code-test\/scripts\/(?:mobile-loop|loop)\.ts|test\/select\.ts)$/,
  'vitest-device':
    /^(?:test\/device\/[^/]+\.setup\.ts|test\/select\.ts|test\/android\/.*|multica-releases\.json|packages\/android-runner\/.*)$/,
  'android-loop':
    /^(?:packages\/android-runner\/.*|\.agents\/skills\/code-test\/scripts\/(?:android-loop|loop)\.ts|\.agents\/skills\/android-target\/scripts\/.*)$/,
};
// Files no check reads, so a change to one says nothing about any record that does not declare it.
const INERT =
  /^(?:docs|\.github)\/|\.md$|^(?:LICENSE-[A-Z]+|biome\.json|\.gitignore|\.editorconfig)$/;
// The journeys and the budgets are read by the loop alone.
const LOOP_ONLY = /^(?:test\/android\/|perf-budgets\.json$)/;

// The app is started from here on a device, whatever the scenario file imports.
const APP = 'index.ts';
const changedBetween = (from: string, to: string) =>
  // Tree to tree, so what a rebase brought in counts; without renames, so both paths of one do.
  git(['diff', '--no-renames', '--ignore-submodules=none', '--name-only', '-z', from, to, '--'])
    .split('\0')
    .filter(Boolean);

const judge = (record: EvidenceRecord, candidate: string): ReadonlyArray<Reason> => {
  const { revision } = record;
  const scenario = plain(record.scenario.path);
  const dependencies = record.dependencies.map(plain);
  const changed = changedBetween(revision, candidate);
  const runner = runnerOf(record);
  const sides = [treeAt(revision), treeAt(candidate)];
  const setups = filesUnder(sides[1].files, 'test').filter((path) => SHARED_BY[runner].test(path));
  const declared = (path: string) =>
    dependencies.some((name) => name === '.' || `${path}/`.startsWith(`${name}/`));

  const reasons: Reason[] = [];
  const add = (rule: Rule, detail: string, paths: ReadonlyArray<string>) => {
    if (paths.length > 0) reasons.push({ rule, detail, paths });
  };
  // Each changed file goes to the first rule below that claims it, so a rule sees only what those before it left.
  const left = new Set(changed);
  const take = (test: (path: string) => boolean) => {
    const taken = [...left].filter(test);
    for (const path of taken) left.delete(path);
    return taken;
  };

  add(
    'scenario-changed',
    sides[1].files.has(scenario) ? 'the scenario file differs' : 'the scenario file is gone',
    take((path) => path === scenario),
  );
  add('dependency-changed', 'a declared dependency differs', take(declared));
  add(
    'shared-input-changed',
    'an input of every such run differs',
    take((path) => SHARED.test(path) || SHARED_BY[runner].test(path)),
  );

  // Both trees, so a deleted import and a new one each count.
  const reached = sides.map((tree) => reach(tree, [scenario, ...dependencies, ...setups]));
  add(
    'import-changed',
    'the scenario or a dependency imports it, directly or through other files',
    take((path) => reached.some(({ files }) => files.has(path))),
  );

  const app = runner === 'vitest-host' ? [] : sides.map((tree) => reach(tree, [APP]));
  // A device scenario imports no screen, so nothing shows that the record declares every one it goes through.
  add(
    'uncertain-dependency',
    'it is part of the app the device ran, and no declared dependency leads to it',
    take((path) => app.some(({ files }) => files.has(path))),
  );

  take((path) => INERT.test(path) || (runner !== 'android-loop' && LOOP_ONLY.test(path)));
  add(
    'uncertain-dependency',
    'not TypeScript, and no code names it, so its readers are unknown',
    take((path) => !CODE.test(path) && !sides.some((tree) => tree.named.has(path))),
  );
  // What is left is code, or a file that code names, and nothing this record runs was seen to reach it. It cannot change
  // the result, unless one of the files that do run has an import that was not followed.
  const unclear = new Set([...reached, ...app].flatMap((side) => [...side.unclear]));
  if (left.size > 0)
    add('uncertain-dependency', 'its imports cannot all be followed', [...unclear]);
  return reasons;
};

// --- What to run ------------------------------------------------------------------------------

const quoted = (text: string) =>
  /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
const recipeOf = (path: string) => (path.startsWith('test/mobile/') ? 'test-mobile' : 'test');

const commandFor = (record: EvidenceRecord): string => {
  const { test } = record.scenario;
  const path = plain(record.scenario.path);
  const runner = runnerOf(record);
  if (runner === 'android-loop' || path.startsWith('test/android/')) {
    const profile = record.level === 'L4' ? ' --profile' : '';
    return `nix develop .#android -c just android-loop --once --flow ${posix.basename(path, '.yaml')}${profile}`;
  }
  // A record joins the names of a test and its `describe` blocks with a space; Vitest matches them joined with ` > `.
  const pattern = test?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(' ', ' (?:> )?');
  const filter = pattern === undefined ? '' : ` -t ${quoted(`^${pattern}$`)}`;
  if (runner === 'vitest-host') return `nix develop -c just ${recipeOf(path)} ${path}${filter}`;
  const id = /(?:^| )([a-z0-9-]+): /.exec(test ?? '')?.[1];
  const device = 'nix develop .#android -c just test-device';
  return id === undefined ? `${device} ${path}${filter}` : `${device} --scenario ${id}`;
};

/** What a change to the tests themselves asks for, which no record decides. */
const testCommands = (tested: string, candidate: string): ReadonlyArray<string> => {
  const changed = new Set(
    changedBetween(tested, candidate).filter(
      (path) => (path.startsWith('test/') || TEST.test(path)) && !INERT.test(path),
    ),
  );
  if (changed.size === 0) return [];
  const tree = treeAt(candidate);
  const affected = [...tree.files].filter(
    (path) =>
      TEST.test(path) &&
      // The suites that need a server or a device, as `otherProjects` in vitest.config.ts lists them.
      !/^test\/(?:bounds|device)\/|^test\/exchanges\/claim\./.test(path) &&
      [...reach(tree, [path]).files].some((file) => changed.has(file)),
  );
  const runs = ['test', 'test-mobile'].flatMap((recipe) => {
    const files = affected.filter((path) => recipeOf(path) === recipe);
    return files.length > 0 ? [`nix develop -c just ${recipe} ${files.join(' ')}`] : [];
  });
  const mutation = `nix develop -c just test-mutation-changed ${tested} ${candidate}`;
  return [...runs, `${mutation} --also <each production file the changed tests are about>`];
};

// --- The comparison ---------------------------------------------------------------------------

/** `candidate` is a full revision, which may be missing here. `requests` are the reviewer's, by criterion. */
export const compareEvidence = (
  reviewed: ReadonlyArray<Reviewed>,
  candidate: string,
  isHere: boolean,
  requests: ReadonlyArray<readonly [criterion: string, reason: string]>,
): Comparison => {
  const tested = new Set<string>();
  const decisions = reviewed.map(({ criterion, record, problems }): Decision => {
    const reasons: Reason[] = requests
      .filter(([name]) => name === criterion)
      .map(([, detail]) => ({ rule: 'reviewer-request', detail, paths: [] }));
    for (const detail of problems) reasons.push({ rule: 'not-reusable', detail, paths: [] });
    if (!isHere)
      reasons.push({
        rule: 'unknown-candidate',
        detail: `${candidate} is not in this checkout; fetch it`,
        paths: [],
      });
    if (record && isHere && problems.length === 0) {
      tested.add(record.revision);
      reasons.push(...judge(record, candidate));
    }
    const gone = record && isHere && !treeAt(candidate).files.has(plain(record.scenario.path));
    const decision = reasons.length === 0 ? 'keep' : 'recheck';
    return {
      criterion,
      decision,
      ...(record && { level: record.level, owner: record.owner, tested: record.revision }),
      reasons,
      ...(record && !gone && decision === 'recheck' && { command: commandFor(record) }),
    };
  });
  return {
    version: 1,
    candidate,
    decisions,
    testChanges: [...tested].flatMap((revision) => {
      const commands = testCommands(revision, candidate);
      return commands.length > 0 ? [{ tested: revision, commands }] : [];
    }),
    notCarried: NOT_CARRIED,
  };
};

export const printComparison = ({ candidate, decisions, testChanges }: Comparison) => {
  console.log(`Compared with ${candidate}`);
  for (const one of decisions) {
    console.log(`${one.decision}  ${one.criterion}`);
    if (one.tested) console.log(`  ${one.level} ${one.owner}, tested at ${one.tested}`);
    for (const { rule, detail, paths } of one.reasons) {
      console.log(`  - ${rule}: ${detail.replaceAll('\n', '\n    ')}`);
      for (const path of paths) console.log(`      ${path}`);
    }
    if (one.decision === 'keep') console.log('  no change since then reaches it');
    if (one.command) console.log(`  run: ${one.command}`);
  }
  for (const { tested, commands } of testChanges) {
    console.log(`Tests changed since ${tested}; run whatever is decided above:`);
    for (const command of commands) console.log(`  ${command}`);
  }
  console.log(NOT_CARRIED);
};

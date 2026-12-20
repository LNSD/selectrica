#!/usr/bin/env node
// Fails when multica-releases.json, the supported range of Multica releases (adr-006 decision 16), is wrong: its
// shape, each bound against GitHub's release list (decision 14), the lower bound's `.0` release (decision 15),
// and a bound's tag or SHA written in code that runs in the app (decision 20). The GitHub lookup is passed in,
// so the tests run every rule without the network.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export type Bound = { tag: string; sha: string };
// What GitHub says about a tag: its release, if any, and the commit the tag points at.
export type Upstream = {
  release: { draft: boolean; prerelease: boolean } | undefined;
  commit: string | undefined;
};
export type Lookup = (tag: string) => Promise<Upstream>;

const BOUNDS = ['lower', 'upper'] as const;
const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const SHA = /^[0-9a-f]{40}$/;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Returns the bounds, or the problems that keep the file from holding exactly two valid bounds.
export const parseRange = (
  text: string,
): { bounds: Record<(typeof BOUNDS)[number], Bound> } | { problems: string[] } => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { problems: [`is not valid JSON: ${(error as Error).message}`] };
  }
  if (!isObject(json)) return { problems: ['must be an object with "lower" and "upper"'] };
  const problems = Object.keys(json)
    .filter((key) => !(BOUNDS as readonly string[]).includes(key))
    .map((key) => `holds "${key}", but holds only "lower" and "upper"`);
  for (const name of BOUNDS) {
    const bound = json[name];
    if (!isObject(bound)) {
      problems.push(`the ${name} bound is missing or not an object with "tag" and "sha"`);
      continue;
    }
    for (const key of Object.keys(bound).filter((key) => key !== 'tag' && key !== 'sha'))
      problems.push(`the ${name} bound holds "${key}", but holds only "tag" and "sha"`);
    if (typeof bound.tag !== 'string' || !TAG.test(bound.tag))
      problems.push(`the ${name} bound's tag ${JSON.stringify(bound.tag)} is not a vX.Y.Z tag`);
    if (typeof bound.sha !== 'string' || !SHA.test(bound.sha))
      problems.push(
        `the ${name} bound's SHA ${JSON.stringify(bound.sha)} is not a full 40-character commit SHA`,
      );
  }
  if (problems.length > 0) return { problems };
  return { bounds: json as Record<(typeof BOUNDS)[number], Bound> };
};

// Runs every rule; the problems name the fault, an empty list means the file is right.
export const checkRange = async (options: {
  text: string | undefined;
  lookup: Lookup;
  appFiles: { path: string; text: string }[];
}): Promise<string[]> => {
  if (options.text === undefined) return ['multica-releases.json is missing'];
  const parsed = parseRange(options.text);
  if ('problems' in parsed) return parsed.problems.map((p) => `multica-releases.json ${p}`);
  const problems: string[] = [];
  const { lower } = parsed.bounds;
  if (TAG.exec(lower.tag)?.[3] !== '0')
    problems.push(`the lower bound ${lower.tag} is not the .0 release of its line`);
  for (const name of BOUNDS) {
    const { tag, sha } = parsed.bounds[name];
    const upstream = await options.lookup(tag);
    if (upstream.release === undefined)
      problems.push(`the ${name} bound ${tag} has no GitHub release in multica-ai/multica`);
    else if (upstream.release.draft) problems.push(`the ${name} bound ${tag} is a draft release`);
    else if (upstream.release.prerelease) problems.push(`the ${name} bound ${tag} is a prerelease`);
    if (upstream.commit !== sha)
      problems.push(
        `the ${name} bound ${tag} points at ${upstream.commit ?? 'no commit'}, not the recorded ${sha}`,
      );
    for (const file of options.appFiles)
      for (const value of [tag, sha])
        if (new RegExp(`(?<![\\w.])${value.replaceAll('.', '\\.')}(?!\\w|\\.\\d)`).test(file.text))
          problems.push(
            `${file.path} writes the ${name} bound's ${value}; the app never holds a bound`,
          );
  }
  return problems;
};

// The GitHub REST API; GITHUB_TOKEN, when set, lifts the anonymous rate limit.
const github: Lookup = async (tag) => {
  const headers: Record<string, string> = { accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const get = async (path: string) => {
    const response = await fetch(`https://api.github.com/repos/multica-ai/multica/${path}`, {
      headers,
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`GitHub ${path}: ${response.status} ${response.statusText}`);
    return response.json();
  };
  const release = await get(`releases/tags/${tag}`);
  let object = (await get(`git/ref/tags/${tag}`))?.object;
  // An annotated tag points at a tag object; follow it to the commit.
  while (object?.type === 'tag') object = (await get(`git/tags/${object.sha}`))?.object;
  return {
    release: release && { draft: release.draft, prerelease: release.prerelease },
    commit: object?.type === 'commit' ? object.sha : undefined,
  };
};

// The source without its comments: a comment does not run, and adr-004's `@server since Multica vX.Y.Z` entries
// name the release that introduced a part, which may equal a bound.
// Printing the parsed file keeps template text and JSX text verbatim, which re-joined scanner tokens split.
export const withoutComments = (text: string, path = 'file.tsx') =>
  ts
    .createPrinter({ removeComments: true })
    .printFile(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false));

// Code that runs in the app: src/, less tests and fixtures (decision 4 lets a fixture name its release).
export const appFiles = (root: string) =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((entry) => /\.[cm]?[jt]sx?$|\.json$/.test(entry))
    .filter((entry) => !/\.test\.[jt]sx?$/.test(entry) && !/(^|\/)fixtures\//.test(entry))
    .sort()
    .map((entry) => {
      const text = readFileSync(join(root, entry), 'utf8');
      return {
        path: join(root, entry),
        text: entry.endsWith('.json') ? text : withoutComments(text, entry),
      };
    });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file = 'multica-releases.json', root = 'src'] = process.argv.slice(2);
  let text: string | undefined;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    text = undefined;
  }
  const problems = await checkRange({ text, lookup: github, appFiles: appFiles(root) });
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    console.error(`release-range: ${problems.length} problem(s) in the supported release range`);
    process.exit(1);
  }
  console.log(
    'release-range: both bounds are published Multica releases at their recorded commits',
  );
}

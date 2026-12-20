#!/usr/bin/env node
// Fails when a part of the server's contract defined in src/client/ carries no recorded Multica release
// (adr-004 decision 29), and when a call's route arrived after the lower bound of multica-releases.json unless a
// server declaration covers it (adr-006 decisions 9 and 16). It parses the source and never imports or runs the
// client. The notation and how each kind of part is found are the code rule
// docs/code/module-client-server-release.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { parseRange } from './release-range.ts';

const root = process.argv[2] ?? 'src/client';
const rangeFile = process.argv[3] ?? 'multica-releases.json';

const version = String.raw`Multica v\d+\.\d+\.\d+`;
const introduction = new RegExp(
  String.raw`^(since|present by) ${version}(, unconfirmed\b.*)?$`,
  's',
);
const deprecation = new RegExp(
  String.raw`^deprecated (since|by) ${version}(, unconfirmed\b.*?)?, (replaced by .+|no replacement)$`,
  's',
);
// A call to a route newer than the lower bound names the declaration that covers it and the document in
// docs/arch/ that maps the declaration to the route. The check requires both; the document's review judges the
// mapping.
const cover = /^covered by `[^`]+` in (docs\/arch\/[\w.-]+\.md)$/;
const requestBuilders = new Set(['get', 'post', 'put', 'patch', 'del', 'head', 'options', 'make']);

// The release an entry or a bound names.
const releaseOf = (entry: string) => {
  const match = /v(\d+)\.(\d+)\.(\d+)/.exec(entry);
  return match === null ? undefined : [Number(match[1]), Number(match[2]), Number(match[3])];
};
const isAfter = (a: number[], b: number[]) => {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
};

const range = parseRange(readFileSync(rangeFile, 'utf8'));
if ('problems' in range) throw new Error(`${rangeFile} ${range.problems.join('; ')}`);
const lowerTag = range.bounds.lower.tag;
// parseRange has matched the tag against TAG.
const lower = releaseOf(lowerTag) as number[];

const problems: string[] = [];
let parts = 0;

const serverTags = (node: ts.Node) =>
  ts
    .getJSDocTags(node)
    .filter((tag) => tag.tagName.text === 'server')
    .map((tag) => (ts.getTextOfJSDocComment(tag.comment) ?? '').replace(/\s+/g, ' ').trim());

// The entries of one part, split once by kind.
type Entries = { introductions: string[]; deprecations: string[]; covers: string[] };
const group = (entries: string[]): Entries => ({
  deprecations: entries.filter((entry) => entry.startsWith('deprecated ')),
  covers: entries.filter((entry) => entry.startsWith('covered by ')),
  introductions: entries.filter(
    (entry) => !entry.startsWith('deprecated ') && !entry.startsWith('covered by '),
  ),
});

// A confirmed entry carries no mark, an unconfirmed one ("present by", "deprecated by") always does.
const entryProblem = ({ introductions, deprecations }: Entries): string | undefined => {
  if (introductions.length !== 1)
    return 'needs exactly one `@server since|present by Multica vX.Y.Z` entry';
  if (deprecations.length > 1) return 'has more than one deprecation entry';
  const intro = introduction.exec(introductions[0]);
  if (intro === null) return `has a malformed entry: "${introductions[0]}"`;
  const introNeedsMark = intro[1] === 'present by';
  const introMarked = intro[2] !== undefined;
  if (introNeedsMark !== introMarked)
    return `"${introductions[0]}": "present by" is always and only marked unconfirmed`;
  if (deprecations.length === 1) {
    const depr = deprecation.exec(deprecations[0]);
    if (depr === null) return `has a malformed entry: "${deprecations[0]}"`;
    const needsMark = depr[1] === 'by';
    const marked = depr[2] !== undefined;
    if (needsMark !== marked)
      return `"${deprecations[0]}": "deprecated by" is always and only marked unconfirmed`;
  }
  return undefined;
};

// A call's route arrived at or below the lower bound, or a declaration covers it (adr-006 decision 9).
// entryProblem has already required exactly one introduction.
const routeProblem = ({ introductions, covers }: Entries): string | undefined => {
  if (covers.length > 1) return 'has more than one `@server covered by` entry';
  if (covers.length === 1) {
    const match = cover.exec(covers[0]);
    if (match === null)
      return `has a malformed entry: "${covers[0]}", expected "covered by \`<declaration>\` in docs/arch/<document>.md"`;
    if (!existsSync(match[1])) return `names ${match[1]}, which does not exist`;
    return undefined;
  }
  const release = releaseOf(introductions[0]);
  if (release === undefined || !isAfter(release, lower)) return undefined;
  return `arrived in Multica v${release.join('.')}, after the lower bound ${lowerTag}, and no \`@server covered by\` entry names a declaration that covers it`;
};

const expect = (file: ts.SourceFile, node: ts.Node, kind: string, name: string) => {
  parts += 1;
  const entries = group(serverTags(node));
  const problem =
    entryProblem(entries) ??
    (kind === 'call'
      ? routeProblem(entries)
      : entries.covers.length > 0
        ? 'has a `@server covered by` entry, which only a call carries'
        : undefined);
  if (problem === undefined) return;
  const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
  problems.push(`${file.fileName}:${line + 1}: the ${kind} ${name} ${problem}`);
};

const isCall = (node: ts.Node, object: string, methods: (name: string) => boolean) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  ts.isIdentifier(node.expression.expression) &&
  node.expression.expression.text === object &&
  methods(node.expression.name.text);

const isSchemaStruct = (node: ts.Node): node is ts.CallExpression =>
  isCall(node, 'Schema', (name) => name === 'Struct');

const checkFile = (path: string) => {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) continue;
      const name = declaration.name.text;
      const init = declaration.initializer;
      // A header name or a failure code is a top-level string constant named `…Header` or `…Code`.
      if (ts.isStringLiteral(init) && name.endsWith('Header'))
        expect(file, declaration, 'header', `'${init.text}'`);
      if (ts.isStringLiteral(init) && name.endsWith('Code'))
        expect(file, declaration, 'failure code', `'${init.text}'`);
      if (isSchemaStruct(init)) expect(file, declaration, 'schema', name);
      const visit = (node: ts.Node): void => {
        if (isCall(node, 'HttpClientRequest', (method) => requestBuilders.has(method)))
          expect(file, declaration, 'call', name);
        // `Authorization: Bearer` is sent by `bearerToken`, which keeps the credential redacted.
        if (isCall(node, 'HttpClientRequest', (method) => method === 'bearerToken'))
          expect(file, declaration, 'header', `Authorization in ${name}`);
        // A capability flag is a `*_supported` member of a schema.
        if (isSchemaStruct(node))
          for (const member of node.arguments.flatMap((arg) =>
            ts.isObjectLiteralExpression(arg) ? [...arg.properties] : [],
          ))
            if (member.name !== undefined && /_supported$/.test(member.name.getText(file)))
              expect(file, member, 'capability flag', member.name.getText(file));
        ts.forEachChild(node, visit);
      };
      visit(init);
    }
  }
};

for (const entry of readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()) {
  if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) checkFile(join(root, entry));
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(
    `server-releases: ${problems.length} of ${parts} parts lack a valid recorded release or use a route newer than ${lowerTag}`,
  );
  process.exit(1);
}
console.log(
  `server-releases: all ${parts} parts carry a recorded release; every call's route is at or below ${lowerTag} or covered`,
);

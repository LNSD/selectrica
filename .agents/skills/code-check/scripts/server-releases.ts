#!/usr/bin/env node
// Fails when a part of the server's contract defined in src/client/ carries no recorded Multica release
// (adr-004 decision 29). It parses the source and never imports or runs the client. The notation and how each
// kind of part is found are the code rule docs/code/module-client-server-release.md.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const root = process.argv[2] ?? 'src/client';

const version = String.raw`Multica v\d+\.\d+\.\d+`;
const introduction = new RegExp(
  String.raw`^(since|present by) ${version}(, unconfirmed\b.*)?$`,
  's',
);
const deprecation = new RegExp(
  String.raw`^deprecated (since|by) ${version}(, unconfirmed\b.*?)?, (replaced by .+|no replacement)$`,
  's',
);
const requestBuilders = new Set(['get', 'post', 'put', 'patch', 'del', 'head', 'options', 'make']);

const problems: string[] = [];
let parts = 0;

const serverTags = (node: ts.Node) =>
  ts
    .getJSDocTags(node)
    .filter((tag) => tag.tagName.text === 'server')
    .map((tag) => (ts.getTextOfJSDocComment(tag.comment) ?? '').replace(/\s+/g, ' ').trim());

// A confirmed entry carries no mark, an unconfirmed one ("present by", "deprecated by") always does.
const entryProblem = (entries: string[]): string | undefined => {
  const introductions = entries.filter((entry) => !entry.startsWith('deprecated '));
  const deprecations = entries.filter((entry) => entry.startsWith('deprecated '));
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

const expect = (file: ts.SourceFile, node: ts.Node, kind: string, name: string) => {
  parts += 1;
  const problem = entryProblem(serverTags(node));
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
    `server-releases: ${problems.length} of ${parts} parts lack a valid recorded release`,
  );
  process.exit(1);
}
console.log(`server-releases: all ${parts} parts carry a recorded release`);

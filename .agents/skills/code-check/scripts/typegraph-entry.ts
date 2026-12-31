#!/usr/bin/env node
// Prints the entry for `typegraph` in Multica's workspace MCP library. The entry holds all of typegraph-launcher.ts and
// the tool list of the installed typegraph-mcp, because an agent's session starts before any file is there to run.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

type Reply = {
  id?: number;
  result?: { serverInfo?: unknown; tools?: unknown[] };
  error?: { message: string };
};

const child = spawn('just', ['typegraph-mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
// Writing to a server that already ended fails here; the check after the loop reports it.
child.stdin.on('error', () => {});
const fail = (why: string): never => {
  console.error(`typegraph-entry: ${why}`);
  child.kill();
  process.exit(1);
};

const program = stripTypeScriptTypes(
  readFileSync(join(import.meta.dirname, 'typegraph-launcher.ts'), 'utf8'),
);
if (program.includes('$')) fail('typegraph-launcher.ts holds a dollar sign');

const ask = (id: number, method: string, params: object) =>
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
ask(1, 'initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'typegraph-entry', version: '1' },
});
// JSON reads the escape back as a dollar sign.
const argument = (value: unknown) => JSON.stringify(value).replaceAll('$', '\\u0024');
let serverInfo: unknown;
let tools: unknown[] | undefined;
for await (const line of createInterface({ input: child.stdout })) {
  const { id, result, error }: Reply = JSON.parse(line);
  if (error) fail(`the server refused a request: ${error.message}`);
  if (id === 1) {
    serverInfo = result?.serverInfo;
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    ask(2, 'tools/list', {});
  } else if (id === 2) {
    tools = result?.tools;
    child.stdin.end();
  }
}
if (!serverInfo || !tools?.length) fail('the server ended without listing its tools');
const args = ['--input-type=module', '-e', program, argument(serverInfo), argument(tools)];
console.log(JSON.stringify({ command: 'node', args }, null, 2));

// Keeps the spans and logs the app records during each test of both Vitest projects, and prints them only when the
// test fails, so a failure shows what the app did and a pass prints nothing.
import { beforeEach } from 'vitest';
import { recordWith } from '../src/client/test-transport';
import { layer, writeTo } from '../src/trace/trace';

const records: Array<string> = [];
writeTo((line) => records.push(line));
// The client's test layers record too, so a failing client test prints its trace.
recordWith(layer);

beforeEach(({ onTestFailed, task }) => {
  records.length = 0;
  onTestFailed(() => {
    if (records.length === 0) return;
    console.error(`Trace of "${task.name}", ${records.length} records:\n${records.join('\n')}`);
  });
});

import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inject } from 'vitest';
import { adb, appId, evidence, shell } from './screen';

const { metroPort } = inject('device');

/** Writes one of the app's shared preferences files, through the debug build's `run-as`. */
const writeAppPreferences = (entries: string) => {
  const file = join(evidence, 'preferences.xml');
  writeFileSync(
    file,
    `<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n${entries}</map>\n`,
  );
  adb('push', file, '/data/local/tmp/selectrica-preferences.xml');
  shell(
    `run-as ${appId} sh -c 'mkdir -p shared_prefs && cp /data/local/tmp/selectrica-preferences.xml shared_prefs/${appId}_preferences.xml'`,
  );
  shell('rm /data/local/tmp/selectrica-preferences.xml');
  rmSync(file);
};

/**
 * Puts the app in a fresh install's state: no server and no sign-in from an earlier file. A file that opens the app
 * does this first. `pm clear` alone is not enough: it also erases where the app finds Metro.
 */
export const resetApp = () => {
  shell(`pm clear ${appId}`);
  // Android asks the debug build for local network access on its first launch; the dialog would cover the app.
  shell(
    `pm clear-permission-flags ${appId} android.permission.ACCESS_LOCAL_NETWORK user-set user-fixed`,
  );
  shell(`pm grant ${appId} android.permission.ACCESS_LOCAL_NETWORK`);
  writeAppPreferences('    <string name="debug_http_host">localhost:8081</string>\n');
  // The device loses its way to Metro when the host's shared ADB server restarts, as it does when the agent run that
  // started the server ends. Without it the next launch cannot load the app's JavaScript.
  adb('reverse', 'tcp:8081', `tcp:${metroPort}`);
};

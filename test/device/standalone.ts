// The standalone Android loop already owns its target and evidence directory.
import { attempt } from './maestro-driver.ts';

const [serial, appId, flow, directory, since, timeout, number] = process.argv.slice(2);
attempt({
  serial,
  appId,
  flow,
  directory,
  since,
  timeout,
  pass: process.env.ANDROID_TEST_PASS || 'default',
  retryAllowed: number === '1',
}).then(({ outcome, message }) => {
  if (message) console.error(`android-test: ${message}`);
  console.log(outcome);
});

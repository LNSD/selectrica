// The words of the states, apart from their symbols and colours, so that a text with no screen can say the same.

/** How a step of a check stands. */
export const stepWord = {
  waiting: 'Waiting',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  'not-run': 'Not run',
  'not-encrypted': 'Not encrypted',
  accepted: 'Accepted',
  ended: 'Ended',
} as const;

/** The state of the connection. */
export const connectionTitle = {
  connected: 'Connected',
  'signed-out': 'Signed out',
  'phone-offline': 'Phone offline',
  'server-unreachable': 'Server unreachable',
  'server-problem': 'Server problem',
  'sign-in-not-checked': 'Sign-in not checked',
  'not-checked': 'Not checked yet',
  checking: 'Checking…',
} as const;

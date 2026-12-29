// The words of Settings and of its row in the full menu, in one place so a later change can revise them at once.

export const settingsTitle = 'Settings';
/** Each group's title. */
export const groupTitles = {
  account: 'Account',
  connection: 'Connection',
  app: 'This app',
} as const;
export const versionText = (version: string) => `Version ${version}`;

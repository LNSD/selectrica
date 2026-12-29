import type { Mode } from '../../design/palette';
import type { ModePreference } from '../../design/theme';

// Every text of Appearance and of its row on Settings, in one place.

export const appearanceTitle = 'Appearance';
export const modeTitle = 'Mode';
export const modeNames: Readonly<Record<ModePreference, string>> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

/** What the choice does now, `shown` being the mode on the screen: with System, the phone's. */
export const modeLine = (preference: ModePreference, shown: Mode) => {
  if (preference === 'system')
    return `Follows your phone, which is ${shown === 'D' ? 'dark' : 'light'} now.`;
  return `Always ${preference}, whatever your phone is set to.`;
};

export const resetLabel = 'Reset';
export const resetModeName = 'Reset mode';
export const resetAllLabel = 'Reset appearance';
export const resetDoneText = 'Appearance reset';
export const nothingChangedText = 'Everything here is as the app came.';
export const notKeptText = "This phone couldn't save your choice. It lasts until the app closes.";

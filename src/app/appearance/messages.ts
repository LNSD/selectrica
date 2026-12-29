import type { Mode, ThemeName } from '../../design/palette';
import type { BarStyle } from '../../design/places-bar';
import type { ModePreference, ThemePair } from '../../design/theme';

// The texts of Appearance and of its row on Settings, in one place. The theme picker itself has the words that tell its
// two columns apart.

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

export const themeTitle = 'Theme';
/** What people read for each theme. Selectric is named after the red of the brand. */
export const themeNames: Readonly<Record<ThemeName, string>> = {
  selectric: 'Selectric',
  violet: 'Heather',
  teal: 'Lagoon',
  terracotta: 'Clay',
};
export const themeLine =
  'Pick a light side and a dark side, from the same theme or not. Tap a name to use that theme for both.';

/** The choice in a few words, for the row that opens Appearance: the mode, then each theme it can show. */
export const appearanceSummary = (preference: ModePreference, { light, dark }: ThemePair) => {
  const shown = { system: [light, dark], light: [light], dark: [dark] }[preference];
  const themes = [...new Set(shown)].map((theme) => themeNames[theme]).join(' and ');
  return `${modeNames[preference]} · ${themes}`;
};

export const barTitle = 'Navigation';
export const barNames: Readonly<Record<BarStyle, string>> = {
  floating: 'Floating',
  material: 'Material',
};
export const barLines: Readonly<Record<BarStyle, string>> = {
  floating: 'A bar that floats over the page',
  material: 'The standard Android bar, edge to edge',
};
/** The page itself has no bar, so the change is out of sight. */
export const barNote =
  'Both hold the same places, in the same order. You see the change when you go back.';

export const resetLabel = 'Reset';
export const resetModeName = 'Reset mode';
export const resetThemeName = 'Reset theme';
export const resetBarName = 'Reset navigation';
export const resetAllLabel = 'Reset appearance';
export const resetDoneText = 'Appearance reset';
export const nothingChangedText = 'Everything here is as the app came.';
export const notKeptText = "This phone couldn't save your choice. It lasts until the app closes.";

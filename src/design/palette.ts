// The colour of every theme-role member in each theme and mode, as adr-016 decision 1 sets it, with the surfaces each
// member is drawn on so its contrast can be checked. L light, D dark. No screen picks a colour of its own.

export type Mode = 'L' | 'D';

/** The surfaces every other member is measured on, so none has a target of its own (adr-016 decision 3). */
export const surfaceNames = ['background', 'raised', 'field', 'pressed', 'selected'] as const;

export type Surface = (typeof surfaceNames)[number];

type ByMode = { readonly [M in Mode]: string };

type SurfaceColors = { readonly [S in Surface]: ByMode };

const selectricSurfaces = {
  // The launch screen repeats these two in app.json, so a start does not flash another colour: change both together.
  background: { L: '#ffffff', D: '#101013' },
  raised: { L: '#ffffff', D: '#212124' },
  field: { L: '#ffffff', D: '#17171a' },
  pressed: { L: '#f4f4f5', D: '#2a2a2d' },
  selected: { L: '#eeeef0', D: '#2f2f33' },
} as const satisfies SurfaceColors;

// In every theme, text disabled takes the value of text secondary, so a disabled label stays readable (adr-016
// decision 9).
const selectricSecondary: ByMode = { L: '#64636e', D: '#9f9fa9' };

/** Today's neutral palette with the brand red, and the default. */
const selectric = {
  ...selectricSurfaces,
  scrim: { L: '#0000002e', D: '#0000008c' },
  textPrimary: { L: '#09090b', D: '#fafafa' },
  textSecondary: selectricSecondary,
  textDisabled: selectricSecondary,
  separator: { L: '#e4e4e7', D: '#ffffff0f' },
  controlOutline: { L: '#89898b', D: '#79797a' },
  primaryFill: { L: '#18181b', D: '#e4e4e7' },
  primaryPressed: { L: '#161618', D: '#e7e7e9' },
  primaryLabel: { L: '#fafafa', D: '#18181b' },
  // The theme's own colour, here the selectrica red: the selected row's check and the mark in the pictures of a theme,
  // nothing else (adr-016 decision 4).
  accent: { L: '#f43c29', D: '#f43c29' },
  working: { L: '#0074c9', D: '#0f92f7' },
  idle: { L: '#1c882d', D: '#4aa651' },
  failed: { L: '#e40014', D: '#ff6568' },
  // Leaving, as "Sign out" does. It is text, so its light value is darker than `failed`, which misses the text target on
  // the pressed fill.
  exit: { L: '#d90013', D: '#ff6568' },
  warning: { L: '#ad8200', D: '#c99500' },
  offline: { L: '#64636e', D: '#9f9fa9' },
  // A merged pull request, and nothing else.
  merged: { L: '#8250df', D: '#a371f7' },
} as const satisfies { readonly [member: string]: ByMode };

export type Member = keyof typeof selectric;

type Palette = { readonly [M in Member]: ByMode };

/**
 * A theme tinted with one strong colour, which is its accent and its primary fill (adr-016 decision 4). What tells a
 * state keeps Selectric's colours, so it reads the same in every theme. Only the light warning is darker: Selectric's
 * misses its target on a tinted selected fill.
 */
const tinted = ({
  surfaces,
  text,
  secondary,
  separator,
  outline,
  accent,
  accentPressed,
  onAccent,
}: {
  readonly surfaces: SurfaceColors;
  readonly text: ByMode;
  readonly secondary: ByMode;
  readonly separator: ByMode;
  readonly outline: ByMode;
  readonly accent: ByMode;
  readonly accentPressed: ByMode;
  readonly onAccent: ByMode;
}): Palette => ({
  ...selectric,
  ...surfaces,
  textPrimary: text,
  textSecondary: secondary,
  textDisabled: secondary,
  separator,
  controlOutline: outline,
  primaryFill: accent,
  primaryPressed: accentPressed,
  primaryLabel: onAccent,
  accent,
  warning: { L: '#a37a00', D: selectric.warning.D },
});

/** The themes, in the order they are offered. The phone keeps these keys, so a key outlives the name people read. */
const themes = {
  selectric,
  violet: tinted({
    surfaces: {
      background: { L: '#faf9fd', D: '#121019' },
      raised: { L: '#ffffff', D: '#1e1b2a' },
      field: { L: '#ffffff', D: '#181522' },
      pressed: { L: '#f1eefa', D: '#282438' },
      selected: { L: '#e9e4f7', D: '#2f2a44' },
    },
    text: { L: '#17132b', D: '#f4f2fb' },
    secondary: { L: '#5f5a75', D: '#a39eb8' },
    separator: { L: '#e2ddf0', D: '#2a2639' },
    outline: { L: '#827c99', D: '#7f7a96' },
    accent: { L: '#5a3fd0', D: '#b3a2ff' },
    accentPressed: { L: '#4f36bd', D: '#bfb1ff' },
    onAccent: { L: '#ffffff', D: '#1a1238' },
  }),
  teal: tinted({
    surfaces: {
      background: { L: '#f6fbfb', D: '#0b1516' },
      raised: { L: '#ffffff', D: '#162426' },
      field: { L: '#ffffff', D: '#101c1e' },
      pressed: { L: '#e9f4f4', D: '#1e3033' },
      selected: { L: '#dceeef', D: '#24393c' },
    },
    text: { L: '#0c1f21', D: '#eff8f8' },
    secondary: { L: '#4b6467', D: '#93abae' },
    separator: { L: '#d5e6e7', D: '#203235' },
    outline: { L: '#6f8689', D: '#71898c' },
    accent: { L: '#0b6f78', D: '#6fd3dc' },
    accentPressed: { L: '#09616a', D: '#85dbe3' },
    onAccent: { L: '#ffffff', D: '#06292d' },
  }),
  terracotta: tinted({
    surfaces: {
      background: { L: '#fdf9f6', D: '#17110e' },
      raised: { L: '#ffffff', D: '#261d18' },
      field: { L: '#ffffff', D: '#1e1612' },
      pressed: { L: '#f8efe9', D: '#31261f' },
      selected: { L: '#f3e5dc', D: '#3a2d25' },
    },
    text: { L: '#24160f', D: '#faf3ee' },
    secondary: { L: '#6b5a50', D: '#b5a399' },
    separator: { L: '#ecdfd6', D: '#33271f' },
    outline: { L: '#8a796e', D: '#8a786d' },
    accent: { L: '#a8481f', D: '#f0a27c' },
    accentPressed: { L: '#963e19', D: '#f3b190' },
    onAccent: { L: '#ffffff', D: '#2e1408' },
  }),
} as const satisfies { readonly [theme: string]: Palette };

export type ThemeName = keyof typeof themes;

export const themeNames = Object.keys(themes) as ReadonlyArray<ThemeName>;

export type Colors = { readonly [K in Member]: string };

/** Every member's value in one mode of a theme. */
export const colorsOf = (theme: ThemeName, mode: Mode): Colors =>
  Object.fromEntries(
    Object.entries(themes[theme]).map(([name, byMode]) => [name, byMode[mode]]),
  ) as Colors;

/** What a member is drawn as, which sets its contrast target (adr-016 decision 3). */
export type Use = 'text' | 'large-text' | 'non-text';

/**
 * Each member drawn over a surface with a contrast target, and the surfaces it can be drawn on: adr-016 decision 1's
 * set of surfaces it is measured on. Status colours mark icons and outlines, never text (adr-016 decision 3), so they are
 * non-text. A member that is neither a surface, nor here, nor in `exempt` fails the palette test.
 */
export const shownOn = [
  { member: 'textPrimary', use: 'text', on: surfaceNames },
  { member: 'textSecondary', use: 'text', on: surfaceNames },
  { member: 'textDisabled', use: 'text', on: surfaceNames },
  { member: 'exit', use: 'text', on: ['background', 'raised', 'pressed'] },
  { member: 'controlOutline', use: 'non-text', on: surfaceNames },
  { member: 'primaryFill', use: 'non-text', on: ['background', 'raised', 'selected'] },
  { member: 'primaryPressed', use: 'non-text', on: ['background', 'raised'] },
  { member: 'primaryLabel', use: 'text', on: ['primaryFill', 'primaryPressed'] },
  { member: 'accent', use: 'non-text', on: ['background', 'selected', 'pressed'] },
  { member: 'working', use: 'non-text', on: surfaceNames },
  { member: 'idle', use: 'non-text', on: surfaceNames },
  { member: 'failed', use: 'non-text', on: surfaceNames },
  { member: 'warning', use: 'non-text', on: surfaceNames },
  { member: 'offline', use: 'non-text', on: surfaceNames },
  { member: 'merged', use: 'non-text', on: surfaceNames },
] as const satisfies ReadonlyArray<{
  readonly member: Member;
  readonly use: Use;
  readonly on: ReadonlyArray<Surface | Member>;
}>;

/** The members with no contrast target, each with its reason (adr-016 decision 3). */
export const exempt: { readonly [M in Member]?: string } = {
  separator: 'Decorative: it marks a boundary, not a state, and carries no meaning',
  scrim: 'Dims the content beneath it and marks nothing',
};

/** The members held to a text target, the only ones `Text` draws in (adr-016 decision 3). */
export type TextColor = Extract<
  (typeof shownOn)[number],
  { readonly use: 'text' | 'large-text' }
>['member'];

/** The minimum ratio for a use, WCAG AA (adr-016 decision 3). */
export const target = (use: Use): number => {
  switch (use) {
    case 'text':
      return 4.5;
    case 'large-text':
    case 'non-text':
      return 3;
  }
};

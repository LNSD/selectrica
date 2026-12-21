// The colour of every theme-role member in each mode, as adr-016 decision 1 sets it, with the surfaces each member is
// drawn on so its contrast can be checked (adr-016 decision 1). L light, LH light with increased contrast, D dark, DH dark
// with increased contrast. No screen picks a colour of its own.

export type Mode = 'L' | 'LH' | 'D' | 'DH';

/** The surfaces every other member is measured on, so none has a target of its own (adr-016 decision 3). */
export const surfaceNames = ['background', 'raised', 'field', 'pressed', 'selected'] as const;

export type Surface = (typeof surfaceNames)[number];

type ByMode = { readonly [M in Mode]: string };

const same = (light: string, dark: string): ByMode => ({ L: light, LH: light, D: dark, DH: dark });

const surfaces = {
  background: same('#ffffff', '#101013'),
  raised: same('#ffffff', '#212124'),
  field: same('#ffffff', '#17171a'),
  pressed: same('#f4f4f5', '#2a2a2d'),
  selected: same('#eeeef0', '#2f2f33'),
} as const satisfies { readonly [S in Surface]: ByMode };

// Text disabled takes the value of text secondary, so a disabled label stays readable (adr-016 decision 9).
const textSecondary: ByMode = { L: '#64636e', LH: '#4f4e57', D: '#9f9fa9', DH: '#bcbcc3' };

const members = {
  ...surfaces,
  scrim: same('#0000002e', '#0000008c'),
  textPrimary: same('#09090b', '#fafafa'),
  textSecondary,
  textDisabled: textSecondary,
  separator: same('#e4e4e7', '#ffffff0f'),
  controlOutline: { L: '#89898b', LH: '#6b6b6d', D: '#79797a', DH: '#979798' },
  primaryFill: same('#18181b', '#e4e4e7'),
  primaryPressed: same('#161618', '#e7e7e9'),
  primaryLabel: same('#fafafa', '#18181b'),
  // The selectrica red: the brand mark and the selected row's check, nothing else (adr-016 decision 4).
  accent: { L: '#f43c29', LH: '#cb3222', D: '#f43c29', DH: '#f7695a' },
  focus: { L: '#71717b', LH: '#6b6b75', D: '#9f9fa9', DH: '#9f9fa9' },
  working: { L: '#0074c9', LH: '#006ebf', D: '#0f92f7', DH: '#229bf8' },
  idle: { L: '#1c882d', LH: '#1a7d29', D: '#4aa651', DH: '#4fa956' },
  failed: { L: '#e40014', LH: '#db0013', D: '#ff6568', DH: '#ff6568' },
  warning: { L: '#ad8200', LH: '#8a6700', D: '#c99500', DH: '#c99500' },
  offline: { L: '#64636e', LH: '#64636e', D: '#9f9fa9', DH: '#9f9fa9' },
} as const satisfies { readonly [member: string]: ByMode };

export type Member = keyof typeof members;

export type Colors = { readonly [K in Member]: string };

/** Every member's value in one mode. */
export const colorsOf = (mode: Mode): Colors =>
  Object.fromEntries(
    Object.entries(members).map(([name, byMode]) => [name, byMode[mode]]),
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
  { member: 'controlOutline', use: 'non-text', on: surfaceNames },
  { member: 'primaryFill', use: 'non-text', on: ['background', 'raised'] },
  { member: 'primaryPressed', use: 'non-text', on: ['background', 'raised'] },
  { member: 'primaryLabel', use: 'large-text', on: ['primaryFill', 'primaryPressed'] },
  { member: 'accent', use: 'non-text', on: ['selected', 'pressed'] },
  { member: 'focus', use: 'non-text', on: surfaceNames },
  { member: 'working', use: 'non-text', on: surfaceNames },
  { member: 'idle', use: 'non-text', on: surfaceNames },
  { member: 'failed', use: 'non-text', on: surfaceNames },
  { member: 'warning', use: 'non-text', on: surfaceNames },
  { member: 'offline', use: 'non-text', on: surfaceNames },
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

/** The minimum ratio for a use: WCAG AA by default, and AAA text with non-text raised to 4.5 under HC (adr-016 decision 3). */
export const target = (use: Use, mode: Mode): number => {
  const high = mode === 'LH' || mode === 'DH';
  switch (use) {
    case 'text':
      return high ? 7 : 4.5;
    case 'large-text':
    case 'non-text':
      return high ? 4.5 : 3;
  }
};

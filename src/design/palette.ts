// The colour of every theme-role member in each mode, as adr-016 decision 1 sets it, with the surfaces each member is
// drawn on so its contrast can be checked (adr-016 decision 1). L light, D dark. No screen picks a colour of its own.

export type Mode = 'L' | 'D';

/** The surfaces every other member is measured on, so none has a target of its own (adr-016 decision 3). */
export const surfaceNames = ['background', 'raised', 'field', 'pressed', 'selected'] as const;

export type Surface = (typeof surfaceNames)[number];

type ByMode = { readonly [M in Mode]: string };

const surfaces = {
  // The launch screen repeats these two in app.json, so a start does not flash another colour: change both together.
  background: { L: '#ffffff', D: '#101013' },
  raised: { L: '#ffffff', D: '#212124' },
  field: { L: '#ffffff', D: '#17171a' },
  pressed: { L: '#f4f4f5', D: '#2a2a2d' },
  selected: { L: '#eeeef0', D: '#2f2f33' },
} as const satisfies { readonly [S in Surface]: ByMode };

// Text disabled takes the value of text secondary, so a disabled label stays readable (adr-016 decision 9).
const textSecondary: ByMode = { L: '#64636e', D: '#9f9fa9' };

const members = {
  ...surfaces,
  scrim: { L: '#0000002e', D: '#0000008c' },
  textPrimary: { L: '#09090b', D: '#fafafa' },
  textSecondary,
  textDisabled: textSecondary,
  separator: { L: '#e4e4e7', D: '#ffffff0f' },
  controlOutline: { L: '#89898b', D: '#79797a' },
  primaryFill: { L: '#18181b', D: '#e4e4e7' },
  primaryPressed: { L: '#161618', D: '#e7e7e9' },
  primaryLabel: { L: '#fafafa', D: '#18181b' },
  // The selectrica red: the brand mark, the selected row's check and the mark in the small phones of the mode cards,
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
  { member: 'exit', use: 'text', on: ['background', 'raised', 'pressed'] },
  { member: 'controlOutline', use: 'non-text', on: surfaceNames },
  { member: 'primaryFill', use: 'non-text', on: ['background', 'raised'] },
  { member: 'primaryPressed', use: 'non-text', on: ['background', 'raised'] },
  { member: 'primaryLabel', use: 'text', on: ['primaryFill', 'primaryPressed'] },
  { member: 'accent', use: 'non-text', on: ['background', 'selected', 'pressed'] },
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

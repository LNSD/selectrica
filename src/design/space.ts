// One spacing scale on a 4-point base (adr-016 decision 5). Every padding, gap and margin is one of these steps.

export const space = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  6: 24,
  8: 32,
  12: 48,
} as const;

/**
 * Corner radii: an avatar's tile, then buttons, fields and messages, then the prompt sheet, then what floats over a screen:
 * the full menu and the bar. Rows have none.
 */
export const radius = { tile: 8, control: 12, sheet: 16, menu: 28, bar: 30 } as const;

/** The smallest touch target on both platforms, beyond iOS's 44 and meeting Android's 48 (adr-016 decision 5). */
export const minimumTarget = 48;

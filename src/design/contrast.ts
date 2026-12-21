// The contrast ratio of WCAG 2.2, over sRGB hex colours. A translucent colour (`#rrggbbaa`) is measured over the
// surface beneath it, as adr-015 decision 1 measures the scrim and the dark separator.

type Rgb = readonly [number, number, number];

const channels = (hex: string): { readonly rgb: Rgb; readonly alpha: number } => {
  const value = hex.replace('#', '');
  const byte = (at: number) => Number.parseInt(value.slice(at, at + 2), 16);
  return {
    rgb: [byte(0), byte(2), byte(4)],
    alpha: value.length === 8 ? byte(6) / 255 : 1,
  };
};

const over = (top: string, beneath: Rgb): Rgb => {
  const { rgb, alpha } = channels(top);
  return [0, 1, 2].map((i) => rgb[i] * alpha + beneath[i] * (1 - alpha)) as unknown as Rgb;
};

const luminance = ([r, g, b]: Rgb) => {
  const linear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

/** The contrast ratio of `fore` drawn on an opaque `back`, from 1 to 21. */
export const contrast = (fore: string, back: string): number => {
  const ground = channels(back).rgb;
  const a = luminance(over(fore, ground));
  const b = luminance(ground);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

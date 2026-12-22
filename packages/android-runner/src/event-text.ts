type Event = Record<string, unknown>;

export const pairs = (fields: Event) =>
  Object.entries(fields)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ');

// The log holds the full record. A line here leaves out what is the same on every line or only links spans.
const HIDDEN = [
  'level',
  'host',
  'start',
  'pid',
  'protocol',
  'trace',
  'span',
  'parent',
  'metrics',
  'capacity',
];

/** One event as a line for people. */
export function describe({ at, type, source, name, message, ...rest }: Event) {
  const fields = Object.fromEntries(
    Object.entries(rest)
      .filter(([key]) => !HIDDEN.includes(key))
      .map(([key, value]) => [key, key === 'revision' ? String(value).slice(0, 12) : value]),
  );
  return `${String(at)} ${String(source)} ${type === 'span' ? `[${String(name)}]` : String(message)} ${pairs(fields)}`;
}

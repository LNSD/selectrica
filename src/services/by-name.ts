/** By name as a person reads it, then by ID, so two of one name keep their places. */
export const byName =
  <A>(name: (item: A) => string, id: (item: A) => string) =>
  (a: A, b: A) =>
    name(a).localeCompare(name(b)) || (id(a) < id(b) ? -1 : 1);

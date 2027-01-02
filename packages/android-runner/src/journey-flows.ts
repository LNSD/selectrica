const CATALOGUE_FLOWS = ['catalogue', 'catalogue-lists', 'catalogue-work', 'catalogue-connection'];

/**
 * The Maestro flows in test/android/ a journey is made of, in order. Each gets the journey's time limit for itself,
 * and starts where the one before ended.
 */
export const flowsOf = (journey: string): ReadonlyArray<string> =>
  journey === 'catalogue' ? CATALOGUE_FLOWS : [journey];

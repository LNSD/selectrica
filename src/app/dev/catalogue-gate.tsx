// Development builds have the catalogue, and so does the device-test build that `android-build` bundles with
// EXPO_PUBLIC_CATALOGUE=1 for the `catalogue` journey. Nothing else imports `./catalogue`: a direct import ships it in
// every build. The condition stays inline with the `require`, where the bundler works it out and drops the `require`
// from a store build.
const load = () =>
  __DEV__ || process.env.EXPO_PUBLIC_CATALOGUE === '1'
    ? (require('./catalogue') as typeof import('./catalogue')).default
    : undefined;

/** Whether this build has the catalogue: the navigator registers its screen, and About shows its row, only then. */
export const catalogueIncluded = () => load() !== undefined;

/** The catalogue's screen, for the navigator to register. */
export const Catalogue = () => {
  const Screen = load();
  return Screen === undefined ? null : <Screen />;
};

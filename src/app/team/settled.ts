/** How one of the lists behind a team stands. */
export interface ListNow {
  /** When its copy loaded, undefined while there is none to show. */
  readonly loadedAt: number | undefined;
  /** Whether that is a saved copy rather than the current list. */
  readonly savedCopy: boolean;
  readonly refreshing: boolean;
  /** Whether a newer copy is still to come. */
  readonly isDue: boolean;
}

/** What `settle` reads of a view: whose it is, whether it may be out of date, and every list it is made of. */
interface Shown {
  readonly workspace: string | undefined;
  readonly stale: boolean;
  readonly lists: Readonly<Record<string, ListNow>>;
}

/** What is shown, and when each list that has to catch up had loaded, until it loads again. */
export interface Settled<V extends Shown> {
  readonly shown: V;
  readonly gap: ReadonlyMap<string, number>;
}

/** The lists `which` accepts, by when their copy loaded; one with no copy has nothing to catch up from. */
const loadTimes = ({ lists }: Shown, which: (list: ListNow) => boolean) =>
  new Map(
    Object.entries(lists).flatMap(([name, list]) =>
      list.loadedAt !== undefined && which(list) ? [[name, list.loadedAt] as const] : [],
    ),
  );

/**
 * The lists a gap opens for: a saved copy, and one refreshed on a start or a return. It is every list when all are due at
 * once: a drop too short to show asks for them all, and no live event does.
 */
const opensFor = (view: Shown) => {
  const allDue = Object.values(view.lists).every(
    ({ loadedAt, isDue }) => loadedAt === undefined || isDue,
  );
  return loadTimes(view, ({ savedCopy, refreshing }) => allDue || savedCopy || refreshing);
};

/**
 * What to show once `view` is the latest. After a gap, or on a start from saved copies, the lists load again one by one, and
 * each could move the rows. So what is shown stays until every list that has to catch up has, and then changes once. It is
 * dated once it may be out of date. A list that had no copy, or whose load failed, is not waited for. A live change of a
 * list that is current shows at once.
 */
export const settle = <V extends Shown>(before: Settled<V> | undefined, view: V): Settled<V> => {
  if (before === undefined || before.shown.workspace !== view.workspace)
    return { shown: view, gap: opensFor(view) };

  const notReloaded = [...before.gap].filter(([name, then]) => view.lists[name]?.loadedAt === then);
  // An open gap takes in only what became a saved copy since, so lists that go on changing cannot keep it open.
  const gap =
    before.gap.size === 0
      ? opensFor(view)
      : new Map([...loadTimes(view, ({ savedCopy }) => savedCopy), ...notReloaded]);

  const isWaiting = [...gap.keys()].some((name) => view.lists[name]?.isDue);
  const shown = isWaiting ? { ...before.shown, stale: before.shown.stale || view.stale } : view;
  return { shown, gap };
};

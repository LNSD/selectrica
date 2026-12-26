/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { type ListNow, type Settled, settle } from './settled';

const list = (loadedAt: number | undefined, over: Partial<ListNow> = {}): ListNow => ({
  loadedAt,
  savedCopy: false,
  refreshing: false,
  isDue: false,
  ...over,
});
const view = (agents: ListNow, tasks: ListNow, computers: ListNow) => ({
  workspace: 'a',
  stale: [agents, tasks, computers].some(({ savedCopy }) => savedCopy),
  lists: { agents, tasks, computers },
});
type View = ReturnType<typeof view>;

/** What is shown after each of `views` in turn, by the index of the view it came from, and whether it is dated. */
const shownAfter = (...views: ReadonlyArray<View>) => {
  let state: Settled<View> | undefined;
  return views.map((next) => {
    state = settle(state, next);
    const { lists, stale } = state.shown;
    const from = views.findIndex((shown) => shown.lists === lists);
    return stale ? `${from} dated` : `${from}`;
  });
};
const none = list(undefined);
const old = list(1);
const due = list(1, { isDue: true });
const saved = list(1, { savedCopy: true });
const savedDue = list(1, { savedCopy: true, isDue: true });
const refreshed = list(1, { refreshing: true, isDue: true });
const fresh = list(2);
const freshDue = list(2, { isDue: true });

describe('what a team shows', () => {
  test('changes once after a gap, and is dated until then', () => {
    const steps = [
      view(saved, saved, saved),
      view(savedDue, savedDue, savedDue),
      view(fresh, savedDue, savedDue),
      view(fresh, fresh, savedDue),
      view(fresh, fresh, fresh),
    ];
    expect(shownAfter(...steps)).toEqual(['0 dated', '0 dated', '0 dated', '0 dated', '4']);
  });

  test('changes once on a start from saved copies, dated only when that takes long', () => {
    const late = list(1, { refreshing: true, isDue: true, savedCopy: true });
    const steps = [
      view(refreshed, refreshed, refreshed),
      view(fresh, refreshed, refreshed),
      view(fresh, fresh, refreshed),
      view(fresh, fresh, late),
      view(fresh, fresh, fresh),
    ];
    expect(shownAfter(...steps)).toEqual(['0', '0', '0', '0 dated', '4']);
  });

  test('changes once when opened on a start after the first of its lists is in', () => {
    const steps = [
      view(fresh, refreshed, refreshed),
      view(fresh, fresh, refreshed),
      view(fresh, fresh, fresh),
    ];
    expect(shownAfter(...steps)).toEqual(['0', '0', '2']);
  });

  test('changes once after a drop too short to be shown, with no date', () => {
    const steps = [
      view(old, old, old),
      view(due, due, due),
      view(fresh, due, due),
      view(fresh, fresh, fresh),
    ];
    expect(shownAfter(...steps)).toEqual(['0', '0', '0', '3']);
  });

  test('is still held when the reloads are asked for only after the connection is back', () => {
    const steps = [view(saved, saved, saved), view(old, old, old), view(fresh, due, due)];
    expect(shownAfter(...steps)).toEqual(['0 dated', '1', '1']);
  });

  test('takes in the lists that go out of date while another already is', () => {
    const steps = [
      view(old, old, saved),
      view(saved, saved, saved),
      view(savedDue, savedDue, fresh),
      view(fresh, savedDue, fresh),
      view(fresh, fresh, fresh),
    ];
    expect(shownAfter(...steps)).toEqual(['0 dated', '1 dated', '1 dated', '1 dated', '4']);
  });

  test('shows a live change at once and with no date after one list failed and recovered', () => {
    const steps = [
      view(old, old, old),
      view(old, old, saved),
      view(old, old, fresh),
      view(due, old, fresh),
      view(fresh, due, fresh),
    ];
    expect(shownAfter(...steps)).toEqual(['0', '1 dated', '2', '3', '4']);
  });

  test('follows the others while one that failed is not tried again', () => {
    const steps = [
      view(saved, saved, saved),
      view(fresh, fresh, savedDue),
      view(fresh, fresh, saved),
      view(freshDue, fresh, saved),
      view(list(3), fresh, saved),
    ];
    expect(shownAfter(...steps)).toEqual(['0 dated', '0 dated', '2 dated', '3 dated', '4 dated']);
  });

  test('waits for no list that had no copy, as when the server refuses it', () => {
    const steps = [view(saved, none, saved), view(fresh, none, fresh), view(freshDue, none, fresh)];
    expect(shownAfter(...steps)).toEqual(['0 dated', '1', '2']);
  });

  test('brings in a list that loads for the first time with the saved ones', () => {
    const steps = [
      view(refreshed, none, refreshed),
      view(refreshed, fresh, refreshed),
      view(fresh, fresh, fresh),
    ];
    expect(shownAfter(...steps)).toEqual(['0', '0', '2']);
  });

  test('follows each list at once without a gap', () => {
    const steps = [view(old, old, old), view(old, due, due), view(old, fresh, due)];
    expect(shownAfter(...steps)).toEqual(['0', '1', '2']);
  });

  test('never holds what another workspace showed', () => {
    const before = settle(undefined, view(savedDue, savedDue, savedDue));
    const other = { ...view(savedDue, savedDue, savedDue), workspace: 'b' };
    expect(settle(before, other).shown).toBe(other);
  });
});

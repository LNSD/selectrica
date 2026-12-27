/**
 * The most the phone keeps of skills' texts, in bytes as stored (adr-014 decision 15). The whole store holds 6 MB, so
 * `total`, over every workspace, leaves two thirds of it to the lists. Android reads a stored value through a window of
 * 2 MB, which `one` stays clear of, and it holds a file of the server's largest size, 1 MiB, with the content beside it.
 */
export const textLimits = { one: 1536 * 1024, total: 2048 * 1024 } as const;

/** What a stored text takes, and when a person last had its skill on screen. */
interface Kept {
  readonly bytes: number;
  readonly openedAt: number;
}

/**
 * Which of the texts kept go to make room for a new one, those opened longest ago first. Undefined when it would take
 * one opened after the new one, as for a page under the one on screen that loads again: the new one is not kept then.
 */
export const roomFor = <K extends Kept>(
  text: Kept,
  kept: ReadonlyArray<K>,
): ReadonlyArray<K> | undefined => {
  const oldestFirst = kept.filter(({ bytes }) => bytes > 0).sort((a, b) => a.openedAt - b.openedAt);
  let total = oldestFirst.reduce((sum, { bytes }) => sum + bytes, text.bytes);
  const going: Array<K> = [];
  for (const one of oldestFirst) {
    if (total <= textLimits.total) break;
    if (one.openedAt > text.openedAt) return undefined;
    going.push(one);
    total -= one.bytes;
  }
  return going;
};

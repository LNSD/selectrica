import type { Computer } from '../../services/computers';

/** How many of `computers` are offline, as the list and Home's line both count them. */
export const offlineCount = (computers: ReadonlyArray<Computer>) =>
  computers.filter(({ online }) => !online).length;

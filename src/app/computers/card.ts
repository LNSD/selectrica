import { Option } from 'effect';
import type { AccountId } from '../../client/account';
import type { ComputerCardProps } from '../../design/computer-card';
import type { Kept } from '../../services/agents';
import { agentsOn, type Computer, shortVersion } from '../../services/computers';
import { agentWord } from '../agents/word';
import {
  agentsNotLoadedText,
  cannotStartText,
  lastSeenText,
  noAgentsText,
  ownText,
  workingText,
} from './messages';

/**
 * What a computer's agents are doing, in one line. With none matched, a list that does not say where each agent runs, as
 * a copy an earlier build saved, cannot tell that there are none.
 */
const agentsLine = (computer: Computer, agents: Option.Option<ReadonlyArray<Kept>>) => {
  if (Option.isNone(agents)) return agentsNotLoadedText;
  const here = agentsOn(computer, agents.value);
  if (here.length === 0)
    return agents.value.some(({ bound, runtime }) => bound && runtime === undefined)
      ? agentsNotLoadedText
      : noAgentsText;
  if (!computer.online) return cannotStartText(here.length);
  return workingText(here.filter((agent) => agentWord(agent) === 'working').length, here.length);
};

/** What a computer's card says, to `account` and on the day of `now`. `agents` is the workspace's list, none while unknown. */
export const cardOf = (
  computer: Computer,
  {
    agents,
    account,
    now,
  }: {
    readonly agents: Option.Option<ReadonlyArray<Kept>>;
    readonly account: AccountId;
    readonly now: number;
  },
): ComputerCardProps => ({
  name: computer.name,
  // The app reads no member names, so another person's computer says nothing of its owner.
  owner: Option.contains(computer.owner, account) ? ownText : undefined,
  state: computer.online ? 'online' : 'offline',
  seen: computer.online
    ? undefined
    : Option.getOrUndefined(Option.map(computer.lastSeen, (at) => lastSeenText(at, now))),
  tools: computer.tools.map(({ id, name, version }) => ({
    id,
    name,
    version: Option.getOrUndefined(Option.map(version, shortVersion)),
  })),
  agents: agentsLine(computer, agents),
});

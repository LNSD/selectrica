import { Option, Result } from 'effect';
import type { AccountId } from '../../client/account';
import type { Failure } from '../../client/failure';
import type { ComputerCardProps } from '../../design/computer-card';
import type { AgentStatus } from '../../design/status';
import type { Copy, Kept } from '../../services/agents';
import { agentsOn, type Computer } from '../../services/computers';
import {
  agentsFailedText,
  agentsNotLoadedText,
  cannotStartText,
  lastSeenText,
  noAgentsText,
  ownText,
  workingText,
} from './messages';

/** The workspace's agents as the phone has them, and how their last load failed. */
export interface AgentsShown {
  readonly copy: Option.Option<Pick<Copy, 'agents'>>;
  readonly failure: Option.Option<Failure>;
}

/**
 * The agents on a computer, or why the phone cannot tell. With none matched, a list that does not say where each agent
 * runs, as a copy an earlier build saved, cannot tell that there are none.
 */
export const agentsHere = (
  computer: Computer,
  { copy, failure }: AgentsShown,
): Result.Result<ReadonlyArray<Kept>, string> => {
  if (Option.isNone(copy))
    return Result.fail(Option.isSome(failure) ? agentsFailedText : agentsNotLoadedText);
  const { agents } = copy.value;
  const here = agentsOn(computer, agents);
  return here.length === 0 && agents.some(({ bound, runtime }) => bound && runtime === undefined)
    ? Result.fail(agentsNotLoadedText)
    : Result.succeed(here);
};

/** What `said` makes of the agents on a computer, or why there are none to tell of. */
const agentsHereLine = (
  computer: Computer,
  agents: AgentsShown,
  said: (here: ReadonlyArray<Kept>) => string,
) =>
  Result.match(agentsHere(computer, agents), {
    onFailure: (why) => why,
    onSuccess: (here) => (here.length === 0 ? noAgentsText : said(here)),
  });

/** What an offline computer holds back, in one line. */
export const heldBackLine = (computer: Computer, agents: AgentsShown) =>
  agentsHereLine(computer, agents, (here) => cannotStartText(here.length));

/** What a computer's agents are doing, in one line. */
const agentsLine = (
  computer: Computer,
  agents: AgentsShown,
  statusOf: (agent: Kept) => AgentStatus,
) =>
  computer.online
    ? agentsHereLine(computer, agents, (here) =>
        workingText(here.filter((agent) => statusOf(agent) === 'working').length, here.length),
      )
    : heldBackLine(computer, agents);

/** Whose computer it is; none for anyone but `account`, as the app reads no member names. */
export const ownerOf = ({ owner }: Computer, account: AccountId) =>
  Option.contains(owner, account) ? ownText : undefined;

/** What a computer's card says, to `account` and on the day of `now`. `agents` is the workspace's list. */
export const cardOf = (
  computer: Computer,
  {
    agents,
    statusOf,
    account,
    now,
  }: {
    readonly agents: AgentsShown;
    /** The status the app shows for an agent. */
    readonly statusOf: (agent: Kept) => AgentStatus;
    readonly account: AccountId;
    readonly now: number;
  },
): Omit<ComputerCardProps, 'onPress'> => ({
  name: computer.name,
  owner: ownerOf(computer, account),
  state: computer.online ? 'online' : 'offline',
  seen: computer.online
    ? undefined
    : Option.getOrUndefined(Option.map(computer.lastSeen, (at) => lastSeenText(at, now))),
  tools: computer.tools.map(({ name }) => name),
  agents: agentsLine(computer, agents, statusOf),
});

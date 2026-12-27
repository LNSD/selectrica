import type { AccountId } from '../../client/account';
import type { AgentId } from '../../client/agents';
import type { Kept } from '../../services/agents';
import {
  currentRoster,
  type KeptMember,
  type KeptSquad,
  type SquadCopy,
  wholeRoster,
} from '../../services/squads';
import type { AgentNow } from '../agents/standing';

/** A member with what the agents' own lists say of it. */
export type MemberNow =
  | {
      readonly kind: 'agent';
      readonly id: AgentId;
      readonly role: string;
      readonly leads: boolean;
      /** Undefined for an agent the Agents list does not have. */
      readonly shown: AgentNow | undefined;
    }
  | { readonly kind: 'person'; readonly id: AccountId; readonly role: string };

/** What the Agents list says of the agents, by ID. */
export interface AgentsNow {
  readonly agents: ReadonlyMap<AgentId, Kept>;
  readonly of: (agent: Kept) => AgentNow;
}

/** The members with the leader first and the rest in the order they joined, whatever any of them is doing. */
export const membersNow = (
  members: ReadonlyArray<KeptMember>,
  leader: AgentId,
  { agents, of }: AgentsNow,
): ReadonlyArray<MemberNow> => {
  const shown = members.map((member): MemberNow => {
    if (member.kind === 'person') return member;
    const agent = agents.get(member.id);
    return {
      ...member,
      leads: member.id === leader,
      shown: agent === undefined ? undefined : of(agent),
    };
  });
  const leads = (member: MemberNow) => member.kind === 'agent' && member.leads;
  return [...shown.filter(leads), ...shown.filter((member) => !leads(member))];
};

/** How many of a squad's agents need a person and how many work, and whether that may be out of date. */
export interface Tally {
  readonly attention: number;
  readonly working: number;
  readonly saved: boolean;
}

/**
 * The tally of a squad; undefined for one whose members were not all read with the list, of which nothing is claimed.
 */
export const tallyOf = (
  squad: KeptSquad,
  copy: Pick<SquadCopy, 'loadedAt'>,
  now: AgentsNow,
): Tally | undefined => {
  const members = wholeRoster(squad, copy);
  if (members === undefined) return undefined;
  const active = membersNow(members, squad.leader, now).flatMap((member) =>
    member.kind === 'agent' && member.shown !== undefined && member.shown.standing.group !== 'idle'
      ? [member.shown]
      : [],
  );
  const attention = active.filter(({ standing }) => standing.group === 'attention').length;
  return {
    attention,
    working: active.length - attention,
    saved: active.some(({ saved }) => saved),
  };
};

/** How many members a squad has: as many as were read with the list, or else as many as the list said. */
export const sizeOf = (squad: KeptSquad, copy: Pick<SquadCopy, 'loadedAt'>) => {
  const roster = currentRoster(squad, copy);
  return roster === undefined ? squad.size : roster.members.length + roster.unreadable;
};

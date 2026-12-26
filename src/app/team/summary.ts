import type { TileState } from '../../design/menu-tile';
import type { Computer } from '../../services/computers';
import { noAgents, unreadableAgentsText } from '../agents/messages';
import type { AgentNow } from '../agents/standing';
import {
  agentsText,
  attentionText,
  computersOfflineText,
  computersOnlineText,
  nothingText,
  workingText,
} from './messages';

/** What the lists of the team hold. A list the phone has no copy of is undefined, and nothing is counted from it. */
export interface Team {
  readonly agents?: {
    readonly all: ReadonlyArray<AgentNow>;
    readonly unreadable: number;
  };
  readonly computers?: {
    readonly all: ReadonlyArray<Computer>;
    readonly unreadable: number;
  };
  /** Whether the agents' tasks are not loaded, one of which may be waiting for a person. */
  readonly awaitsTasks?: boolean;
}

/** The most items each group of the summary lists. */
export const limits = { attention: 3, working: 2, offline: 1 } as const;

/** The three groups of the summary, whole, each in its list's order. */
export const groupsOf = ({ agents, computers }: Team) => {
  const inGroup = (group: 'attention' | 'working') =>
    (agents?.all ?? []).filter(({ standing }) => standing.group === group);
  return {
    attention: inGroup('attention'),
    working: inGroup('working'),
    offline: (computers?.all ?? []).filter(({ online }) => !online),
  };
};

/**
 * The line of the Team tile: the first two that apply, what needs a person first and the totals last. A team with nothing
 * to count says why.
 */
export const teamLine = (team: Team): TileState => {
  if (team.agents === undefined && team.computers === undefined) return 'unknown';
  const { attention, working, offline } = groupsOf(team);
  const agents = team.agents?.all.length ?? 0;
  const online = (team.computers?.all.length ?? 0) - offline.length;
  const [first, second] = [
    { count: attention.length, text: attentionText, mark: 'attention' as const },
    { count: offline.length, text: computersOfflineText, mark: 'offline' as const },
    { count: working.length, text: workingText },
    { count: agents, text: agentsText },
    { count: online, text: computersOnlineText },
  ].filter(({ count }) => count > 0);
  if (first === undefined) {
    if (team.agents === undefined) return 'unknown';
    return { parts: [team.agents.unreadable > 0 ? unreadableAgentsText : noAgents.title] };
  }
  const part = first.text(first.count);
  return {
    parts: second === undefined ? [part] : [part, second.text(second.count)],
    mark: first.mark,
  };
};

/**
 * What the summary says when no agent needs a person and no computer is offline; undefined when one does, or while the
 * agents or their tasks are not loaded. An entry that could not be read may need a person, so nothing is claimed over one.
 */
export const nothingOf = (team: Team) => {
  const { agents, computers } = team;
  const { attention, working, offline } = groupsOf(team);
  if (agents === undefined || team.awaitsTasks) return undefined;
  if (attention.length > 0 || offline.length > 0) return undefined;
  const online = computers?.all.length ?? 0;
  const unsure = agents.unreadable + (computers?.unreadable ?? 0) > 0;
  const parts = [
    ...(working.length === 0 && !unsure ? [nothingText.noneWorking] : []),
    ...(online === 0 ? [] : [computersOnlineText(online)]),
  ];
  return {
    unsure,
    title: unsure
      ? nothingText.unreadable
      : computers === undefined
        ? nothingText.agentsOnly
        : nothingText.title,
    body: parts.length === 0 ? undefined : parts.join(' · '),
  };
};

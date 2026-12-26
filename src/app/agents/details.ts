import type { Access, Kept } from '../../services/agents';
import { accessText, createdText, detailText, limitText } from './messages';
import type { RuntimeNow } from './standing';
import { runtimeText } from './work-messages';

/** The kinds of target `accessWords` has words for. */
const knownKinds = ['workspace', 'member', 'team'];

/**
 * Who may use an agent, in words (upstream `server/internal/handler/agent_permission.go`, read at `1d0a818`). A mode or
 * kind of target the app does not know, or a list of targets it could not read whole, is unknown: a narrower word could
 * make the agent look less widely shared than it is (adr-018 decision 3).
 */
export const accessWords = ({ mode, targets }: Access): string => {
  if (targets === undefined) return accessText.unknown;
  if (mode === 'private') return accessText.owner;
  if (mode !== 'public_to') return accessText.unknown;
  if (targets.some((kind) => !knownKinds.includes(kind))) return accessText.unknown;
  if (targets.includes('workspace')) return accessText.workspace;
  const members = targets.includes('member');
  const teams = targets.includes('team');
  if (members && teams) return accessText.membersAndTeams;
  if (members) return accessText.members;
  return teams ? accessText.teams : accessText.owner;
};

/** A level as the server sends it, such as `high`, as a word of the screen. */
const asWord = (value: string) => value.slice(0, 1).toLocaleUpperCase() + value.slice(1);

/** What an agent is set up with; a model or an effort the server did not give, or gave as empty, is absent. */
export const setupOf = ({ model = '', thinking = '' }: Kept) => ({
  model: model.trim() || undefined,
  effort: asWord(thinking.trim()) || undefined,
});

interface Fact {
  readonly label: string;
  readonly value: string;
  /** Whether the value starts with a tool's name, which takes the tool's mark. */
  readonly namesTool?: boolean;
}

/**
 * The facts of an agent's About, in the order it shows them; one the server did not give is left out, as is a runtime this
 * person may not see and an `owner` whose name is not known. `saved` is whether the runtime's state may be out of date.
 */
export const factsOf = (
  { access, created, limit = 0 }: Kept,
  owner: string | undefined,
  runtime: RuntimeNow | undefined,
  saved: boolean,
): ReadonlyArray<Fact> => {
  const createdAt = new Date(created ?? '');
  return [
    ...(owner === undefined ? [] : [{ label: detailText.owner, value: owner }]),
    ...(runtime?.seen === undefined
      ? []
      : [
          {
            label: detailText.runtime,
            value: runtimeText(runtime.seen.tool, runtime.seen.computer, runtime.state, saved),
            namesTool: true,
          },
        ]),
    ...(access === undefined ? [] : [{ label: detailText.access, value: accessWords(access) }]),
    ...(limit < 1 ? [] : [{ label: detailText.atOnce, value: limitText(limit) }]),
    ...(Number.isNaN(createdAt.getTime())
      ? []
      : [{ label: detailText.created, value: createdText(createdAt) }]),
  ];
};

/** How much of a text shows before "Show all". */
const firstLines = 3;
const firstCharacters = 120;
/** How much of a longer text is given to those lines, more than they hold. */
const drawnCharacters = 1_000;

/**
 * The start of a long text and how many lines of it show; none for a text short enough to show whole. The start alone
 * is drawn, since a text can be too long to lay out quickly.
 */
export const startOf = (text: string) =>
  text.length > firstCharacters || text.split('\n', firstLines + 1).length > firstLines
    ? { text: text.slice(0, drawnCharacters), lines: firstLines }
    : undefined;

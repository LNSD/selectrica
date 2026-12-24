import type { Access, Kept } from '../../services/agents';
import { accessText, createdText, detailText } from './messages';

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

const orNotSet = (value: string) => (value.trim() === '' ? detailText.notSet : value);

/** A level as the server sends it, such as `high`, as a word of the screen. */
const asWord = (value: string) => value.slice(0, 1).toLocaleUpperCase() + value.slice(1);

/** An agent's properties in the order the detail shows them; one the server did not give is left out. */
export const propertiesOf = ({ model, thinking, access, created }: Kept) => {
  const createdAt = new Date(created ?? '');
  return [
    ...(model === undefined ? [] : [{ label: detailText.model, value: orNotSet(model) }]),
    ...(thinking === undefined
      ? []
      : [{ label: detailText.thinking, value: asWord(orNotSet(thinking)) }]),
    ...(access === undefined ? [] : [{ label: detailText.access, value: accessWords(access) }]),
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

import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option, Result } from 'effect';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Chip, Chips } from '../../design/chip';
import { EntryRows } from '../../design/entry-rows';
import { FileRow } from '../../design/file-row';
import { TextAction } from '../../design/link';
import { MarkdownBlock } from '../../design/markdown';
import { type Block, blocksOf, withoutFrontMatter } from '../../design/markdown-blocks';
import { SkillHeading } from '../../design/skill-heading';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { SkillText } from '../../services/skill-texts';
import type { SkillUse } from '../../services/skills';
import { AgentAvatar } from '../agents/avatar';
import { SavedCopyLine, shownList } from '../agents/saved-copy';
import { Section, SectionTitle } from '../agents/section';
import { AgentsNotice } from '../computers/agents-notice';
import { useWorkspaceAgents, type WorkspaceAgents } from '../computers/view';
import { NothingYet } from '../launch-screen';
import { unreadableItemText } from '../request-state/messages';
import { ScreenList } from '../screen-scroll';
import { SignedIn } from '../signed-in';
import {
  contentTexts,
  detailText,
  editedText,
  headingLine,
  importedText,
  noContentText,
  notUsedText,
  showAllAgentsText,
  skillGoneText,
  turnedOffText,
  versionText,
} from './messages';
import { type ListedSkill, OneSkill, SkillGone } from './one-skill';
import { shownText, TextState, useFileLinks, useOpenedSkill } from './opened';
import { usageOf } from './usage';

/**
 * One skill, to read only (prd-007, "Read what the skills are for"). What the loaded lists say of it shows with no
 * request and no wait, online or offline. Its content, files and version come under and beside that, from the phone or
 * once the server answers, and all of it follows changes while it is open.
 */
export default function SkillDetail({ route }: StaticScreenProps<{ readonly skill: string }>) {
  return (
    <SignedIn>
      {({ notice, now }) => (
        <OneSkill skill={route.params.skill} notice={notice}>
          {(listed) => <Detail {...listed} notice={notice} now={now} />}
        </OneSkill>
      )}
    </SignedIn>
  );
}

/** What is under the head of the page, each drawn by itself. */
type Row =
  | { readonly kind: 'title'; readonly title: string; readonly aside?: number }
  | {
      readonly kind: 'file';
      readonly path: string;
      readonly first: boolean;
      readonly last: boolean;
    }
  | { readonly kind: 'divider' }
  | { readonly kind: 'note'; readonly text: string }
  | { readonly kind: 'state' }
  | { readonly kind: 'block'; readonly block: Block };

/**
 * The files, then the content, which is last because it can be long. A text with a heading of its own follows a divider;
 * any other takes the title, so that there is a heading to go to.
 */
const rowsOf = (text: SkillText | undefined): ReadonlyArray<Row> => {
  const content: Row = { kind: 'title', title: detailText.content };
  if (text === undefined) return [content, { kind: 'state' }];
  const { files, unreadable } = text;
  const count = files.length + unreadable;
  const blocks = blocksOf(withoutFrontMatter(text.content));
  return [
    ...(count === 0 ? [] : [{ kind: 'title', title: detailText.files, aside: count } as const]),
    ...files.map(
      ({ path }, index): Row => ({
        kind: 'file',
        path,
        first: index === 0,
        last: index === files.length - 1,
      }),
    ),
    ...Array.from({ length: unreadable }, (): Row => ({ kind: 'note', text: unreadableItemText })),
    blocks.some(({ kind }) => kind === 'heading') ? { kind: 'divider' } : content,
    { kind: 'state' },
    ...blocks.map((block): Row => ({ kind: 'block', block })),
    ...(blocks.length === 0 ? [{ kind: 'note', text: noContentText } as const] : []),
  ];
};

const Detail = ({
  skill,
  list,
  place,
  loadedAt,
  notice,
  now,
}: ListedSkill & { readonly notice: ReactNode; readonly now: number }) => {
  const navigation = useNavigation();
  const agents = useWorkspaceAgents(place.workspace);
  const opened = useOpenedSkill(place, skill.id);
  const text = opened === undefined ? undefined : Option.getOrUndefined(opened.text);
  const rows = useMemo(() => rowsOf(text), [text]);
  const openFile = useCallback(
    (file: string) => navigation.navigate('SkillFile', { skill: skill.id, file }),
    [navigation, skill.id],
  );
  const links = useFileLinks(text, undefined, openFile);
  const drawRow = useCallback(
    (row: Row) => {
      switch (row.kind) {
        case 'title':
          return (
            <View style={styles.title}>
              <SectionTitle title={row.title} aside={row.aside} />
            </View>
          );
        case 'divider':
          return (
            <View testID="content divider" style={styles.title}>
              <MarkdownBlock block={{ kind: 'rule' }} links={links} />
            </View>
          );
        case 'file':
          return <FileRow {...row} onPress={() => openFile(row.path)} />;
        case 'note':
          return (
            <Text color="textSecondary" style={styles.note}>
              {row.text}
            </Text>
          );
        case 'state':
          return <TextState opened={opened} isShown={text !== undefined} texts={contentTexts} />;
        case 'block':
          return <MarkdownBlock block={row.block} links={links} />;
      }
    },
    [opened, text, links, openFile],
  );
  if (opened?.isGone) return <SkillGone title={skillGoneText} notice={notice} />;
  if (agents.ready === undefined) return <NothingYet />;

  const usage = usageOf(skill, loadedAt, agents);
  const updated = Date.parse(skill.updated ?? '');
  const imported = importedText(skill.origin);
  const version = opened === undefined ? undefined : Option.getOrUndefined(opened.version);
  const description = skill.description?.trim() ?? '';
  const top = (
    <>
      {notice}
      <SkillHeading
        name={skill.name}
        line={headingLine(
          Result.match(usage, { onFailure: () => undefined, onSuccess: ({ on }) => on.length }),
          text === undefined ? undefined : text.files.length + text.unreadable,
        )}
      />
      <SavedCopyLine
        lists={[...shownList(list), ...shownList(agents), ...shownText(opened, list)]}
        now={now}
      />
      {Number.isNaN(updated) && imported === undefined && version === undefined ? null : (
        <Chips>
          {Number.isNaN(updated) ? null : <Chip kind="filled" label={editedText(updated, now)} />}
          {imported === undefined ? null : <Chip kind="filled" label={imported} />}
          {version === undefined ? null : <Chip kind="filled" label={versionText(version)} />}
        </Chips>
      )}
      {description === '' ? null : <Description text={description} />}
      <UsedBy usage={usage} agents={agents} />
    </>
  );
  return <ScreenList top={top} rows={rows} drawRow={drawRow} />;
};

/** A description longer than `whole` lines shows its first `start`, and the rest once asked for. */
const descriptionLines = { whole: 6, start: 5 } as const;

const Description = ({ text }: { readonly text: string }) => {
  const [lines, setLines] = useState(0);
  const [all, setAll] = useState(false);
  const isLong = lines > descriptionLines.whole;
  const limit = isLong ? descriptionLines.start : descriptionLines.whole;
  return (
    <View>
      {/* Only a text with no limit tells how many lines it takes, at this width and text size. */}
      {all ? null : (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.measured}
        >
          <Text onTextLayout={({ nativeEvent }) => setLines(nativeEvent.lines.length)}>{text}</Text>
        </View>
      )}
      <Text numberOfLines={all ? undefined : limit}>{text}</Text>
      {isLong && !all ? (
        <TextAction label={detailText.showAll} onPress={() => setAll(true)} />
      ) : null}
    </View>
  );
};

/** More agents than `whole` show their first `start`, and the rest once asked for. */
const agentRows = { whole: 4, start: 3 } as const;

/** The agents that use the skill, each opening its own page, or why they are not known, then those that have it turned off. */
const UsedBy = ({
  usage,
  agents,
}: {
  readonly usage: Result.Result<SkillUse, string>;
  readonly agents: WorkspaceAgents;
}) => {
  const navigation = useNavigation();
  const [all, setAll] = useState(false);
  if (Result.isFailure(usage))
    return (
      <Section title={detailText.usedBy}>
        <Text color="textSecondary">{usage.failure}</Text>
        <AgentsNotice agents={agents} />
      </Section>
    );
  const { on, off } = usage.success;
  const shown = all || on.length <= agentRows.whole ? on : on.slice(0, agentRows.start);
  return (
    <Section title={detailText.usedBy} aside={on.length || undefined}>
      {on.length === 0 ? (
        <Text color="textSecondary">{notUsedText}</Text>
      ) : (
        <EntryRows
          entries={shown.map((agent) => ({
            id: agent.id,
            label: agent.name,
            leading: <AgentAvatar agent={agent} size="row" />,
            title: agent.name,
            onPress: () => navigation.navigate('Agent', { agent: agent.id }),
          }))}
        />
      )}
      {shown.length === on.length ? null : (
        <TextAction label={showAllAgentsText(on.length)} onPress={() => setAll(true)} />
      )}
      {off.length === 0 ? null : (
        <Text variant="subhead" color="textSecondary">
          {turnedOffText(off.map(({ name }) => name))}
        </Text>
      )}
    </Section>
  );
};

const styles = StyleSheet.create({
  // As wide as the text it measures, and never seen or laid out with it.
  measured: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
  title: { paddingTop: space[6], paddingBottom: space[2] },
  note: { paddingTop: space[3] },
});

import { Option } from 'effect';
import { Fragment, type ReactElement, type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { Failure } from '../../client/failure';
import { AnswerPanel } from '../../design/answer-panel';
import { AutopilotRow, type AutopilotRowMark, autopilotRowMark } from '../../design/autopilot-row';
import { AgentAvatar, Avatar, SquadAvatar } from '../../design/avatar';
import { BarCards } from '../../design/bar-cards';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { ActionRow, LabelledRow, MarkedRow, RowCard } from '../../design/card-rows';
import {
  AgentMessageHead,
  MessageNote,
  PersonMessage,
  WaitingFoot,
} from '../../design/chat-message';
import { ChatRow, ChatRows } from '../../design/chat-row';
import { Chip, Chips } from '../../design/chip';
import { ChoiceCard } from '../../design/choice-card';
import { ChoiceChip, ChoiceChips } from '../../design/choice-chips';
import { ChoicePill, RemovablePill } from '../../design/choice-pill';
import { CodeField } from '../../design/code-field';
import { ComputerCard, StateLabel } from '../../design/computer-card';
import { ComputerStatus } from '../../design/computer-status';
import { ConfirmationPrompt } from '../../design/confirmation-prompt';
import { NoticeLine, PillShape } from '../../design/connection-notice';
import { DatedLine } from '../../design/dated-line';
import { DayBars, DayBarsLoading, type DayCount } from '../../design/day-bars';
import { DurationBar } from '../../design/duration-bar';
import { EntryRows } from '../../design/entry-rows';
import { ExitButton } from '../../design/exit-button';
import { FactCard, FactRows } from '../../design/fact-card';
import { CountTile, FactTile, FactTiles } from '../../design/fact-tile';
import { FileRow } from '../../design/file-row';
import { FilterChips } from '../../design/filter-chips';
import { FoldHeading, FoldMore } from '../../design/fold';
import { FollowUps } from '../../design/follow-ups';
import { Group } from '../../design/group';
import { History, type HistoryEntry, HistoryLoading } from '../../design/history';
import { BackButton, FilterButton, RefreshButton, SearchButton } from '../../design/icon-button';
import { Archive, Info, Pin, Server, Trash } from '../../design/icons';
import { imageBox } from '../../design/image-box';
import { ImageCard } from '../../design/image-card';
import { IssueStatusMark } from '../../design/issue-status-mark';
import { Link, TextAction } from '../../design/link';
import { LongText } from '../../design/long-text';
import { MarkdownBlock } from '../../design/markdown';
import { blocksOf } from '../../design/markdown-blocks';
import { MenuCard, MenuRow, MenuSheet } from '../../design/menu-card';
import { MenuTile, MenuTiles } from '../../design/menu-tile';
import { Message } from '../../design/message';
import { MessageField } from '../../design/message-field';
import { MessageFile, MessageImage } from '../../design/message-image';
import { ModeCards } from '../../design/mode-cards';
import { NoteLine } from '../../design/note-line';
import { OutcomeStrip, StripCard } from '../../design/outcome-strip';
import { shownOn } from '../../design/palette';
import { Panel } from '../../design/panel';
import { PersonAvatar, PersonHeading } from '../../design/person';
import { PlaceholderBar } from '../../design/placeholder-bar';
import {
  BarFade,
  type BarItem,
  type BarStyle,
  barHeight,
  PlacesBar,
} from '../../design/places-bar';
import { PullRequestMark } from '../../design/pull-request-mark';
import { QuoteCard } from '../../design/quote';
import { Reference } from '../../design/reference';
import { ReferenceField } from '../../design/reference-field';
import { DetailRow, NavigationRow, SelectableRow } from '../../design/rows';
import { RuntimeMark } from '../../design/runtime-mark';
import { SearchField } from '../../design/search-field';
import { Segmented } from '../../design/segmented';
import { LowSheet, Sheet } from '../../design/sheet';
import { SheetRow } from '../../design/sheet-row';
import { SizeStepper } from '../../design/size-stepper';
import { SkillCard, type SkillCardProps } from '../../design/skill-card';
import { SkillFileHeading, SkillHeading } from '../../design/skill-heading';
import { type SkillRow, SkillRows } from '../../design/skill-rows';
import { radius, space } from '../../design/space';
import { HandoffCard, MemberRow, SquadHeading, SquadRow } from '../../design/squad';
import { StatTiles } from '../../design/stat-tiles';
import { issueStatusMarks } from '../../design/state-marks';
import { StateRow } from '../../design/state-row';
import { Checks, StatusLabel } from '../../design/status';
import { StatusCard, type StatusCardProps, spokenState } from '../../design/status-card';
import { StepLine } from '../../design/step-line';
import { ComputerMark, SummaryGroup, SummaryNote, SummaryRow } from '../../design/summary';
import { rowLeaveTime, SwipeRow } from '../../design/swipe-row';
import { type Font, Text, textStyleNames } from '../../design/text';
import { TextField } from '../../design/text-field';
import { type ModePreference, ThemeProvider, useTheme } from '../../design/theme';
import { ThemePicker } from '../../design/theme-picker';
import { TimelineGap, TimelineRow } from '../../design/timeline';
import { type ToastOptions, ToastStrip, useToast } from '../../design/toast';
import { OutcomeCard, Tries } from '../../design/tries';
import { WorkCard, WorkCardLoading } from '../../design/work-card';
import { StepRow, StepsNote, StepText, WorkLine, WorkTime } from '../../design/work-steps';
import { ZoomableImage } from '../../design/zoomable-image';
import { usePhoneMode } from '../../runtime/phone-mode';
import type { KeptIssue, Work } from '../../services/squads';
import { skillClosedText, skillOffText } from '../agents/messages';
import { modeNames, themeNames } from '../appearance/messages';
import { themesOf, useAppearance } from '../appearance/state';
import { handoffText } from '../squads/messages';
import { WorkBody } from '../squads/work';

/** A drawn face, 64 pixels wide, for the parts that show a picture. */
const samplePicture =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAACVBMVEXP4to/TIy+glqoMMPEAAAAcUlEQVR42u3UMQ6AMAwEQe/9/9F0SBTIkC0Ikre/qRJXTdM09eVMzteIxAmJExIpWCCRggUSKQywA/D9Q9rgM/l74C+Sv4n+Kk9VXHLrtwa32f0jgSa77wRwAjgBnABOACeAFCwAUrAASOH/AEhhHTgAUt8G1zHV4BEAAAAASUVORK5CYII=';

const longText =
  'Backend lead on the payments team. Reviews from a phone between meetings, so keep summaries short and lead with what changed. Flag anything that touches billing or a migration before starting.';

// The design system's catalogue (adr-016): every control and display element in its states, in the
// theme and mode picked at its top, so the design-system checks run on one screen. `catalogue-gate.tsx` says which
// builds have it.

const Section = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <View style={styles.section}>
    <Text variant="heading">{title}</Text>
    {children}
  </View>
);

const skillUser = (name: string) => ({
  id: name,
  name,
  picture: <AgentAvatar size="line" />,
});
const longDescription =
  'Write and validate conventional commit messages that record the intent of a change and what it means for the people who use the project, rather than its diff.';
/** Every form a skill's text takes. */
const skillText = blocksOf(`# A title
Words that are **strong**, *stressed*, \`git commit\` and [a link](references/titles.md).
## A part
1. The first step
   - What it needs
2. The next one

### A smaller part
\`\`\`sh
just check --every-file --with-a-line-that-is-wider-than-the-phone
\`\`\`

| Shown | As written |
| --- | --- |

---
`);
const skillLinks = { isLink: () => true, onPress: () => {} };

const skillCards: ReadonlyArray<Omit<SkillCardProps, 'onPress'> & { readonly state: string }> = [
  {
    state: 'Used by one',
    name: 'stall-recovery',
    description: 'Recover stalled work.',
    usedBy: { agents: [skillUser('Watchdog')], more: 0 },
  },
  {
    state: 'Pressed',
    name: 'dispatch',
    description: 'Work out the next move on an issue.',
    usedBy: { agents: [skillUser('Dev Dispatcher')], more: 0 },
    heldAs: 'pressed',
  },
  {
    state: 'Focused',
    name: 'qa-dispatch',
    description: 'Choose the next action on a report.',
    usedBy: { agents: [skillUser('QA Dispatcher')], more: 0 },
    heldAs: 'focused',
  },
  {
    state: 'Long name',
    name: 'release-notes-and-changelog-from-merged-pull-requests',
    description: 'Write the release notes from what merged since the last tag.',
    usedBy: { agents: [skillUser('Builder')], more: 0 },
  },
  {
    state: 'Long description, used by two',
    name: 'commit',
    description: longDescription,
    usedBy: { agents: [skillUser('Builder'), skillUser('Chief')], more: 0 },
  },
  {
    state: 'Used by many',
    name: 'verification-plan',
    description: 'Select and monitor checks.',
    usedBy: { agents: [skillUser('Builder'), skillUser('Coverage Reviewer')], more: 2 },
  },
  { state: 'Used by none, no description', name: 'scratch-notes', usedBy: 'Not used by any agent' },
];

const opens = (name: string, description?: string): SkillRow => ({
  name,
  state: { kind: 'opens', description, onPress: () => {} },
});
const skillRowCards: ReadonlyArray<{
  readonly state: string;
  readonly rows: ReadonlyArray<SkillRow>;
}> = [
  { state: "An agent's one skill", rows: [opens('changelog', longDescription)] },
  {
    state: "An agent's skills: two that open, two that cannot be opened, one turned off",
    rows: [
      opens('triage', 'Sort new reports by who has to act on them.'),
      opens('field-notes'),
      {
        name: 'deploy-keys',
        state: { kind: 'closed', reason: skillClosedText.restricted },
      },
      {
        name: 'old-release-flow',
        state: { kind: 'closed', reason: skillClosedText.gone },
      },
      { ...opens('test-plan', 'Choose the checks for a change.'), note: skillOffText },
    ],
  },
  {
    state: "An agent's skills before their list has loaded",
    rows: ['first-skill', 'second-skill'].map((name) => ({
      name,
      state: { kind: 'unknown' },
    })),
  },
];

// Every text style, and every palette member with a contrast target drawn on each surface it is measured on, from the
// palette's own `shownOn` list so a new entry appears here without an edit.
const Foundations = () => {
  const { colors } = useTheme();
  return (
    <Section title="Foundations">
      {textStyleNames.map((name) => (
        <Text key={name} variant={name}>
          {name}
        </Text>
      ))}
      {shownOn.map(({ member, on }) => (
        <View key={member} style={styles.swatches}>
          <Text variant="footnote">{member}</Text>
          <View style={styles.wrap}>
            {on.map((surface) => (
              <View
                key={surface}
                style={[
                  styles.swatch,
                  { backgroundColor: colors[surface], borderColor: colors.separator },
                ]}
              >
                <View style={[styles.chip, { backgroundColor: colors[member] }]} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </Section>
  );
};

/** The sizes a state mark is shown at: its own, and a larger one that shows it scale. */
const markSizes = [14, 18] as const;

/** One state by its name, with its mark at each size on the page and on the fill a reference puts under it. */
const MarkRow = ({
  name,
  mark,
}: {
  readonly name: string;
  readonly mark: (size: number) => ReactNode;
}) => {
  const { colors } = useTheme();
  return (
    <View testID={`mark ${name}`} style={styles.markRow}>
      <Text variant="subhead" style={styles.markName}>
        {name}
      </Text>
      {(['background', 'selected'] as const).map((surface) => (
        <View key={surface} style={[styles.marks, { backgroundColor: colors[surface] }]}>
          {markSizes.map((size) => (
            <Fragment key={size}>{mark(size)}</Fragment>
          ))}
        </View>
      ))}
    </View>
  );
};

const StateMarks = () => (
  <>
    <Section title="Issue status mark">
      {(
        [
          ['Backlog', issueStatusMarks.backlog],
          ['Todo', issueStatusMarks.todo],
          ['In progress', issueStatusMarks.in_progress],
          ['In review', issueStatusMarks.in_review],
          ['Done', issueStatusMarks.done],
          ['Blocked', issueStatusMarks.blocked],
          ['Cancelled', issueStatusMarks.cancelled],
        ] as const
      ).map(([name, form]) => (
        <MarkRow
          key={name}
          name={name}
          mark={(size) => <IssueStatusMark {...form} size={size} />}
        />
      ))}
    </Section>
    <Section title="Pull request state mark">
      {(
        [
          ['Draft', 'draft'],
          ['Open', 'open'],
          ['Merged', 'merged'],
          ['Closed', 'closed'],
        ] as const
      ).map(([name, state]) => (
        <MarkRow
          key={name}
          name={name}
          mark={(size) => <PullRequestMark state={state} size={size} />}
        />
      ))}
    </Section>
  </>
);

const issueReferences = [
  ['SEL-361', 'backlog', 'Plan the release'],
  ['SEL-362', 'todo', 'Name the exports'],
  ['SEL-363', 'in_progress', 'Load the runs'],
  ['SEL-364', 'in_review', 'Runtimes'],
  ['SEL-365', 'done', 'Keep the drafts'],
  ['SEL-366', 'blocked', 'Sign the build'],
  ['SEL-367', 'cancelled', 'Print a report'],
] as const;

const pullReferences = [
  [231, 'draft', 'Try a new cache'],
  [232, 'open', 'Retry a lost request'],
  [233, 'merged', 'Show the runtimes'],
  [234, 'closed', 'Drop the old list'],
] as const;

const longTitle = "Read a workspace's runtimes and show each with its state";

/** Words and references on lines of 28 that wrap between them, with 4 between two, as a view that holds a text has them. */
const Sentence = ({ children }: { readonly children: ReadonlyArray<string | ReactElement> }) => (
  <View style={styles.sentence}>
    {children.flatMap((part, at) =>
      typeof part === 'string' ? (
        part.split(' ').map((word, place) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the words never change
          <Text key={`${at} ${place}`} variant="subhead" style={styles.word}>
            {word}
          </Text>
        ))
      ) : (
        // biome-ignore lint/suspicious/noArrayIndexKey: the words never change
        <Fragment key={at}>{part}</Fragment>
      ),
    )}
  </View>
);

/** What a reference below it shows, in a few words. */
const Case = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <View style={styles.swatches}>
    <Text variant="footnote" color="textSecondary">
      {label}
    </Text>
    <View style={styles.wrap}>{children}</View>
  </View>
);

/** The reference of each kind in each state. Under them, the last one tapped and how many taps were told. */
const References = () => {
  const [taps, setTaps] = useState<ReadonlyArray<string>>([]);
  const tap = (name: string) => () => setTaps((all) => [...all, name]);
  const longIssue = {
    kind: 'issue',
    identifier: 'SEL-369',
    status: issueStatusMarks.in_review,
    title: longTitle,
    onPress: tap('SEL-369'),
  } as const;
  return (
    <Section title="Reference">
      {issueReferences.map(([identifier, status, title]) => {
        const issue = {
          kind: 'issue',
          identifier,
          status: issueStatusMarks[status],
          onPress: tap(identifier),
        } as const;
        return (
          <View key={identifier} style={styles.wrap}>
            <Reference {...issue} />
            <Reference {...issue} title={title} />
          </View>
        );
      })}
      {pullReferences.map(([number, state, title]) => {
        const pull = { kind: 'pull', number, state, onPress: tap(`#${number}`) } as const;
        return (
          <View key={number} style={styles.wrap}>
            <Reference {...pull} />
            <Reference {...pull} title={title} />
          </View>
        );
      })}
      <View style={styles.wrap}>
        <Reference
          kind="pull"
          number={235}
          repository="acme/app"
          state="open"
          onPress={tap('acme/app#235')}
        />
      </View>
      <Case label="State not known">
        <Reference kind="issue" identifier="SEL-368" onPress={tap('SEL-368')} />
        <Reference kind="pull" number={236} onPress={tap('#236')} />
      </Case>
      <Case label="Agent with an emoji, an image and neither">
        <Reference kind="agent" name="Sage" emoji="🌱" />
        <Reference kind="agent" name="Lens" image={samplePicture} />
        <Reference kind="agent" name="Builder" />
      </Case>
      <Case label="No limit">
        <Reference {...longIssue} />
      </Case>
      <Case label="Limit 200">
        <Reference {...longIssue} limit={200} />
      </Case>
      <Case label="Limit 180, in a sentence">
        <Sentence>
          {['Waits on', <Reference key="issue" {...longIssue} limit={180} />, 'now.']}
        </Sentence>
      </Case>
      <Case label="Limit 160, a mention">
        <Reference kind="agent" name="Coverage Reviewer for the app" limit={160} />
      </Case>
      <Case label="Limit 110, no room for a title">
        <Reference {...longIssue} limit={110} />
      </Case>
      <Case label="Limit 160, a repository">
        <Reference
          kind="pull"
          number={237}
          repository="multica-ai/multica"
          state="open"
          limit={160}
          onPress={tap('multica-ai/multica#237')}
        />
      </Case>
      <Case label="With an item, with none, and an agent">
        <Reference
          kind="issue"
          identifier="SEL-370"
          status={issueStatusMarks.in_review}
          onPress={tap('SEL-370')}
        />
        <Reference kind="issue" identifier="SEL-3700" />
        <Reference kind="agent" name="Scout" />
      </Case>
      <Text variant="footnote">{`Taps: ${taps.length}, last on ${taps.at(-1) ?? 'nothing'}`}</Text>
      <Case label="In a sentence">
        <Sentence>
          {[
            'Asked',
            <Reference key="agent" kind="agent" name="Tester" emoji="🔎" />,
            'to check',
            <Reference
              key="issue"
              kind="issue"
              identifier="SEL-371"
              status={issueStatusMarks.in_progress}
              onPress={tap('SEL-371')}
            />,
            'again once',
            <Reference key="pull" kind="pull" number={238} state="merged" onPress={tap('#238')} />,
            'is in the build.',
          ]}
        </Sentence>
      </Case>
    </Section>
  );
};

const workNow = Date.UTC(2026, 11, 26, 9, 41);
const workIssues: ReadonlyArray<KeptIssue> = [
  {
    key: 'APP-31',
    title: 'Show a tile for each new view on Home, in sections that say what each of them is about',
    status: { builtIn: 'in_progress' },
    changedAt: workNow - 6 * 60_000,
  },
  {
    key: 'APP-27',
    title: 'List the tools an agent may use',
    status: { name: 'Waiting for design' },
    changedAt: workNow - 22 * 60_000,
  },
  {
    key: 'APP-19',
    title: 'Keep the account picture when offline',
    status: { builtIn: 'done' },
    changedAt: workNow - 2 * 60 * 60_000,
  },
];

/** A squad's latest issues as its page draws it under the heading. */
const CatalogueWork = ({
  title,
  work,
  failure,
  isStale = false,
}: {
  readonly title: string;
  readonly work?: Work;
  readonly failure?: Failure;
  readonly isStale?: boolean;
}) => (
  <View>
    <Text variant="footnote" color="textSecondary">
      {title}
    </Text>
    <WorkBody
      work={work}
      read={{
        loading: false,
        failure: Option.fromUndefinedOr(failure),
        heldUntil: Option.none(),
        isUnsupported: false,
        tryAgain: () => {},
      }}
      now={workNow}
      isStale={isStale}
      isAboveMore
      onSignInAgain={() => {}}
    />
  </View>
);

// The squads list, a squad's page and each kind of member row (M1 to M9).
const Squads = () => (
  <>
    <Section title="Squads list">
      <View>
        <SquadRow
          name="Delivery in the list"
          title="Delivery"
          lead={<SquadAvatar size="row" emoji="🚚" />}
          description="Implements and reviews the issues of the app, one pull request for each, and hands every one of them to the next squad."
          about="Led by Dispatcher · 5 members"
          state={{ kind: 'warning', text: '1 needs attention · 1 working' }}
          last={false}
          onPress={() => {}}
        />
        <SquadRow
          name="Quality in the list"
          title="Quality assurance and release verification of every platform"
          lead={<SquadAvatar size="row" />}
          about="Led by Checker · 1 member"
          state={{ kind: 'working', text: '1 working' }}
          last={false}
          onPress={() => {}}
        />
        <SquadRow
          name="Guides in the list"
          title="Guides"
          lead={<SquadAvatar size="row" />}
          description="Keeps the guides in step with what shipped."
          about="Led by Scribe · 3 members"
          state={{ kind: 'saved', text: '2 working' }}
          last
          onPress={() => {}}
        />
      </View>
    </Section>
    <Section title="Squad page">
      <SquadHeading
        title="Delivery"
        lead={<SquadAvatar size="detail" emoji="🚚" />}
        about="Led by Dispatcher · 5 members"
      />
      <HandoffCard {...handoffText('direct', 'Dispatcher')} />
      <HandoffCard {...handoffText('leader', 'Dispatcher')} />
      <HandoffCard {...handoffText('a later mode', 'Dispatcher')} />
    </Section>
    <Section title="Squad latest issues">
      <CatalogueWork title="With issues" work={{ issues: workIssues, unreadable: 0 }} />
      <CatalogueWork title="With none" work={{ issues: [], unreadable: 0 }} />
      <CatalogueWork
        title="Not loaded"
        failure={{ kind: 'took-too-long', nextStep: 'try-again' }}
      />
      <CatalogueWork
        title="From a saved copy"
        work={{ issues: workIssues, unreadable: 0 }}
        isStale
      />
    </Section>
    <Section title="Squad members">
      <View>
        <MemberRow
          name="M1, the leader"
          title="Dispatcher"
          lead={<AgentAvatar size="row" />}
          status={<StatusLabel status="idle" />}
          role={{ text: 'Leader', leads: true }}
          last={false}
          onPress={() => {}}
        />
        <MemberRow
          name="M2, at work"
          title="Maker"
          lead={<AgentAvatar size="row" />}
          status={<StatusLabel status="working" />}
          role={{ text: 'implementer', leads: false }}
          line={{
            kind: 'working',
            text: 'APP-31 · Show a tile for each new view on Home',
            aside: '12 min',
          }}
          last={false}
          onPress={() => {}}
        />
        <MemberRow
          name="M3, needs a person"
          title="Checker"
          lead={<AgentAvatar size="row" />}
          status={<StatusLabel status="waiting" />}
          role={{ text: 'correctness-reviewer', leads: false }}
          line={{ kind: 'warning', text: 'Runtime offline · 2 tasks waiting', aside: '8 min' }}
          last={false}
          onPress={() => {}}
        />
        <MemberRow
          name="M4, a long name"
          title="Release and regression verification reviewer"
          lead={<AgentAvatar size="row" />}
          status={<StatusLabel status="blocked" />}
          role={{ text: 'Leader · release-captain', leads: true }}
          line={{ kind: 'warning', text: 'Blocked' }}
          last={false}
          onPress={() => {}}
        />
        <MemberRow
          name="M5, a person"
          title="Ada Moreno"
          lead={<PersonAvatar name="Ada Moreno" />}
          role={{ text: 'Person · approver', leads: false }}
          last={false}
        />
        <MemberRow
          name="M6, not shown"
          title="Agent not shown"
          unknown
          lead={<AgentAvatar size="row" />}
          role={{ text: 'quality-reviewer', leads: false }}
          note="It may be archived or private."
          last={false}
        />
        <MemberRow
          name="M7, from a saved copy"
          title="Maker"
          lead={<AgentAvatar size="row" />}
          status={<StatusLabel status="working" />}
          role={{ text: 'implementer', leads: false }}
          line={{
            kind: 'saved',
            text: 'APP-31 · Show a tile for each new view on Home',
          }}
          last={false}
          onPress={() => {}}
        />
        <MemberRow
          name="M8, an emoji"
          title="Night Watch"
          lead={<AgentAvatar size="row" emoji="🦉" />}
          status={<StatusLabel status="idle" />}
          role={{ text: 'on-call', leads: false }}
          last={false}
          onPress={() => {}}
        />
        <MemberRow
          name="M9, no picture"
          title="Watchdog"
          lead={<AgentAvatar size="row" />}
          status={<StatusLabel status="idle" />}
          last
          onPress={() => {}}
        />
      </View>
    </Section>
  </>
);

// The reference field in each state. The last one can be tried: under it, the message it gives and the chips tapped.
const sampleAgent = '[@Sage](mention://agent/7b1f0c52-3f0e-4a57-9d0e-2c6a4f3b8e11)';
const sampleIssue = '[ACM-367](mention://issue/0d9a6a3e-51c4-4b7e-8f62-9b1d7c2e4a05)';
const samplePull = '[acme/app#234](https://github.com/acme/app/pull/234)';

const ReferenceFields = () => {
  const [messages, setMessages] = useState<{ readonly [label: string]: string }>({
    'Empty message': '',
    'With an agent': `Ask ${sampleAgent} to look`,
    'With an issue': `See ${sampleIssue} first`,
    'With a pull request': `Review ${samplePull} today`,
    'On two lines': `${sampleAgent} please take ${sampleIssue}\nand then review ${samplePull}`,
  });
  const [live, setLive] = useState(
    `Ask ${sampleAgent} about ${sampleIssue} and\n${samplePull} too`,
  );
  const [opened, setOpened] = useState<ReadonlyArray<string>>([]);
  return (
    <Section title="Reference field">
      {Object.entries(messages).map(([label, message]) => (
        <ReferenceField
          key={label}
          label={label}
          placeholder="Write a message"
          value={message}
          onChangeText={(text) => setMessages((all) => ({ ...all, [label]: text }))}
        />
      ))}
      <ReferenceField
        label="Disabled message"
        value={`${sampleAgent} is on ${sampleIssue}`}
        onChangeText={() => {}}
        disabled
      />
      <ReferenceField
        label="Message to try"
        value={live}
        onChangeText={setLive}
        onPressReference={({ text }) => setOpened((all) => [...all, text])}
      />
      <Text variant="footnote">{`Goes out as: ${live}`}</Text>
      <Text variant="footnote">{`Opened: ${opened.join(', ') || 'nothing yet'}`}</Text>
    </Section>
  );
};

// The message field in each state, to look at only: a field whose text can scroll takes every swipe that starts on it, also
// with little text, and would hold this page still. A conversation has it beside what scrolls.
const MessageFields = () => {
  const still = { onChangeText: () => {}, onSend: () => {} };
  return (
    <Section title="Message field">
      <View pointerEvents="none" style={{ gap: space[3] }}>
        <MessageField {...still} label="Empty message field" value="" canSend={false} />
        <MessageField
          {...still}
          label="Message with quotes"
          value=""
          canSend={false}
          hint="Add a note to each quote."
          quotes={
            <View style={{ gap: space[2], padding: space[2] }}>
              {[
                {
                  excerpt: 'The sign-in tests take the longest.',
                  isCode: false,
                  note: 'How long is that?',
                },
                { excerpt: 'timeoutMs: 8000,', isCode: true, note: undefined },
              ].map((quote) => (
                <QuoteCard
                  key={quote.excerpt}
                  {...quote}
                  noteLabel="Add a note"
                  removeLabel="Remove quote"
                  onPress={() => {}}
                  onRemove={() => {}}
                />
              ))}
            </View>
          }
        />
        <MessageField
          {...still}
          label="Message with an image"
          value="Does this match the plan?"
          canSend
          image={
            <View style={{ padding: space[2] }}>
              <ImageCard
                uri={undefined}
                name="A photo of the plan on the wall.jpg"
                removeLabel="Remove image"
                onRemove={() => {}}
                onBroken={() => {}}
              />
            </View>
          }
        />
        <MessageField
          {...still}
          label="Message whose image uploads"
          value="Does this match the plan?"
          canSend={false}
          disabled
          image={
            <View style={{ padding: space[2] }}>
              <ImageCard
                uri={undefined}
                name="plan.png"
                removeLabel="Remove image"
                upload={{
                  text: 'Uploading image',
                  cancelLabel: 'Cancel upload',
                  onCancel: () => {},
                }}
                onRemove={() => {}}
                onBroken={() => {}}
              />
            </View>
          }
        />
        <MessageField
          {...still}
          label="Message that takes an image"
          value=""
          canSend={false}
          addImage={{ onPress: () => {}, isOn: true }}
        />
        <QuoteCard
          excerpt="A quote that cannot be changed now"
          isCode={false}
          note="Why?"
          noteLabel="Add a note"
          removeLabel="Remove quote"
          disabled
          onPress={() => {}}
          onRemove={() => {}}
        />
        <MessageField
          {...still}
          label="Message being answered"
          value="And the slowest one?"
          canSend={false}
          hint="You can send again after the reply."
        />
        <MessageField
          {...still}
          label="Message starting a chat"
          value="Why does sign-in time out?"
          canSend={false}
          hint="Starting the chat"
          disabled
        />
        <MessageField
          {...still}
          label="Field while the agent works"
          value=""
          canSend={false}
          stop={{ onPress: () => {}, isOn: true, isBusy: false }}
        />
        <MessageField
          {...still}
          label="Message that goes into a reply"
          value="Skip the slow ones"
          canSend
          during="steer"
        />
        <MessageField
          {...still}
          label="Message that waits for a reply"
          value="Then run them again"
          canSend
          during="queue"
          hint="Waits for this reply to end."
        />
        <MessageField
          {...still}
          label="Field while the reply stops"
          value=""
          canSend={false}
          stop={{ onPress: () => {}, isOn: false, isBusy: true }}
          hint="Stopping the reply"
        />
        <MessageField
          {...still}
          label="Message not sent"
          value="And the slowest one?"
          canSend
          note={{ kind: 'error', text: 'Not sent. The server did not accept this message.' }}
        />
        <MessageField
          {...still}
          label="Message that may have been sent"
          value="And the slowest one?"
          canSend
          note={{
            kind: 'error',
            text: 'This message may not have been sent. Check the conversation. Sent again unchanged, it is not added twice.',
            actions: [
              { label: 'Check messages', onPress: () => {} },
              { label: 'It was sent', onPress: () => {} },
            ],
          }}
        />
        <MessageField
          {...still}
          label="Message marked as sent"
          value=""
          canSend={false}
          note={{
            kind: 'settled',
            text: 'Marked as sent.',
            actions: [{ label: 'Undo', onPress: () => {} }],
          }}
        />
        <MessageField
          {...still}
          label="Message offline"
          value="And tag it after QA"
          canSend={false}
          hint="Sending needs a connection."
          cap={
            <NoticeLine
              notice={{
                form: 'phone-offline',
                detail: 'Saved copies only.',
                action: { label: 'Try again', onPress: () => {} },
              }}
            />
          }
        />
      </View>
    </Section>
  );
};

/** Agents as a choice names them: with an emoji, with a picture and with neither, one of them not to be had now. */
const choiceAgents = [
  { label: 'Atlas', agent: { emoji: '🧭' } },
  { label: 'Juno', agent: { image: samplePicture } },
  { label: 'Release notes writer', agent: {} },
  { label: 'Vega', agent: {} },
];

// What a list is narrowed to, as it is chosen and as the list then shows it, and the field that searches one.
const Narrowing = () => {
  const [onlyUnread, setOnlyUnread] = useState(true);
  const [agent, setAgent] = useState('Any agent');
  const [typed, setTyped] = useState('');
  return (
    <Section title="Search and filter">
      <View style={{ flexDirection: 'row' }}>
        <SearchButton onPress={() => {}} />
        <FilterButton isOn={false} onPress={() => {}} />
        <FilterButton isOn onPress={() => {}} />
      </View>
      <SearchField
        label="Search the list"
        clearLabel="Clear the search"
        autoFocus={false}
        onChangeText={setTyped}
        onClear={typed === '' ? undefined : () => setTyped('')}
      />
      <ChoiceChips label="Show">
        <ChoiceChip label="Everything" chosen={!onlyUnread} onChoose={() => setOnlyUnread(false)} />
        <ChoiceChip label="Unread" chosen={onlyUnread} onChoose={() => setOnlyUnread(true)} />
        <ChoiceChip label="Not now" chosen={false} disabled onChoose={() => {}} />
      </ChoiceChips>
      <ChoiceChips label="Who" ofPills>
        {['Any agent', 'Nova', 'Coverage Reviewer for the whole app and its tests'].map((name) => (
          <ChoicePill
            key={name}
            label={name}
            agent={name === 'Any agent' ? undefined : {}}
            chosen={name === agent}
            onChoose={() => setAgent(name)}
          />
        ))}
      </ChoiceChips>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] }}>
        <RemovablePill label="Unread" name="Remove filter Unread" onRemove={() => {}} />
        <RemovablePill
          label="Juno"
          name="Remove filter Juno"
          agent={{ image: samplePicture }}
          onRemove={() => {}}
        />
      </View>
      <ChatRows title="Found">
        <ChatRow
          picture={<AgentAvatar size="tile" />}
          title="Release notes wording"
          who="Relay"
          when="14 Dec"
          unread={undefined}
          found={{ title: [0, 3], who: [0, 3] }}
          onPress={() => {}}
        />
      </ChatRows>
    </Section>
  );
};

// Who a new conversation is with, and the sheet that asks. The names are of different lengths, so they take several lines.
const ChatChoice = () => {
  const [agent, setAgent] = useState('Atlas');
  return (
    <Section title="New chat">
      <View style={{ height: 320 }}>
        <Sheet title="New chat" edges={{ left: 0, right: 0 }} onClose={() => {}}>
          <View style={{ padding: space[4] }}>
            <ChoiceChips label="Chat with" ofPills>
              {choiceAgents.map(({ label, agent: its }) => (
                <ChoicePill
                  key={label}
                  label={label}
                  agent={its}
                  chosen={label === agent}
                  disabled={label === 'Vega'}
                  onChoose={() => setAgent(label)}
                />
              ))}
            </ChoiceChips>
          </View>
        </Sheet>
      </View>
    </Section>
  );
};

// How the work behind a reply is shown, from its first step to its end, and what stands under or in place of a reply.
const MessageItems = () => {
  const [open, setOpen] = useState(true);
  const [stepOpen, setStepOpen] = useState(true);
  const [chosen, setChosen] = useState('nothing yet');
  const steps = open ? 'hide' : 'show';
  return (
    <Section title="Message items">
      <View>
        <WorkLine
          state="working"
          label="Running command"
          time={<WorkTime text="0:42" />}
          name={`Running command, ${steps} steps`}
          open={open}
          onPress={() => setOpen(!open)}
        />
        {open ? (
          <>
            <StepRow verb="Read" target="test/sign-in/session-expiry.test.ts" isCode />
            <StepRow
              verb="Ran"
              target="just test sign-in"
              isCode
              onPress={() => setStepOpen(!stepOpen)}
            >
              {stepOpen ? (
                <StepText
                  title="Output"
                  text={'12 passed\n1 failed, in a line that is wider than the phone it is on'}
                  cutNote="First 8 KB of the output."
                  copyLabel="Copy output"
                  onCopy={() => {}}
                />
              ) : null}
            </StepRow>
            <StepRow verb="Ran" isCode={false} look="private" />
            <StepRow verb="Error" target="The provider refused" isCode={false} look="error" />
            <StepRow verb="Running" target="just check" isCode look="current" />
          </>
        ) : null}
      </View>
      <View>
        <WorkLine
          state="worked"
          label="Worked"
          time={<WorkTime text="1m 12s" />}
          name="Worked"
          open={false}
          onPress={() => {}}
        />
        <StepsNote kind="done" text="Done" />
        <StepsNote kind="private" text="This agent keeps the details of some actions private." />
        <StepsNote kind="plain" text="The steps could not be loaded." />
        <WorkLine state="stopped" label="Stopped after 38s" name="Stopped" open={false} />
      </View>
      <MarkdownBlock
        block={{
          kind: 'paragraph',
          text: '[@Juno](mention://agent/a2) fixed [ACM-12](mention://issue/b2) and [ACM-13](mention://issue/b3), as [the notes](https://example.com/notes) say.',
        }}
        links={{
          isLink: () => true,
          onPress: (address) => setChosen(address),
          nameOf: ({ kind, text, address }) => ({
            name: text,
            onPress: kind === 'agent' ? undefined : () => setChosen(address),
          }),
        }}
      />
      <FollowUps
        title="Suggested next"
        labels={[
          'Fix the slowest test',
          'Explain why the session test waits for the whole timeout',
        ]}
        onChoose={(index) => setChosen(`suggestion ${index + 1}`)}
      />
      <Text variant="footnote">{`Chosen: ${chosen}`}</Text>
      <LowSheet
        title="example.com"
        about="Web page"
        edges={{ bottom: 0, left: 0, right: 0 }}
        onClose={() => {}}
      >
        <Text variant="subhead">What a low sheet asks, over its answers.</Text>
        <SheetRow icon={Pin} label="Pin this" onPress={() => {}} />
        <SheetRow
          icon={Archive}
          label="Archive this"
          busyText="Archiving this"
          onPress={() => {}}
        />
        <SheetRow icon={Trash} label="Delete this" isDanger onPress={() => {}} />
        <Button kind="secondary" label="An answer" onPress={() => {}} />
      </LowSheet>
    </Section>
  );
};

// A row that lies open. A swipe closes and opens it, and a long one or a tap on Archive sends it away for a moment.
const SwipedChat = () => {
  const [isOpen, setIsOpen] = useState(true);
  const [isLeaving, setIsLeaving] = useState(false);
  const leave = () => {
    setIsOpen(false);
    setIsLeaving(true);
    setTimeout(() => setIsLeaving(false), 2 * rowLeaveTime);
  };
  return (
    <SwipeRow
      actions={[
        {
          label: 'Pin',
          name: 'Pin the swiped chat',
          icon: Pin,
          tone: 'plain',
          onPress: () => setIsOpen(false),
        },
        {
          label: 'Archive',
          name: 'Archive the swiped chat',
          icon: Archive,
          tone: 'main',
          onPress: leave,
        },
      ]}
      isOpen={isOpen}
      onOpen={() => setIsOpen(true)}
      onClose={() => setIsOpen(false)}
      isLeaving={isLeaving}
    >
      <ChatRow
        picture={<AgentAvatar size="tile" />}
        title="Swiped aside"
        who="Builder"
        when="08:12"
        unread={undefined}
        onPress={() => setIsOpen(false)}
      />
    </SwipeRow>
  );
};

/** What is folded away at the end of the list, which a tap opens in place. */
const FoldedChats = () => {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <View>
      <FoldHeading
        title="Archived"
        count={14}
        isOpen={isOpen}
        onPress={() => setIsOpen((was) => !was)}
      />
      {isOpen ? (
        <>
          <ChatRows>
            <ChatRow
              picture={<AgentAvatar size="tile" />}
              title="Put away"
              who="Builder"
              when="2 Dec"
              unread={undefined}
              onPress={() => {}}
            />
          </ChatRows>
          <FoldMore label="Show 10 more" onPress={() => {}} />
        </>
      ) : null}
    </View>
  );
};

// The code field in each state it can be put in. A tap on one shows it being edited, a double tap on its digits shows
// them all selected.
const CodeFields = () => {
  const [empty, setEmpty] = useState('');
  const [complete, setComplete] = useState('418302');
  const [refused, setRefused] = useState('418203');
  const [error, setError] = useState<string | undefined>('This code is wrong or has expired.');
  return (
    <Section title="Code field">
      <CodeField label="Empty" length={6} value={empty} onChangeCode={setEmpty} />
      <CodeField label="Complete" length={6} value={complete} onChangeCode={setComplete} />
      <CodeField
        label="Refused"
        length={6}
        value={refused}
        onChangeCode={(code) => {
          setRefused(code);
          setError(undefined);
        }}
        error={error}
      />
      <CodeField label="Being checked" length={6} value="418302" onChangeCode={() => {}} disabled />
      <CodeField label="No label above" labelHidden length={6} value="" onChangeCode={() => {}} />
      <Text variant="footnote" color="textSecondary">
        Tap a field to edit it. Double tap its digits to select them all.
      </Text>
    </Section>
  );
};

// Each option of the toast (adr-016 decision 19) drawn still, under what it shows.
const stillToasts: ReadonlyArray<{
  readonly shows: string;
  readonly toasts: ReadonlyArray<{ readonly words: string; readonly options?: ToastOptions }>;
}> = [
  {
    shows: 'Contrast: done, notice, warning, error',
    toasts: [
      { words: 'Signed in' },
      { words: 'Diagnostics copied', options: { kind: 'notice' } },
      { words: 'Code ends soon', options: { kind: 'warning' } },
      { words: "Couldn't copy", options: { kind: 'error' } },
    ],
  },
  {
    shows: 'Surface: done, notice, warning, error',
    toasts: [
      { words: 'Signed in', options: { tone: 'surface' } },
      { words: 'Diagnostics copied', options: { tone: 'surface', kind: 'notice' } },
      { words: 'Code ends soon', options: { tone: 'surface', kind: 'warning' } },
      { words: "Couldn't copy", options: { tone: 'surface', kind: 'error' } },
    ],
  },
  {
    shows: 'Compact',
    toasts: [
      { words: 'Signed in', options: { size: 'compact' } },
      { words: "Couldn't copy", options: { size: 'compact', kind: 'error', tone: 'surface' } },
    ],
  },
  { shows: 'Symbol hidden', toasts: [{ words: 'Signed in', options: { symbol: false } }] },
  { shows: 'Close mark', toasts: [{ words: 'Signed in', options: { closeMark: true } }] },
  { shows: 'Time line', toasts: [{ words: 'Diagnostics copied', options: { timeLine: true } }] },
  {
    shows: 'Action',
    toasts: [
      {
        words: 'Chat archived',
        options: { timeLine: true, action: { label: 'Undo archive', onPress: () => {} } },
      },
    ],
  },
  { shows: 'Full width', toasts: [{ words: 'Signed in', options: { width: 'full' } }] },
];

// Toasts as the app shows them, for what a still one cannot: where they sit, how long they stay and how they leave.
const raisedToasts: ReadonlyArray<{
  readonly label: string;
  readonly words: string;
  readonly options?: ToastOptions;
}> = [
  { label: 'Default toast', words: 'Signed in' },
  {
    label: 'Toast of many words',
    words: 'Diagnostics copied, with the server address and the version of the app',
  },
  {
    label: 'Toast at the top',
    words: 'Diagnostics copied',
    options: { kind: 'notice', tone: 'surface', place: 'top' },
  },
  {
    label: 'Toast for 8 seconds with its time line',
    words: 'Diagnostics copied',
    options: { stays: 8, timeLine: true },
  },
  { label: 'Compact toast', words: 'Signed in', options: { size: 'compact' } },
  {
    label: 'Toast until closed',
    words: 'Diagnostics copied',
    options: { kind: 'notice', stays: 'until-closed' },
  },
  {
    label: 'Error toast',
    words: "Couldn't copy diagnostics",
    options: { kind: 'error', tone: 'surface', width: 'full' },
  },
];

const Toasts = () => {
  const toast = useToast();
  return (
    <Section title="Toasts">
      {stillToasts.map(({ shows, toasts }) => (
        <View key={shows} style={styles.swatches}>
          <Text variant="footnote">{shows}</Text>
          <View style={styles.wrap}>
            {toasts.map(({ words, options }) => (
              <View key={words} style={options?.width === 'full' ? styles.fullWidth : undefined}>
                <ToastStrip words={words} options={options} timeLeft={0.6} onClose={() => {}} />
              </View>
            ))}
          </View>
        </View>
      ))}
      {raisedToasts.map(({ label, words, options }) => (
        <Button key={label} kind="secondary" label={label} onPress={() => toast(words, options)} />
      ))}
    </Section>
  );
};

// The history (adr-016 decision 22), each list under what it shows.
const histories: ReadonlyArray<{
  readonly shows: string;
  readonly entries: ReadonlyArray<HistoryEntry>;
  readonly action?: string;
}> = [
  {
    shows: 'Three entries and an action',
    entries: [
      {
        id: 'sign-out',
        kind: 'done',
        short: 'APP-31 · Completed',
        aside: '2 h ago · 6 min',
        title: 'Add a sign out row',
      },
      {
        id: 'unsent',
        kind: 'done',
        short: 'APP-28 · Completed',
        aside: '5 h ago · 11 min',
        title: 'Keep unsent text',
      },
      {
        id: 'rows',
        kind: 'error',
        short: 'APP-26 · Failed',
        aside: 'Yesterday · 3 min',
        title: 'Draw the agent rows',
        detail: 'The runtime went offline',
      },
    ],
    action: 'Show more',
  },
  {
    shows: 'One entry',
    entries: [{ id: 'only', kind: 'done', short: 'APP-31 · Completed', title: 'The only entry' }],
  },
  {
    shows: 'Each kind once',
    entries: [
      { id: 'done', kind: 'done', short: 'Done', title: 'It went well' },
      { id: 'notice', kind: 'notice', short: 'Notice', title: 'Something to know' },
      { id: 'warning', kind: 'warning', short: 'Warning', title: 'It may need a look' },
      { id: 'error', kind: 'error', short: 'Error', title: 'It went wrong' },
      { id: 'neutral', kind: 'neutral', short: 'Neutral', title: 'Neither good nor bad' },
      { id: 'untitled', kind: 'done', short: 'No title', aside: '3 min ago' },
    ],
  },
  {
    shows: 'Long words',
    entries: [
      {
        id: 'long',
        kind: 'error',
        short: 'APP-1024 · Stopped before it could finish',
        aside: 'Yesterday · 1 h 12 min',
        title:
          'Keep the text a person typed when the connection drops, the app goes to the background or the server refuses the message',
        detail: 'The runtime went offline',
      },
      { id: 'after', kind: 'done', short: 'APP-1023 · Completed', title: 'The entry after it' },
    ],
  },
];

const Histories = () => (
  <Section title="History">
    {histories.map(({ shows, entries, action }) => (
      <View key={shows} style={styles.swatches}>
        <Text variant="footnote">{shows}</Text>
        <History
          entries={entries}
          action={action === undefined ? undefined : { label: action, onPress: () => {} }}
        />
      </View>
    ))}
    <View style={styles.swatches}>
      <Text variant="footnote">Entries loading</Text>
      <HistoryLoading rows={3} />
    </View>
  </Section>
);

// The status card in each state (adr-016 decision 8b), then the panels that stand under it.
const statusCards: ReadonlyArray<
  Pick<StatusCardProps, 'state' | 'who' | 'cause'> & { readonly next?: string }
> = [
  { state: 'connected', who: 'as Ada Moreno' },
  { state: 'not-checked', who: 'as Ada Moreno', next: 'Check now' },
  { state: 'checking', who: 'as Ada Moreno', next: 'Check again' },
  {
    state: 'phone-offline',
    who: 'as Ada Moreno',
    cause: { title: 'This phone has no network', body: 'Turn on Wi-Fi or mobile data.' },
    next: 'Check again',
  },
  {
    state: 'server-unreachable',
    who: 'as Ada Moreno',
    cause: { title: "Couldn't reach the server", body: 'Check that this phone is online.' },
    next: 'Check again',
  },
  {
    state: 'server-problem',
    who: 'as Ada Moreno',
    cause: { title: 'The server had a problem.', body: 'Try again.' },
    next: 'Check again',
  },
  {
    state: 'sign-in-not-checked',
    who: 'as Ada Moreno',
    cause: { title: 'Your sign-in could not be read.', body: 'You are still signed in.' },
    next: 'Check again',
  },
  {
    state: 'signed-out',
    cause: { title: 'Your sign-in has ended', body: 'What was loaded stays readable.' },
    next: 'Sign in again',
  },
];

const Connections = () => {
  const [busy, setBusy] = useState(false);
  const check = () => {
    setBusy(true);
    setTimeout(() => setBusy(false), 3000);
  };
  return (
    <Section title="Connection">
      {statusCards.map(({ next, ...card }) => (
        <StatusCard
          key={card.state}
          {...card}
          host="multica.example.org"
          reached="Last reached today at 09:41"
          action={
            next === undefined
              ? undefined
              : { label: next, onPress: () => {}, busy: card.state === 'checking' }
          }
          otherwise={
            card.cause === undefined ? undefined : { label: 'Sign out', onPress: () => {} }
          }
          refresh={
            card.state === 'connected'
              ? { name: 'Check the status card', onPress: check, busy }
              : undefined
          }
        />
      ))}
      <Group title="Connection, as a row in each state">
        {statusCards.map(({ state }) => (
          <NavigationRow
            key={state}
            lead={{ icon: Server }}
            title="multica.example.org"
            state={state}
            name={`Row, multica.example.org, ${spokenState(state)}`}
            onPress={() => {}}
          />
        ))}
      </Group>
      <FactTiles>
        <FactTile about="encrypted" label="Security" value="Encrypted" detail="HTTPS" />
        <FactTile
          about="not-encrypted"
          label="Security"
          value="Not encrypted"
          detail="Plain HTTP"
        />
        <FactTile
          about="server"
          label="Server version"
          value="v0.16.0"
          detail="Reported today at 09:41"
        />
        <FactTile about="failure" label="Last failure" value="None" detail="Since the app opened" />
        <FactTile about="network" label="Phone network" value="Wi-Fi" detail="Online" />
        <FactTile about="app" label="App" value="Foreground" detail="In use at the time" />
      </FactTiles>
    </Section>
  );
};

const barItems = (current: 'Team' | 'Autopilots'): ReadonlyArray<BarItem> => [
  {
    symbol: 'Chats',
    title: 'Chats',
    current: false,
    count: { number: 3, words: '3 unread' },
    onPress: () => {},
  },
  {
    symbol: 'Team',
    title: 'Team',
    current: current === 'Team',
    count: { number: 2, words: '2 need attention' },
    onPress: () => {},
  },
  {
    symbol: 'Autopilots',
    title: 'Autopilots',
    current: current === 'Autopilots',
    onPress: () => {},
  },
  { symbol: 'More', title: 'More', current: false, onPress: () => {} },
];

const sampleNewChat = { name: 'New chat', onPress: () => {} };

// Each form of the connection notice (adr-016 decision 20) drawn still, as the pill a screen with no bar has, then as the
// cap on the bar, then the full menu.
const Navigation = () => {
  const [busy, setBusy] = useState(false);
  const tryAgain = {
    label: 'Try again',
    busy,
    taskText: 'Trying…',
    onPress: () => {
      setBusy(true);
      setTimeout(() => setBusy(false), 3000);
    },
  };
  return (
    <Section title="Connection notice">
      <PillShape>
        <NoticeLine
          notice={{
            form: 'phone-offline',
            detail: 'Saved copies only',
            action: tryAgain,
            onOpen: () => {},
          }}
        />
      </PillShape>
      <PillShape>
        <NoticeLine
          notice={{ form: 'server-unreachable', detail: 'Check VPN or server.', action: tryAgain }}
        />
      </PillShape>
      <PillShape>
        <NoticeLine
          notice={{ form: 'server-problem', detail: 'Saved copies only', action: tryAgain }}
        />
      </PillShape>
      <PillShape>
        <NoticeLine
          notice={{
            form: 'signed-out',
            detail: 'Saved copies only',
            action: { label: 'Sign in again', onPress: () => {} },
          }}
        />
      </PillShape>
      <PillShape>
        <NoticeLine notice={{ form: 'connected' }} />
      </PillShape>
      <View>
        {[1, 2, 3, 4, 5].map((line) => (
          <Text key={line}>A page that goes on behind the bar</Text>
        ))}
        <BarFade height={barHeight} edge={space[4]} />
        <View style={styles.overPage}>
          <PlacesBar
            look="floating"
            isNewChatOver={false}
            items={barItems('Team')}
            newChat={sampleNewChat}
          />
        </View>
      </View>
      {(['floating', 'material'] as const).map((look) => (
        <Fragment key={look}>
          <PlacesBar
            look={look}
            isNewChatOver={look === 'material'}
            items={barItems('Team')}
            newChat={sampleNewChat}
          />
          <PlacesBar
            look={look}
            isNewChatOver
            items={barItems('Autopilots')}
            newChat={sampleNewChat}
            cap={
              <NoticeLine
                notice={{
                  form: 'server-unreachable',
                  detail: 'Check VPN or server.',
                  action: tryAgain,
                  onOpen: () => {},
                }}
              />
            }
          />
        </Fragment>
      ))}
      <MenuCard
        workspace="Northwind"
        about="Workspace"
        avatar={<Avatar name="Northwind" />}
        switchName="Switch workspace"
        switchLabel="Switch"
        onSwitch={() => {}}
      >
        <MenuRow
          symbol="runtimes"
          title="Runtimes"
          state={{ parts: ['1 offline', '4 computers'], mark: 'offline' }}
          onPress={() => {}}
        />
        <MenuRow symbol="agents" title="Agents" state="unknown" onPress={() => {}} />
        <MenuRow
          symbol="settings"
          title="Settings"
          state={{ parts: ['Phone offline'] }}
          onPress={() => {}}
        />
      </MenuCard>
      <MenuSheet
        workspace="Fabrikam"
        about="Workspace"
        avatar={<Avatar name="Fabrikam" />}
        switchName="Switch from Fabrikam"
        switchLabel="Switch"
        onSwitch={() => {}}
        onClose={() => {}}
        edges={{ bottom: space[4], left: 0, right: 0 }}
        foot={
          <PillShape>
            <NoticeLine
              notice={{ form: 'server-problem', detail: 'Saved copies only', action: tryAgain }}
            />
          </PillShape>
        }
      >
        <MenuRow symbol="skills" title="Skills" state="unknown" onPress={() => {}} />
      </MenuSheet>
    </Section>
  );
};

// The day bars (adr-016 decision 21), each on the card surface they are measured on.
const usualWeek: ReadonlyArray<DayCount> = [
  { total: 5, failed: 0 },
  { total: 8, failed: 0 },
  { total: 7, failed: 1 },
  { total: 9, failed: 0 },
  { total: 4, failed: 0 },
  { total: 2, failed: 0 },
  { total: 7, failed: 2 },
];

const dayBars: ReadonlyArray<{
  readonly shows: string;
  readonly days: ReadonlyArray<DayCount>;
  readonly spoken: string;
}> = [
  { shows: 'Usual week', days: usualWeek, spoken: '42 runs in 7 days, 3 failed on 2 days' },
  {
    shows: 'All zero',
    days: usualWeek.map(() => ({ total: 0, failed: 0 })),
    spoken: 'No runs in 7 days',
  },
  {
    shows: 'One very high day',
    days: [
      { total: 1, failed: 0 },
      { total: 0, failed: 0 },
      { total: 1, failed: 1 },
      { total: 100, failed: 0 },
      { total: 2, failed: 1 },
      { total: 1, failed: 0 },
      { total: 0, failed: 0 },
    ],
    spoken: '105 runs in 7 days, 100 of them on one day, 2 failed',
  },
  {
    shows: 'One failed run',
    days: usualWeek.map((_, day) =>
      day === 4 ? { total: 1, failed: 1 } : { total: 0, failed: 0 },
    ),
    spoken: '1 run in 7 days, and it failed',
  },
];

const month: ReadonlyArray<DayCount> = Array.from({ length: 30 }, (_, day) => ({
  total: (day * 7) % 12,
  failed: day % 9 === 4 ? 2 : 0,
}));

const DayBarCharts = () => {
  const [loading, setLoading] = useState(true);
  return (
    <Section title="Day bars">
      <View style={styles.wrap}>
        {dayBars.map(({ shows, days, spoken }) => (
          <Panel key={shows} title={shows} style={styles.chart}>
            <DayBars days={days} spoken={spoken} />
          </Panel>
        ))}
      </View>
      <Panel title="Loading, then its numbers">
        {loading ? (
          <DayBarsLoading taskText="Loading days" />
        ) : (
          <DayBars days={usualWeek} spoken="42 runs in 7 days, 3 failed" />
        )}
      </Panel>
      <Button
        kind="secondary"
        label={loading ? 'Show the numbers' : 'Show the loading form'}
        onPress={() => setLoading(!loading)}
      />
      <Panel title="30 days">
        <DayBars days={month} spoken="Runs on each of the last 30 days" />
      </Panel>
    </Section>
  );
};

// The parts of a record of requests (adr-016 decision 8b): its strip, its numbers, its rows and the tries of one.
const requestId = '0f8b1c2d3e4f5a6b7c8d9e0f1a2b3c4d';

const Records = () => (
  <Section title="Request record">
    <OutcomeStrip outcomes={['answered', 'failed', 'stopped']} start="09:40" end="10:52" />
    <OutcomeStrip
      outcomes={Array.from({ length: 50 }, (_, place) => (place % 9 === 0 ? 'failed' : 'answered'))}
    />
    <StripCard
      title="Record"
      line="3 events, 1 failed"
      outcomes={['answered', 'answered', 'failed']}
      onPress={() => {}}
    />
    <StripCard title="Empty record" line="0 events, 0 failed" outcomes={[]} onPress={() => {}} />
    <StatTiles
      tiles={[
        { label: 'Requests', value: '6' },
        { label: 'Failed', value: '2' },
        { label: 'Slowest', value: '6.2 s' },
      ]}
    />
    <DurationBar share={0.01} outcome="answered" />
    <DurationBar share={0.5} outcome="stopped" />
    <DurationBar share={1} outcome="failed" />
    <View>
      <TimelineRow
        name="10:52:07, Load agents, failed"
        time="10:52:07"
        title="Load agents"
        words="Failed. The server had a problem"
        run={{ outcome: 'failed', share: 0.6, took: '3 tries, 18.0 s' }}
        leadsOn
        onPress={() => {}}
      />
      <TimelineRow
        name="10:51:58, Network changed"
        time="10:51:58"
        title="Network changed"
        words="Wi-Fi to mobile data"
        leadsOn={false}
        onPress={() => {}}
      />
      <TimelineGap words="1 h 10 min with nothing recorded" />
      <TimelineRow
        name="09:41:09, Load workspaces, stopped"
        time="09:41:09"
        title="Load workspaces"
        words="Stopped by the app"
        run={{ outcome: 'stopped', share: 0.1, took: '1 try, 3.0 s' }}
        leadsOn
        onPress={() => {}}
      />
      <TimelineRow
        name="09:41:05, Sign in, answered"
        time="09:41:05"
        title="Sign in"
        words="Answered"
        run={{ outcome: 'answered', share: 0.02, took: '1 try, 0.6 s' }}
        leadsOn={false}
        onPress={() => {}}
      />
    </View>
    <OutcomeCard outcome="failed" words="The server had a problem" when="22 Dec 2026, 10:51:40" />
    <OutcomeCard outcome="answered" words="Answered by the server" when="22 Dec 2026, 09:41:05" />
    <OutcomeCard outcome="stopped" words="Stopped early" when="22 Dec 2026, 09:41:09" />
    <OutcomeCard words="Mobile data to Wi-Fi" when="22 Dec 2026, 10:51:58" />
    <Tries
      title="Tries"
      tries={[
        {
          name: 'Try 1',
          answer: 'Status 503',
          outcome: 'failed',
          share: 0.25,
          timing: 'Sent 10:51:40. Answered after 2.1 s',
          id: requestId,
        },
        {
          name: 'Try 2',
          answer: 'No answer',
          outcome: 'failed',
          share: 1,
          timing: 'Sent 10:51:43. No answer after 9.0 s',
          id: requestId.split('').reverse().join(''),
        },
      ]}
      idLabel="Request ID"
      copyName={(name) => `Copy the request ID of ${name.toLowerCase()}`}
      onCopy={() => {}}
      note="11.6 s in all, waits between tries included."
    />
  </Section>
);

const Prompts = () => {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Section title="Confirmation prompt">
      <Button kind="secondary" label="Ask to sign out" onPress={() => setOpen(true)} />
      <ConfirmationPrompt
        open={open}
        title="Sign out?"
        body="This removes your account from this phone."
        confirmLabel="Sign out of the catalogue"
        cancelLabel="Cancel"
        onConfirm={close}
        onCancel={close}
      />
    </Section>
  );
};

/**
 * The catalogue in a mode and themes of its own, which start as the app's. They are kept here alone, so looking at
 * another theme changes nothing the person chose.
 */
const Catalogue = () => {
  const stored = useAppearance();
  const phone = usePhoneMode();
  const [mode, setMode] = useState<ModePreference>(stored.mode);
  const [themes, setThemes] = useState(themesOf(stored));
  return (
    <ThemeProvider preference={mode === 'system' ? phone : mode} themes={themes}>
      <Page>
        <Section title="Mode and theme">
          <ModeCards names={modeNames} themes={themes} value={mode} onChange={setMode} />
          <ThemePicker names={themeNames} value={themes} onChange={setThemes} />
        </Section>
      </Page>
    </ThemeProvider>
  );
};

/** Every section, under the controls the catalogue opens with. */
const Page = ({ children }: { readonly children: ReactNode }) => {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [address, setAddress] = useState('');
  const [method, setMethod] = useState<'code' | 'token'>('code');
  const [narrowing, setNarrowing] = useState<'all' | 'active' | 'paused'>('all');
  const [filter, setFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [bar, setBar] = useState<BarStyle>('floating');
  const [size, setSize] = useState(1);
  const [font, setFont] = useState<Font>('inter');
  const [token, setToken] = useState('');
  const [tokenError, setTokenError] = useState<string | undefined>('Paste a token.');
  const [selected, setSelected] = useState('Selectrica');
  const run = (set: (on: boolean) => void) => () => {
    set(true);
    setTimeout(() => set(false), 3000);
  };
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.page}>
      <Text variant="title">Design system</Text>

      {children}

      <Foundations />

      <Section title="Buttons">
        <Button
          kind="primary"
          label="Send code"
          onPress={run(setBusy)}
          busy={busy}
          taskText="Sending code"
        />
        <Button kind="secondary" label="Try again" onPress={() => {}} />
        <Button kind="primary" label="Continue" onPress={() => {}} disabled />
        <Button kind="secondary" label="Use this server" onPress={() => {}} disabled />
        <Link label="Multica documentation" onPress={() => {}} />
        <TextAction label="Change" onPress={() => {}} />
        <TextAction label="Send again in 0:42" onPress={() => {}} disabled />
        <Segmented
          options={[
            { value: 'code', label: 'Emailed code' },
            { value: 'token', label: 'Access token' },
          ]}
          value={method}
          onChange={setMethod}
        />
        <Segmented
          options={[
            { value: 'all', label: 'All 7' },
            { value: 'active', label: 'Active 5' },
            { value: 'paused', label: 'Paused 2' },
          ]}
          value={narrowing}
          onChange={setNarrowing}
        />
        <BarCards
          names={{ floating: 'Floating', material: 'Material' }}
          lines={{ floating: 'Floats over the page', material: 'Edge to edge' }}
          value={bar}
          onChange={setBar}
        />
        <Segmented
          options={[
            { value: 'inter', label: 'Inter', name: 'Inter font', font: 'inter' },
            { value: 'system', label: 'System', name: 'System font', font: 'system' },
          ]}
          value={font}
          onChange={setFont}
        />
        <SizeStepper
          label="Size"
          words={`${size} of 3`}
          smallerName="Smaller"
          largerName="Larger"
          steps={[1, 2, 3]}
          value={size}
          onChange={setSize}
        />
        <View style={styles.row}>
          <BackButton onPress={() => {}} />
          <RefreshButton name="Check connection" onPress={run(setRefreshing)} busy={refreshing} />
        </View>
      </Section>

      <Section title="Text fields">
        <TextField
          label="Server address"
          kind="url"
          value={address}
          onChangeText={setAddress}
          helper="For example, multica.example.com"
        />
        <TextField
          label="Personal access token"
          kind="token"
          value={token}
          onChangeText={(text) => {
            setToken(text);
            setTokenError(undefined);
          }}
          error={tokenError}
        />
        <TextField
          label="Email"
          kind="email"
          value="you@example.com"
          onChangeText={() => {}}
          disabled
        />
        <TextField label="No label above" labelHidden value="" onChangeText={() => {}} />
      </Section>

      <CodeFields />

      <ReferenceFields />

      <Section title="Rows">
        <View>
          {['Selectrica', 'Personal'].map((name) => (
            <SelectableRow
              key={name}
              name={`${name}, Workspace`}
              title={name}
              subtitle="Workspace"
              leading={<Avatar name={name} />}
              selected={selected === name}
              onPress={() => setSelected(name)}
            />
          ))}
          <NavigationRow title="Server" below="multica.example.com" onPress={() => {}} />
          <NavigationRow
            title="Builder"
            name="Builder, working"
            below={<StatusLabel status="working" />}
            onPress={() => {}}
          />
        </View>
        <Group title="Account">
          <NavigationRow
            lead={{ person: 'Ada Moreno', image: samplePicture }}
            title="Ada Moreno"
            below="ada@example.org"
            onPress={() => {}}
          />
          <NavigationRow
            lead={{ person: 'Ada Moreno' }}
            title="Ada Moreno"
            below="ada@example.org"
            state="signed-out"
            name="Ada Moreno, ada@example.org, signed out"
            onPress={() => {}}
          />
        </Group>
        <Group title="This app">
          <NavigationRow
            lead={{ icon: Info }}
            title="About the app"
            below="Version 0.0.1"
            onPress={() => {}}
          />
        </Group>
        <View style={styles.row}>
          <AgentAvatar size="row" />
          <AgentAvatar size="row" emoji="🦊" />
          <AgentAvatar size="detail" />
          <AgentAvatar size="detail" emoji="🦊" />
        </View>
        <DetailRow label="Server version" value="v0.4.2" />
        <PersonHeading name="Ada Moreno" email="ada@example.org" />
        <PersonHeading name="Ada Moreno" email="ada@example.org" image={samplePicture} />
        <Group>
          <StateRow mark="connected" title="Signed in" line="An emailed code" />
          <StateRow mark="sign-in-not-checked" title="Signed in" />
          <StateRow
            mark="signed-out"
            title="Your sign-in has ended"
            line="What was loaded stays readable."
          />
        </Group>
        <Group title="Details">
          <FactRows
            facts={[
              { label: 'GitHub', value: 'ada-moreno' },
              { label: 'Joined', value: 'Mar 14, 2026' },
            ]}
          />
        </Group>
        <Group title="A short text">
          <LongText text="Backend lead on the payments team." />
        </Group>
        <Group title="A long text">
          <LongText text={longText} />
        </Group>
        <ExitButton label="Leave" taskText="Leaving…" onPress={() => {}} />
        <ExitButton label="Leave, running" taskText="Leaving…" busy onPress={() => {}} />
        <FactCard
          facts={[
            { label: 'Access', value: 'Everyone in the workspace' },
            {
              label: 'Runtime',
              value: 'Codex · studio · Online',
              mark: <RuntimeMark kind="codex" />,
            },
            { label: 'Created', value: 'Dec 24, 2026' },
          ]}
        />
        <Chips>
          <Chip kind="filled" label="Claude" mark={<RuntimeMark kind="claude" />} />
          <Chip kind="filled" label="opus" />
          <Chip kind="filled" label="High effort" />
          <Chip kind="outlined" label="Code review" />
          <Chip kind="outlined" label="A name too long for one line, which wraps inside its chip" />
        </Chips>
        <ChoiceCard symbol="cloud" title="Multica Cloud" line="multica.ai" onPress={() => {}} />
        <ChoiceCard
          symbol="server"
          title="Self-hosted"
          line="A server your team runs"
          onPress={() => {}}
          disabled
        />
        <ChoiceCard symbol="settings" title="Settings" line="Connected" onPress={() => {}} />
      </Section>

      <Section title="Menu tiles">
        {[328, 260].map((width) => (
          <View key={width} style={{ width }}>
            <MenuTiles width={width}>
              <MenuTile
                symbol="agents"
                title="Agents"
                state={{ parts: ['12 agents', '3 working'] }}
                onPress={() => {}}
              />
              <MenuTile
                symbol="runtimes"
                title="Runtimes"
                state={{ parts: ['1 offline', '4 computers'], mark: 'offline' }}
                onPress={() => {}}
              />
              <MenuTile
                symbol="settings"
                title="Settings"
                state={{ parts: ['Connected'] }}
                onPress={() => {}}
              />
            </MenuTiles>
          </View>
        ))}
        <View style={{ width: 328 }}>
          <MenuTiles width={328} groups={3}>
            <MenuTile
              symbol="team"
              title="Team"
              state={{ parts: ['1 needs attention', '2 working'], mark: 'attention' }}
              onPress={() => {}}
            />
            <MenuTile
              symbol="team"
              title="Team"
              state={{ parts: ['1 computer offline', '2 working'], mark: 'offline' }}
              onPress={() => {}}
            />
            <MenuTile symbol="team" title="Team" state="unknown" onPress={() => {}} />
          </MenuTiles>
        </View>
        <View style={{ width: 328 }}>
          <MenuTiles width={328}>
            <MenuTile symbol="agents" title="Agents" state="unknown" onPress={() => {}} />
            <MenuTile
              symbol="runtimes"
              title="Runtimes"
              state={{ parts: ['Updated 09:10'] }}
              onPress={() => {}}
            />
          </MenuTiles>
        </View>
      </Section>

      <Section title="Chats">
        <ChatRows title="Pinned">
          <ChatRow
            picture={<AgentAvatar size="tile" emoji="🦊" />}
            title="Plan the release notes for the next version"
            who="Scribe"
            state={{ mark: 'working', words: 'Working' }}
            when="09:41"
            unread={{ number: 2, words: '2 unread' }}
            onPress={() => {}}
          />
        </ChatRows>
        <ChatRows title="Recent">
          <SwipedChat />
          <ChatRow
            picture={<AgentAvatar size="tile" />}
            title="A title that goes over two lines at most and is cut short after that, however much more there is of it to read"
            who="Builder"
            state={{ mark: 'not-sent', words: 'Not sent' }}
            when="09:12"
            unread={undefined}
            onPress={() => {}}
          />
          <ChatRow
            picture={<AgentAvatar size="tile" />}
            title="Which tests are slow?"
            who="Builder"
            state={{ mark: 'draft', words: 'Draft' }}
            when="14 Dec"
            unread={undefined}
            onPress={() => {}}
          />
        </ChatRows>
        <FoldedChats />
        <View>
          <PersonMessage
            line="You · 09:40"
            text="Which tests of [ACM-14](mention://issue/b4) are slow?"
            nameOf={({ text }) => ({ name: text })}
          />
          <AgentMessageHead avatar={<AgentAvatar size="line" />} line="Builder · 09:41" />
          <MarkdownBlock
            block={{ kind: 'paragraph', text: 'The **sign-in** tests take the longest.' }}
            links={{ isLink: () => false, onPress: () => {} }}
          />
          <MessageNote text="1 file, to open in the browser" />
          <MessageFile name="test-times.csv" />
          <MessageImages />
          <MessageNote text="The agent could not finish this reply." status="failed" />
          <MessageNote text="This reply was stopped." />
          <PersonMessage
            line="You · Sending"
            text="And the slowest one?"
            quotes={[
              {
                excerpt: 'The sign-in tests take the longest.',
                isCode: false,
                note: 'How long is that?',
              },
            ]}
            nameOf={({ text }) => ({ name: text })}
          />
          <MessageNote text="Builder is working" status="working" />
          <PersonMessage
            line="You · 09:42 · Waiting its turn"
            text="Then run them again"
            isWaiting
            nameOf={({ text }) => ({ name: text })}
          />
          <WaitingFoot
            note="Not removed. It still waits."
            actions={[
              { label: 'Take back to edit', onPress: () => {}, disabled: false },
              { label: 'Remove', onPress: () => {}, disabled: true },
            ]}
          />
        </View>
      </Section>
      <MessageItems />
      <MessageFields />
      <Narrowing />
      <ChatChoice />

      <Section title="Autopilots">
        <FilterChips
          options={[
            { value: 'all', label: 'All 19' },
            { value: 'active', label: 'Active 18' },
            { value: 'paused', label: 'Paused 1' },
          ]}
          value={filter}
          onChange={setFilter}
        />
        <AutopilotRow
          mark="failed"
          title="Weekly digest of merged pull requests for the platform team"
          sentence="Failed 07:00 · next tomorrow 07:00"
          who="Builder"
          isNew
          last
          onPress={() => {}}
        />
        <View>
          {(Object.keys(autopilotRowMark) as ReadonlyArray<AutopilotRowMark>).map(
            (mark, index, all) => (
              <AutopilotRow
                key={mark}
                mark={mark}
                title="Daily triage"
                sentence={`The mark of “${mark}”`}
                who="Triage squad"
                isNew={false}
                last={index === all.length - 1}
                onPress={() => {}}
              />
            ),
          )}
        </View>
        <AnswerPanel
          answers={[
            {
              label: 'Last run',
              mark: 'failed',
              title: 'Failed today at 07:00',
              note: 'Started by its schedule',
              body: 'Builder’s runtime was offline.',
              way: { label: 'Open Builder', opens: 'screen', onPress: () => {} },
              all: { label: 'All 42 runs', onPress: () => {} },
            },
            {
              label: 'Made an issue',
              mark: 'ran',
              title: 'Made an issue today at 09:00',
              way: { label: 'Open ACME-41', opens: 'browser', onPress: () => {} },
            },
            { label: 'Next run', mark: 'next', title: 'Tomorrow at 07:00' },
            { label: 'Held back', mark: 'held', title: 'Not before 1 Jan' },
          ]}
        />
        <RowCard>
          <MarkedRow
            mark="ran"
            when="Yesterday, 07:00 · schedule"
            words="ACME-40 Dependency audit: 3 updates"
            tap={{ opens: 'browser', onPress: () => {} }}
          />
          <MarkedRow
            mark="skipped"
            when="21 Dec to 24 Dec"
            words="4 skipped"
            quiet
            tap={{ opens: 'more', onPress: () => {} }}
          />
          <LabelledRow label="Each run" value="Makes an issue" />
          <ActionRow label="All 42 runs" opens="screen" onPress={() => {}} />
        </RowCard>
        <View style={{ width: 328 }}>
          <MenuTiles width={328}>
            <MenuTile
              symbol="autopilots"
              title="Auto"
              state={{ parts: ['1 failed', '1 stopped'], mark: 'failed' }}
              onPress={() => {}}
            />
            <MenuTile
              symbol="autopilots"
              title="Auto"
              state={{ parts: ['Waiting', 'until 1 Jan'], mark: 'held' }}
              onPress={() => {}}
            />
          </MenuTiles>
        </View>
      </Section>

      <Section title="Summary of a group">
        <SummaryGroup title="Needs attention" count={7} all={{ label: 'All 7', onPress: () => {} }}>
          <SummaryRow
            name="Builder, needs attention, runtime offline, 2 tasks waiting, 12 min"
            title="Builder"
            lead={<AgentAvatar size="row" />}
            line={{ kind: 'warning', text: 'Runtime offline · 2 tasks waiting', aside: '12 min' }}
            last={false}
            onPress={() => {}}
          />
          <SummaryRow
            name="Tester, needs attention"
            title="Tester"
            lead={<AgentAvatar size="row" />}
            last
            onPress={() => {}}
          />
        </SummaryGroup>
        <SummaryGroup title="Computers offline" count={1}>
          <SummaryRow
            name="Studio Mac, offline, last seen 09:12, 2 agents cannot start"
            title="Studio Mac"
            lead={<ComputerMark />}
            line={{ kind: 'saved', text: 'Last seen 09:12 · 2 agents cannot start' }}
            last
            onPress={() => {}}
          />
        </SummaryGroup>
        <SummaryNote
          kind="clear"
          title="Nothing needs attention"
          body="No agent is working · 4 computers online"
        />
        <SummaryNote kind="saved" title="Nothing needs attention" />
        <SummaryNote kind="unsure" title="Some agents or computers could not be shown" />
      </Section>

      <Squads />

      <Section title="Computers">
        <FactTiles>
          <CountTile state="online" count={1} />
          <CountTile state="offline" count={1} />
        </FactTiles>
        <ComputerCard
          name="build-box"
          owner="You"
          state="offline"
          seen="last seen yesterday, 06:02 PM"
          tools={['Antigravity', 'Claude', 'Codex']}
          agents="2 agents cannot start"
          onPress={() => {}}
        />
        <ComputerCard
          name="studio-mac-with-a-long-name.example.org"
          state="online"
          tools={['Claude']}
          agents="2 working · 3 agents"
          onPress={() => {}}
        />
        <ComputerStatus
          state="offline"
          name="build-box"
          seen="Last seen today at 09:12"
          effect={{
            title: 'Its agents cannot start',
            body: 'They start again when this computer is back online.',
          }}
        />
        <ComputerStatus state="online" name="studio-mac" />
        <EntryRows
          entries={[
            {
              id: 'claude',
              label: 'Claude, 2.1.340, Offline',
              leading: <RuntimeMark kind="claude" size="row" />,
              title: 'Claude',
              below: (
                <Text variant="footnote" color="textSecondary">
                  2.1.340
                </Text>
              ),
              aside: <StateLabel state="offline" />,
            },
            {
              id: 'amp',
              label: 'Amp, Unknown',
              leading: <RuntimeMark kind="amp" size="row" />,
              title: 'Amp',
              aside: <StateLabel state="unknown" />,
              onPress: () => {},
            },
          ]}
        />
        <FactTiles>
          <FactTile about="version" label="Multica version" value="0.17.3" />
          <FactTile about="owner" label="Owner" value="You" />
        </FactTiles>
      </Section>

      <Section title="Skills">
        <SkillHeading name="commit" line="Skill · 3 agents" />
        <SkillFileHeading name="references/titles.md" line="In commit" />
        <View>
          <FileRow path="references/titles.md" first last={false} onPress={() => {}} />
          <FileRow path="scripts/check.sh" first={false} last onPress={() => {}} />
        </View>
        <View>
          {skillText.map((block, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the blocks of one text never move
            <MarkdownBlock key={index} block={block} links={skillLinks} />
          ))}
        </View>
        {skillCards.map(({ state, ...card }) => (
          <View key={state} style={styles.section}>
            <Text variant="footnote" color="textSecondary">
              {state}
            </Text>
            <SkillCard {...card} onPress={() => {}} />
          </View>
        ))}
        {skillRowCards.map(({ state, rows }) => (
          <View key={state} style={styles.section}>
            <Text variant="footnote" color="textSecondary">
              {state}
            </Text>
            <SkillRows rows={rows} />
          </View>
        ))}
      </Section>

      <Section title="Statuses">
        <StatusLabel status="working" />
        <StatusLabel status="idle" />
        <StatusLabel status="failed" />
        <StatusLabel status="offline" />
        <StatusLabel status="blocked" />
        <StatusLabel status="unknown" />
        <StatusLabel status="waiting" />
      </Section>

      <StateMarks />

      <References />

      <Section title="Work">
        <View>
          <NoteLine kind="working" text="APP-31 · Add a sign out row" aside="+2 · 12 min" />
          <NoteLine
            kind="warning"
            text="A reason that goes on to a second line, and is cut there when it is too long for both, while its time beside it stays whole"
            aside="38 min"
          />
          <NoteLine kind="saved" text="APP-31 · Add a sign out row" />
        </View>
        <WorkCard
          kind="running"
          items={[
            {
              id: 'run',
              short: 'APP-31',
              title: 'Add a sign out row',
              detail: 'Running · started 12 min ago',
            },
          ]}
        />
        <WorkCard
          kind="waiting"
          items={['APP-28', 'APP-26'].map((name) => ({
            id: name,
            short: name,
            title: 'A piece of work that waits for its turn, with a title of more than one line',
            detail: 'Waiting 38 min',
          }))}
        />
        <WorkCard
          kind="unknown"
          items={[{ id: 'odd', title: 'Chat', detail: 'Unknown state · created 3 min ago' }]}
        />
        <WorkCardLoading label="Loading work" />
        <PlaceholderBar width="40%" variant="title" />
      </Section>

      <Section title="Steps">
        <StepLine steps={['Server', 'Email', 'Code']} active={0} />
        <StepLine steps={['Server', 'Email', 'Code']} active={2} />
        <Checks
          title="Checks"
          steps={[
            { name: 'Reach the server', state: 'passed' },
            { name: 'Secure connection', state: 'not-encrypted', fact: 'Plain HTTP' },
            { name: 'Read the version', state: 'running' },
            { name: 'Check the version', state: 'waiting' },
          ]}
        />
        <Checks
          title="Failed checks"
          steps={[
            { name: 'Sign-in methods', state: 'failed', fact: 'No answer from the server' },
            { name: 'Workspaces', state: 'not-run' },
          ]}
        />
        <Checks
          title="Checks with a sign-in"
          ran="Ran today at 09:41"
          steps={[
            { name: 'Multica identity', state: 'passed', fact: 'Multica v0.16.0' },
            { name: 'Accepted sign-in', state: 'accepted', fact: 'Ada Moreno' },
            { name: 'Ended sign-in', state: 'ended', fact: 'The server refused it' },
          ]}
        />
      </Section>

      <DayBarCharts />

      <Histories />

      <Section title="Messages">
        <Message
          kind="error"
          title="The server cannot be reached."
          body="Check your connection, then try again."
          actions={<Button kind="secondary" label="Try again" onPress={() => {}} />}
        />
        <Message
          kind="warning"
          title="Offline"
          body="Showing agents from 09:41. They may have changed."
        />
        <Message kind="success" title="Multica found">
          <Text variant="subhead" color="textSecondary">
            Server reached · Multica v0.16.0
          </Text>
        </Message>
        <Message
          kind="not-encrypted"
          title="Not encrypted"
          body="Anyone on the network could read what you send."
        />
        <Message kind="notice" body="Code sent to you@example.com." />
        <Message
          kind="notice"
          title="Signed out"
          body="You signed out of this server."
          onDismiss={() => {}}
        />
      </Section>

      <Connections />

      <Navigation />

      <Records />

      <Toasts />

      <Prompts />

      <Section title="Waiting and dates">
        <DatedLine
          loadTime="Loaded at 09:41"
          refreshing={refreshing}
          taskText="Refreshing agents"
        />
        <Waiting mode="area" text="Loading agents" />
        <Waiting mode="line" text="Loading more" />
      </Section>
    </ScrollView>
  );
};

export default Catalogue;

const styles = StyleSheet.create({
  overPage: { position: 'absolute', bottom: space[4], left: 0, right: 0 },
  page: { padding: space[4], gap: space[8] },
  section: { gap: space[3] },
  row: { flexDirection: 'row', gap: space[2] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chart: { flexGrow: 1 },
  sentence: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[1] },
  word: { paddingVertical: space[1] },
  fullWidth: { width: '100%' },
  markRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  markName: { flex: 1 },
  marks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    padding: space[1],
    borderRadius: radius.tile,
  },
  swatches: { gap: space[1] },
  swatch: {
    width: space[12],
    height: space[12],
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  chip: { width: space[6], height: space[6], borderRadius: space[1] },
});

/** A picture of its own, so that the catalogue needs no server: two colours, one over the other. */
const catalogueImage = 'data:image/gif;base64,R0lGODlhAQACAPAAAEiQ2PC0PCwAAAAAAQACAAACAkQKADs=';
const catalogueBox = imageBox({ width: 240, height: 160 }, { width: 240, screenHeight: 800 });

/** An image in each state, all in the same box. */
const MessageImages = () => (
  <>
    {(
      [
        { is: 'loading', text: 'Loading image' },
        { is: 'loaded', uri: catalogueImage },
        {
          is: 'failed',
          text: 'This image is not loaded. It needs a connection.',
          again: { label: 'Try again', onPress: () => {} },
        },
        { is: 'failed', text: 'This image is no longer available to you.', again: undefined },
      ] as const
    ).map((shown, index) => (
      <MessageImage
        // biome-ignore lint/suspicious/noArrayIndexKey: the states never move
        key={index}
        {...catalogueBox}
        name="slowest-tests.png"
        openLabel="Open image, slowest-tests.png"
        shown={shown}
        onOpen={() => {}}
        onBroken={() => {}}
      />
    ))}
    <View style={{ height: 280 }}>
      <ZoomableImage
        uri={catalogueImage}
        name="slowest-tests.png"
        size={{ width: 240, height: 160 }}
        onBroken={() => {}}
      />
    </View>
  </>
);

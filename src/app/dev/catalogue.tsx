import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AgentAvatar, Avatar } from '../../design/avatar';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { ChoiceCard } from '../../design/choice-card';
import { CodeField } from '../../design/code-field';
import { DatedLine } from '../../design/dated-line';
import { BackButton, RefreshButton } from '../../design/icon-button';
import { Link, TextAction } from '../../design/link';
import { Message } from '../../design/message';
import { shownOn } from '../../design/palette';
import { DetailRow, NavigationRow, SelectableRow } from '../../design/rows';
import { Segmented } from '../../design/segmented';
import { space } from '../../design/space';
import { Checks, StatusLabel } from '../../design/status';
import { StepLine } from '../../design/step-line';
import { Text, type TextStyleName, textStyles } from '../../design/text';
import { TextField } from '../../design/text-field';
import { useTheme } from '../../design/theme';
import { type ToastOptions, ToastStrip, useToast } from '../../design/toast';

// The design system's catalogue (adr-016): every control and display element in its states, in the phone's own
// light or dark appearance, so the design-system checks run on one screen. Development builds, and the
// device-test build that `android-build` bundles with EXPO_PUBLIC_CATALOGUE=1 for the `catalogue` journey. The bundler
// inlines the variable, so a store build, made without it, has no way in. The navigator registers the screen, and About shows its row, under this one gate.
export const catalogueIncluded = () => __DEV__ || process.env.EXPO_PUBLIC_CATALOGUE === '1';

const Section = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <View style={styles.section}>
    <Text variant="heading">{title}</Text>
    {children}
  </View>
);

const styleNames = Object.keys(textStyles) as ReadonlyArray<TextStyleName>;

// Every text style, and every palette member with a contrast target drawn on each surface it is measured on, from the
// palette's own `shownOn` list so a new entry appears here without an edit.
const Foundations = () => {
  const { colors } = useTheme();
  return (
    <Section title="Foundations">
      {styleNames.map((name) => (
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

const Catalogue = () => {
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [address, setAddress] = useState('');
  const [method, setMethod] = useState<'code' | 'token'>('code');
  const [token, setToken] = useState('');
  const [tokenError, setTokenError] = useState<string | undefined>('Paste a token.');
  const [selected, setSelected] = useState('Selectrica');
  const run = (set: (on: boolean) => void) => () => {
    set(true);
    setTimeout(() => set(false), 3000);
  };
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text variant="title">Design system</Text>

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
      </Section>

      <CodeFields />

      <Section title="Rows">
        <View>
          {['Selectrica', 'Personal'].map((name) => (
            <SelectableRow
              key={name}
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
        <View style={styles.row}>
          <AgentAvatar size="row" />
          <AgentAvatar size="row" emoji="🦊" />
          <AgentAvatar size="detail" />
          <AgentAvatar size="detail" emoji="🦊" />
        </View>
        <DetailRow label="Server version" value="v0.4.2" />
        <ChoiceCard symbol="cloud" title="Multica Cloud" line="multica.ai" onPress={() => {}} />
        <ChoiceCard
          symbol="server"
          title="Self-hosted"
          line="A server your team runs"
          onPress={() => {}}
          disabled
        />
        <ChoiceCard symbol="agents" title="Agents" line="5 agents · 2 working" onPress={() => {}} />
        <ChoiceCard symbol="agents" title="Agents" line={undefined} onPress={() => {}} />
      </Section>

      <Section title="Statuses">
        <StatusLabel status="working" />
        <StatusLabel status="idle" />
        <StatusLabel status="failed" />
        <StatusLabel status="offline" />
        <StatusLabel status="blocked" />
        <StatusLabel status="unknown" />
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
      </Section>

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
          <Text variant="headline">https://multica.example.com</Text>
        </Message>
        <Message kind="notice" body="Code sent to you@example.com." />
        <Message
          kind="notice"
          title="Signed out"
          body="You signed out of this server."
          onDismiss={() => {}}
        />
      </Section>

      <Toasts />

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
  page: { padding: space[4], gap: space[8] },
  section: { gap: space[3] },
  row: { flexDirection: 'row', gap: space[2] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  fullWidth: { width: '100%' },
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

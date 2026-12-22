import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { ChoiceCard } from '../../design/choice-card';
import { DatedLine } from '../../design/dated-line';
import { BackButton, RefreshButton } from '../../design/icon-button';
import { Link } from '../../design/link';
import { Message } from '../../design/message';
import { shownOn } from '../../design/palette';
import { DetailRow, NavigationRow, SelectableRow } from '../../design/rows';
import { space } from '../../design/space';
import { Checks, StatusLabel } from '../../design/status';
import { StepLine } from '../../design/step-line';
import { Text, type TextStyleName, textStyles } from '../../design/text';
import { TextField } from '../../design/text-field';
import { useTheme } from '../../design/theme';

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

const Catalogue = () => {
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | undefined>(
    'That code is not right. Check it and try again.',
  );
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
        <View style={styles.row}>
          <BackButton onPress={() => {}} />
          <RefreshButton name="Refresh agents" onPress={run(setRefreshing)} busy={refreshing} />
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
          label="Code"
          kind="code"
          value={code}
          onChangeText={(text) => {
            setCode(text);
            setCodeError(undefined);
          }}
          error={codeError}
        />
        <TextField
          label="Email"
          kind="email"
          value="you@example.com"
          onChangeText={() => {}}
          disabled
        />
      </Section>

      <Section title="Rows">
        <View>
          {['Selectrica', 'Personal'].map((name) => (
            <SelectableRow
              key={name}
              title={name}
              subtitle="Workspace"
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
        <DetailRow label="Server version" value="v0.4.2" />
        <ChoiceCard symbol="cloud" title="Multica Cloud" line="multica.ai" onPress={() => {}} />
        <ChoiceCard
          symbol="server"
          title="Self-hosted"
          line="A server your team runs"
          onPress={() => {}}
          disabled
        />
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

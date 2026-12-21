import { Stack } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { DatedLine } from '../../design/dated-line';
import { BackButton, RefreshButton } from '../../design/icon-button';
import { Link } from '../../design/link';
import { Message } from '../../design/message';
import { DetailRow, NavigationRow, SelectableRow } from '../../design/rows';
import { space } from '../../design/space';
import { StatusLabel, Step } from '../../design/status';
import { Text } from '../../design/text';
import { TextField } from '../../design/text-field';

// The design system's catalogue (adr-016): every control and display element in its states, in the phone's own
// appearance, contrast and text size, so the design-system checks run on one screen. Development builds only.

const Section = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <View style={styles.section}>
    <Text variant="heading">{title}</Text>
    {children}
  </View>
);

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
      <Stack.Screen options={{ title: 'Catalogue' }} />
      <Text variant="title">Design system</Text>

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
          <RefreshButton
            name="Refresh agents"
            onPress={run(setRefreshing)}
            busy={refreshing}
            taskText="Refreshing agents"
          />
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
        <Step index={1} count={6} name="Reach the server" state="passed" />
        <Step index={2} count={6} name="Secure connection" state="not-encrypted" />
        <Step index={3} count={6} name="Read the version" state="running" />
        <Step index={4} count={6} name="Check the version" state="waiting" />
        <Step index={5} count={6} name="Sign-in methods" state="failed" />
        <Step index={6} count={6} name="Workspaces" state="not-run" />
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

// A release build shows nothing here.
export default function CatalogueRoute() {
  return __DEV__ ? <Catalogue /> : null;
}

const styles = StyleSheet.create({
  page: { padding: space[4], gap: space[8] },
  section: { gap: space[3] },
  row: { flexDirection: 'row', gap: space[2] },
});

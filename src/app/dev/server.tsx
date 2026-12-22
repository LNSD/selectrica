import { useAtomRefresh, useAtomValue } from '@effect/atom-react';
import { Effect, Option } from 'effect';
import { RefreshControl, ScrollView, View } from 'react-native';
import { type Capabilities, capabilityNames, readCapabilities } from '../../client/capabilities';
import { Server } from '../../client/server';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { appRuntime } from '../../runtime/runtime';
import { capabilityLabels, supportedText, tooOldText } from '../request-state/messages';
import { isRefreshing, RequestView, useRefreshGate } from '../request-state/request-view';

// Development-only proof that a screen runs a client call and shows its states (adr-004 decisions 24 and 26).
// Remove it when the first feature screen replaces it.

const serverCheck = appRuntime.atom(
  Effect.gen(function* () {
    const capabilities = yield* readCapabilities;
    const session = yield* (yield* Server).current;
    return { url: session.url, capabilities };
  }),
);

const Content = ({
  url,
  capabilities,
}: {
  readonly url: string;
  readonly capabilities: Capabilities;
}) => (
  <View style={{ gap: space[3] }}>
    <Text>Server: {url}</Text>
    <Text>Version: {Option.getOrElse(capabilities.serverVersion, () => 'not reported')}</Text>
    {capabilityNames.map((name) => (
      <View key={name}>
        <Text>{capabilityLabels[name]}</Text>
        <Text>{capabilities.supports[name] ? supportedText : tooOldText}</Text>
      </View>
    ))}
  </View>
);

const ServerCheck = () => {
  const result = useAtomValue(serverCheck);
  const refresh = useAtomRefresh(serverCheck);
  const gate = useRefreshGate(result, refresh);
  return (
    <ScrollView
      contentContainerStyle={{ padding: space[4] }}
      refreshControl={
        <RefreshControl refreshing={isRefreshing(result)} onRefresh={gate.refreshUnlessWaiting} />
      }
    >
      {/* Until the sign-in feature lands, signing in again reads the server again. */}
      <RequestView result={result} gate={gate} onSignInAgain={refresh}>
        {(content) => <Content {...content} />}
      </RequestView>
    </ScrollView>
  );
};

export default ServerCheck;

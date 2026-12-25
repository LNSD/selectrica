import { useNavigation } from '@react-navigation/native';
import { Image, StyleSheet, View } from 'react-native';
import { cloudUrl } from '../../client/server';
import { Button } from '../../design/button';
import { ChoiceCard } from '../../design/choice-card';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { aboutTitle } from '../about';
import { ScreenScroll } from '../screen-scroll';
import { useChooseServer } from './choose-server';
import { notSaved } from './messages';

const logo = require('../../../assets/images/logo-rounded.png');

/** Its title in the app bar, also where Home shows it in place. */
export const welcomeTitle = 'Selectrica';

/**
 * Where a fresh install opens: one question, answered with one tap (prd-007, "Connect and sign in"). Multica Cloud is
 * the server from the tap and opens sign-in unchecked; Self-hosted opens the server step. Nothing is sent from here.
 */
export const WelcomeScreen = () => {
  const navigation = useNavigation();
  const { saving, unsaved, chooseAndOpen, clearUnsaved } = useChooseServer();
  return (
    <ScreenScroll gap={space[6]}>
      <Image source={logo} style={styles.logo} accessibilityLabel="Multica" />
      <View style={styles.question}>
        <Text variant="heading">Connect to Multica</Text>
        <Text>Where is your Multica?</Text>
      </View>
      <View style={styles.choices}>
        <ChoiceCard
          symbol="cloud"
          title="Multica Cloud"
          line="multica.ai"
          disabled={saving}
          onPress={() => chooseAndOpen(cloudUrl)}
        />
        <ChoiceCard
          symbol="server"
          title="Self-hosted"
          line="A server you or your team run"
          disabled={saving}
          onPress={() => {
            clearUnsaved();
            navigation.navigate('SelfHosted');
          }}
        />
        <Text variant="footnote" color="textSecondary">
          Nothing is sent until you choose.
        </Text>
      </View>
      {unsaved === undefined ? null : (
        <Message
          kind="error"
          title={notSaved.title}
          body={notSaved.cloud}
          actions={
            <Button kind="secondary" label="Try again" onPress={() => chooseAndOpen(unsaved)} />
          }
        />
      )}
      <NavigationRow title={aboutTitle} onPress={() => navigation.navigate('About')} />
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  logo: { width: 64, height: 64 },
  question: { gap: space[1] },
  choices: { gap: space[3] },
});

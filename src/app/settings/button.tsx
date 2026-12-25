import { useNavigation } from '@react-navigation/native';
import { ChoiceCard } from '../../design/choice-card';
import { MenuTile } from '../../design/menu-tile';
import { cardState } from '../../design/status-card';
import { useConnectionStatus } from '../connection/view';
import { NothingYet } from '../launch-screen';
import { settingsTitle } from './messages';

/** The connection's state, in the word of the Connection row on Settings. */
const useStateWord = () => {
  const status = useConnectionStatus();
  return status === undefined ? undefined : cardState[status.state].title;
};

/** Home's way to Settings when it has no workspace to show. */
export const SettingsButton = () => {
  const navigation = useNavigation();
  const word = useStateWord();
  return (
    <>
      <ChoiceCard
        symbol="settings"
        title={settingsTitle}
        line={word}
        onPress={() => navigation.navigate('Settings')}
      />
      {word === undefined ? <NothingYet /> : null}
    </>
  );
};

/** Home's way to Settings, as the last of its tiles. */
export const SettingsTile = () => {
  const navigation = useNavigation();
  const word = useStateWord();
  return (
    <>
      <MenuTile
        symbol="settings"
        title={settingsTitle}
        state={word === undefined ? 'unknown' : { parts: [word] }}
        onPress={() => navigation.navigate('Settings')}
      />
      {word === undefined ? <NothingYet /> : null}
    </>
  );
};

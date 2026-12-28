import { useNavigation } from '@react-navigation/native';
import { ChoiceCard } from '../../design/choice-card';
import { cardState } from '../../design/status-card';
import { useConnectionStatus } from '../connection/view';
import { NothingYet } from '../launch-screen';
import { settingsTitle } from './messages';

/** The connection's state, in the word of the Connection row on Settings. */
export const useStateWord = () => {
  const status = useConnectionStatus();
  return status === undefined ? undefined : cardState[status.state].title;
};

/** The way to Settings when there is no workspace to show, and so no menu. */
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

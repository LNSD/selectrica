import { useNavigation } from '@react-navigation/native';
import { ChoiceCard } from '../../design/choice-card';
import { cardState } from '../../design/status-card';
import { useConnectionStatus } from '../connection/view';
import { NothingYet } from '../launch-screen';
import { settingsTitle } from './messages';

/** Home's way to Settings, with the connection's state in the word of the Connection row there. */
export const SettingsButton = () => {
  const navigation = useNavigation();
  const status = useConnectionStatus();
  return (
    <>
      <ChoiceCard
        symbol="settings"
        title={settingsTitle}
        line={status === undefined ? undefined : cardState[status.state].title}
        onPress={() => navigation.navigate('Settings')}
      />
      {status === undefined ? <NothingYet /> : null}
    </>
  );
};

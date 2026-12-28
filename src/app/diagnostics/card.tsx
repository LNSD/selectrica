import { useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { StripCard } from '../../design/outcome-strip';
import { countText, diagnosticsTitle } from './messages';
import { countOf, outcomesOf, shownEntries } from './shown';
import { liveRecord } from './view';

/** The record in one strip and a count, which opens it. */
export const DiagnosticsCard = () => {
  const navigation = useNavigation();
  const record = useAtomValue(liveRecord);
  const shown = AsyncResult.isSuccess(record) ? shownEntries(record.value.entries) : [];
  return (
    <StripCard
      title={diagnosticsTitle}
      line={countText(countOf(shown))}
      outcomes={outcomesOf(shown)}
      onPress={() => navigation.navigate('Diagnostics')}
    />
  );
};

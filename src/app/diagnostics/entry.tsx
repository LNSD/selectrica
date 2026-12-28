import { useAtomValue } from '@effect/atom-react';
import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { DateTime, Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useLayoutEffect } from 'react';
import type { RequestEntry } from '../../client/activity';
import { parameters } from '../../client/parameters';
import { setupLimit } from '../../client/server-check';
import { FactTile, FactTiles } from '../../design/fact-tile';
import { Text } from '../../design/text';
import { OutcomeCard, Tries } from '../../design/tries';
import { NothingYet } from '../launch-screen';
import { timeOfDay } from '../request-state/messages';
import { ScreenScroll } from '../screen-scroll';
import { SignedIn } from '../signed-in';
import { useCopy } from './copy';
import {
  appPlace,
  appTitle,
  checkNote,
  copyIdName,
  goneText,
  idCopiedText,
  noAnswerText,
  nothingSentText,
  phoneTitle,
  requestIdLabel,
  statusText,
  timingText,
  tookText,
  triesNote,
  triesTitle,
  tryName,
} from './messages';
import { networkFact, type ShownEntry, shownEntries, tryOf } from './shown';
import { openedRecord } from './view';

/**
 * One entry of the record as the Diagnostics screen under it read it. For a request it is the one place on screen with a
 * status code and the IDs that find it in the server's log.
 */
export default function DiagnosticsEntry({ route }: StaticScreenProps<{ readonly entry: string }>) {
  return <SignedIn>{() => <Loaded place={route.params.entry} />}</SignedIn>;
}

const Loaded = ({ place }: { readonly place: string }) => {
  const record = useAtomValue(openedRecord);
  if (!AsyncResult.isSuccess(record)) return <NothingYet />;
  const shown = shownEntries(record.value.entries).find((entry) => String(entry.place) === place);
  // Only a link opened from outside can name an entry that is not there.
  return shown === undefined ? (
    <ScreenScroll>
      <Text>{goneText}</Text>
    </ScreenScroll>
  ) : (
    <Detail shown={shown} />
  );
};

const Detail = ({
  shown: { entry, at, title, sentences, run },
}: {
  readonly shown: ShownEntry;
}) => {
  const navigation = useNavigation();
  useLayoutEffect(() => navigation.setOptions({ title }), [navigation, title]);
  const day = new Date(at).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return (
    <ScreenScroll>
      <OutcomeCard
        outcome={run?.outcome}
        words={sentences.length === 0 ? title : sentences.join('. ')}
        when={`${day}, ${timeOfDay(DateTime.makeUnsafe(at))}`}
      />
      {entry._tag === 'Request' ? <Request entry={entry} /> : null}
      {entry._tag === 'ServerCheck' ? (
        <Text variant="subhead" color="textSecondary">
          {checkNote(tookText(entry.duration), setupLimit)}
        </Text>
      ) : null}
    </ScreenScroll>
  );
};

const Request = ({ entry: { tries, duration, phone } }: { readonly entry: RequestEntry }) => {
  const copy = useCopy();
  return (
    <>
      {tries.length === 0 ? (
        <Text>{nothingSentText}</Text>
      ) : (
        <Tries
          title={triesTitle}
          tries={tries.map(tryOf).map((one, index) => ({
            name: tryName(index + 1),
            answer: Option.match(one.status, { onNone: () => noAnswerText, onSome: statusText }),
            outcome: one.outcome,
            share: one.share,
            timing: timingText(
              timeOfDay(DateTime.makeUnsafe(one.at)),
              one.how,
              tookText(one.duration),
            ),
            id: one.id,
          }))}
          idLabel={requestIdLabel}
          copyName={copyIdName}
          onCopy={(id) => void copy(id, idCopiedText)}
          note={triesNote(tries.length, tookText(duration), parameters.attemptLimit)}
        />
      )}
      <FactTiles>
        <FactTile about="network" label={phoneTitle} {...networkFact(phone)} />
        <FactTile about="app" label={appTitle} {...appPlace[phone.app]} />
      </FactTiles>
    </>
  );
};

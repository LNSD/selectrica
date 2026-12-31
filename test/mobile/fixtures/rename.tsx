import { useNavigation } from '@react-navigation/native';
import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import * as Atom from 'effect/reactivity/Atom';
import { View } from 'react-native';
import { ActionButton, ActionStanding } from '../../../src/app/actions/standing';
import { actionAtoms, useAction } from '../../../src/app/actions/view';
import { useChosen } from '../../../src/app/workspace/page';
import { sendKeyedSignedIn, sendSignedIn } from '../../../src/client/call';
import { TextField } from '../../../src/design/text-field';
import { appRuntime } from '../../../src/runtime/runtime';
import { type ActionDefinition, makeAction } from '../../../src/services/action';
import type { PlaceId } from '../../../src/services/workspace-list';

// Routes used only by the screen tests: a screen that makes a change, on a stub route that recognises a repeat and on one
// that does not. The app has no such screen yet.

const Reply = Schema.Struct({ ok: Schema.Boolean });
const common = {
  past: 'saved' as const,
  initial: '',
  isReady: (input: string) => input.trim() !== '',
  isSame: (a: string, b: string) => a === b,
};
const asked = (path: string, input: string) =>
  HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(path), { input });

/** Leads to where the change would show, which About stands for. */
export const lookLabel = 'Look for it';
export const keylessPath = '/api/stub/keyless';
export const keyedPath = '/api/stub/keyed';

const keyless: ActionDefinition<string> = {
  ...common,
  name: 'Rename the agent',
  repeats: 'make-another',
  send: (_, input) =>
    sendSignedIn('start chat', asked(keylessPath, input), Reply, { userEntered: true }),
};
const keyed: ActionDefinition<string> = {
  ...common,
  name: 'Add a note',
  repeats: 'recognised-by-key',
  send: (_, input, key) =>
    sendKeyedSignedIn('start chat', asked(keyedPath, input), key, Reply, { userEntered: true }),
};

// A feature makes its action in a service's layer. Kept alive, an atom lives as long as the app as well.
const atomsOf = (definition: ActionDefinition<string>) =>
  actionAtoms(Atom.keepAlive(appRuntime.atom(makeAction(definition))));
const renameAtoms = atomsOf(keyless);
const noteAtoms = atomsOf(keyed);

const Form = ({
  atoms,
  place,
}: {
  readonly atoms: typeof renameAtoms;
  readonly place: PlaceId;
}) => {
  const navigation = useNavigation();
  const action = useAction(atoms, place, 'atlas');
  if (action === undefined) return null;
  return (
    <View>
      <TextField label="Name" value={action.input} onChangeText={action.write} />
      <ActionStanding
        standing={action.standing}
        look={{ label: lookLabel, onPress: () => navigation.navigate('About') }}
        onSendAgain={action.startChecked}
        onSaved={action.settle}
      />
      <ActionButton
        label="Save"
        runningText="Saving"
        isRunning={action.standing.is === 'running'}
        onPress={action.start}
      />
    </View>
  );
};

const screenOf = (atoms: typeof renameAtoms) => () => {
  const { place } = usePlace();
  return place === undefined ? null : <Form atoms={atoms} place={place} />;
};

const usePlace = (): { readonly place: PlaceId | undefined } => {
  const { view, chosen } = useChosen();
  return {
    place:
      view?.status === 'ready' && chosen !== undefined
        ? { owner: view.owner, workspace: chosen.id, generation: 0 }
        : undefined,
  };
};

export const actionScreens = {
  'fixtures/rename': screenOf(renameAtoms),
  'fixtures/note': screenOf(noteAtoms),
};

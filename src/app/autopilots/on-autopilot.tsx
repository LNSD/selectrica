import { useAtomValue } from '@effect/atom-react';
import { StackActions, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import type { ComponentProps, ReactNode } from 'react';
import { View } from 'react-native';
import { AgentId } from '../../client/agents';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import type { AutopilotCopy, KeptAutopilot } from '../../services/autopilots';
import type { Listed } from '../../services/workspace';
import type { ReadyList } from '../../services/workspace-list';
import { NothingYet } from '../launch-screen';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { ScreenScroll } from '../screen-scroll';
import { SignedIn } from '../signed-in';
import { type Under, useUnder } from '../workspace/under';
import { tryWorkspacesAgain, workspaceView } from '../workspace/view';
import { loadingAutopilotsText, notAvailable, notLoadedText } from './messages';
import {
  autopilotGoneText,
  autopilotUnreadableText,
  backToAutopilotsLabel,
  type Runner,
} from './page-messages';
import type { Reading } from './standing';
import { tryAutopilotsAgain, useAutopilotsOf, useNames } from './view';

const under: ReadonlyArray<Under> = ['Home', 'Autopilots'];

/** What a screen about one autopilot is given to draw. */
export interface OnAutopilotShown {
  readonly autopilot: KeptAutopilot;
  /** The list that holds it, and what it is read against. */
  readonly list: ReadyList<AutopilotCopy>;
  readonly reading: Reading;
  readonly workspace: Listed;
  readonly runner: Runner;
  /** That the phone cannot read the sign-in; null when it can. */
  readonly notice: ReactNode;
}

/**
 * A screen about one autopilot of the chosen workspace, as its list has it, or what stands in its place while the list
 * is missing or no longer holds it. It opens from the list with no wait.
 */
export const OnAutopilot = ({
  id,
  children,
}: {
  readonly id: string;
  readonly children: (shown: OnAutopilotShown) => ReactNode;
}) => (
  <SignedIn>
    {({ notice }) => (
      <Chosen id={id} notice={notice}>
        {children}
      </Chosen>
    )}
  </SignedIn>
);

type Props = Pick<ComponentProps<typeof OnAutopilot>, 'id' | 'children'> & {
  readonly notice: ReactNode;
};

/** Waits for the phone to say which workspace is chosen, whose autopilot this is. */
const Chosen = (props: Props) => {
  useUnder(under);
  const result = useAtomValue(workspaceView);
  if (!AsyncResult.isSuccess(result) || result.value.status !== 'ready') return <NothingYet />;
  const { snapshot, failure, refreshing } = result.value;
  if (Option.isNone(snapshot))
    return (
      <ScreenScroll>
        {props.notice}
        <ListNotLoaded
          of={{ failure, refreshing }}
          tryAgain={tryWorkspacesAgain}
          loadingText={loadingAutopilotsText}
          notLoadedText={notLoadedText}
        />
      </ScreenScroll>
    );
  return Option.match(snapshot.value.chosen, {
    // The account has no workspace any more.
    onNone: () => (
      <ScreenScroll>
        {props.notice}
        <Gone title={autopilotGoneText} />
      </ScreenScroll>
    ),
    onSome: (workspace) => <InList key={workspace.id} workspace={workspace} {...props} />,
  });
};

/** Who runs an autopilot. The kind the server gives says what its ID is of. */
const runnerOf = (sent: KeptAutopilot['runner'], name: string | undefined): Runner => {
  switch (sent?.kind) {
    case 'agent':
      return { kind: 'agent', id: AgentId.make(sent.id), name };
    case 'squad':
      return { kind: 'squad', id: sent.id, name };
    default:
      return { kind: 'unknown', name };
  }
};

const InList = ({ workspace, id, notice, children }: Props & { readonly workspace: Listed }) => {
  const { ready, refused, copy, readingOf } = useAutopilotsOf(workspace.id);
  const nameOf = useNames(workspace.id);
  if (ready === undefined) return <NothingYet />;
  const autopilot = refused ? undefined : copy?.autopilots.find((listed) => listed.id === id);
  if (copy !== undefined && autopilot !== undefined) {
    const { runner } = autopilot;
    return children({
      autopilot,
      list: ready,
      reading: readingOf(copy),
      workspace,
      runner: runnerOf(runner, nameOf(runner)),
      notice,
    });
  }
  return (
    <ScreenScroll>
      {notice}
      {refused ? (
        <Gone title={notAvailable.body} />
      ) : copy === undefined || ready.refreshing ? (
        <ListNotLoaded
          of={ready}
          tryAgain={tryAutopilotsAgain}
          loadingText={loadingAutopilotsText}
          notLoadedText={notLoadedText}
        />
      ) : (
        <Gone title={copy.unreadable > 0 ? autopilotUnreadableText : autopilotGoneText} />
      )}
    </ScreenScroll>
  );
};

/** In place of an autopilot there is nothing to show of. The person goes back when they choose. */
const Gone = ({ title }: { readonly title: string }) => {
  const navigation = useNavigation();
  return (
    <View role="alert">
      <Message
        kind="notice"
        title={title}
        actions={
          <Button
            kind="secondary"
            label={backToAutopilotsLabel}
            onPress={() => navigation.dispatch(StackActions.popTo('Autopilots'))}
          />
        }
      />
    </View>
  );
};

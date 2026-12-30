import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useIsFocused } from '@react-navigation/native';
import { Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { type ComponentProps, type ReactNode, useCallback, useEffect, useState } from 'react';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  type ConnectionNotice,
  type NoticePill,
  spokenNotice,
} from '../../design/connection-notice';
import { space } from '../../design/space';
import { isProblem, type Problem } from '../../services/connection-status';
import { signInAgainLabel, tryAgainLabel } from '../request-state/messages';
import { openPrompt, sessionView } from '../session';
import { useReportBar } from '../toasts';
import { problemDetail, tryingText } from './messages';
import { ToldProblemContext, toldConnected, tryAgain, useConnectionStatus } from './view';

/** What the notice says now, for the account in use; nothing without one. */
const useNotice = (onOpen: () => void): ConnectionNotice | undefined => {
  const status = useConnectionStatus();
  const session = useAtomValue(sessionView);
  const retry = useAtomSet(tryAgain);
  const signIn = useAtomSet(openPrompt);
  if (status === undefined || !AsyncResult.isSuccess(session)) return undefined;
  const { value } = session;
  const inUse =
    value.status === 'signed-in' || (value.status === 'signed-out' && Option.isSome(value.account));
  if (!inUse) return undefined;
  const { verdict, retrying } = status;
  if (verdict === 'connected') return { form: verdict };
  if (!isProblem(verdict)) return undefined;
  return {
    form: verdict,
    detail: problemDetail(verdict, value.url),
    // Signed out, the notice already says all there is and holds the one step.
    onOpen: verdict === 'signed-out' ? undefined : onOpen,
    action:
      verdict === 'signed-out'
        ? { label: signInAgainLabel, onPress: () => signIn() }
        : {
            label: tryAgainLabel,
            onPress: () => retry(),
            busy: retrying,
            taskText: tryingText,
          },
  };
};

/**
 * The connection notice for whatever holds it at the bottom of a screen: `shown` is for the cap or the pill, `height` is
 * what that takes, 0 with none, and `problem` is what it tells, for the rest of the screen not to tell again. `onOpen`
 * opens the Connection screen.
 */
export const useNoticeHost = (onOpen: () => void) => {
  const inFront = useIsFocused();
  const notice = useNotice(onOpen);
  const dismiss = useAtomSet(toldConnected);
  const onDismiss = useCallback(() => dismiss(), [dismiss]);
  const [height, setHeight] = useState(0);
  const problem: Problem | undefined =
    notice === undefined || notice.form === 'connected' ? undefined : notice.form;
  const shown: ComponentProps<typeof NoticePill> = {
    notice,
    inFront,
    onDismiss,
    onHeight: setHeight,
  };
  return { shown, height, problem };
};

type NoticeHost = ReturnType<typeof useNoticeHost>;

/**
 * Tells the toasts, and whoever listens to the phone speak, what is at the bottom of this screen: the notice, and how high
 * whatever holds it reaches.
 */
const useReportNotice = ({ shown: { notice }, problem }: NoticeHost, height: number) => {
  const report = useReportBar();
  const words = notice === undefined ? undefined : spokenNotice(notice);
  const urgent = problem !== undefined;
  const busy = notice !== undefined && notice.form !== 'connected' && notice.action.busy === true;
  useEffect(() => report({ height, words, urgent, busy }), [report, height, words, urgent, busy]);
  // What takes this one's place on the same screen may hold nothing there.
  useEffect(() => () => report(undefined), [report]);
};

/**
 * What a host of the notice owes the rest of its screen, `children`. `top` is how high the host reaches from the bottom of
 * the screen, 0 with nothing there. The screen gets that as its bottom inset, so nothing in it measures the host, and
 * knows which problem is told, so as not to tell it again; the toasts rise above it.
 */
export const NoticeRoom = ({
  host,
  top,
  isInPlace = false,
  children,
}: {
  readonly host: NoticeHost;
  readonly top: number;
  /** The host takes its own place under what scrolls and floats over nothing, so the bottom inset stays the phone's. */
  readonly isInPlace?: boolean;
  readonly children: ReactNode;
}) => {
  const insets = useSafeAreaInsets();
  useReportNotice(host, top);
  return (
    <SafeAreaInsetsContext.Provider
      value={top === 0 || isInPlace ? insets : { ...insets, bottom: top + space[2] }}
    >
      <ToldProblemContext.Provider value={host.problem}>{children}</ToldProblemContext.Provider>
    </SafeAreaInsetsContext.Provider>
  );
};

import { useAtomSet, useAtomValue } from '@effect/atom-react';
import {
  type NavigationContainerRefWithCurrent,
  type NavigationState,
  StackActions,
} from '@react-navigation/native';
import { Effect, Equal, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Message } from '../../design/message';
import { space } from '../../design/space';
import { appRuntime } from '../../runtime/runtime';
import { ActionNotices, type Destination } from '../../services/action-notices';
import { Action } from '../request-state/request-view';
import { useTitleBarEnd } from '../toasts';
import { actionKinds } from './kinds';
import { goBackLabel, noticeText } from './messages';

const notices = appRuntime.atom(
  Stream.unwrap(Effect.map(ActionNotices, (service) => service.notices)),
);
const dismiss = appRuntime.fn((key: string) =>
  Effect.flatMap(ActionNotices, (service) => service.dismiss(key)),
);

/** Returns to the screen if it is the nearest of its kind still open, with what it shows, and else opens it anew. */
const leadTo = ({ screen, params }: Destination, routes: NavigationState['routes']) => {
  const open = routes.findLast(({ name }) => name === screen);
  return open !== undefined && Equal.equals({ ...open.params }, { ...params })
    ? StackActions.popTo(screen, params)
    : StackActions.push(screen, params);
};

/**
 * Tells, over whatever screen is in front, that an action failed after its screen was left, one at a time, and leads back
 * to what was entered (adr-004 decision 25). It is no toast: it stays, and holds what the person must act on.
 */
export const ActionNoticeHost = ({
  navigation,
}: {
  readonly navigation: NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>;
}) => {
  const [first] = AsyncResult.getOrElse(useAtomValue(notices), () => []);
  const close = useAtomSet(dismiss);
  const top = useTitleBarEnd();
  const { left, right } = useSafeAreaInsets();
  if (first === undefined) return null;
  const kind = actionKinds.get(first.name);
  const back = first.back ?? kind?.home?.(first.target);
  const { title, body } = noticeText(first.name, first.past, first.ended);
  return (
    <View
      pointerEvents="box-none"
      style={[styles.over, { top: top + space[2], left: left + space[3], right: right + space[3] }]}
    >
      <Message
        kind={first.ended.is === 'unknown' ? 'warning' : 'error'}
        title={title}
        body={body}
        actions={
          back === undefined ? undefined : (
            <Action
              label={goBackLabel}
              onPress={() => {
                close(first.key);
                navigation.dispatch(leadTo(back, navigation.getRootState()?.routes ?? []));
              }}
            />
          )
        }
        onDismiss={() => close(first.key)}
      >
        {kind && <kind.Subject target={first.target} />}
      </Message>
    </View>
  );
};

const styles = StyleSheet.create({ over: { position: 'absolute' } });

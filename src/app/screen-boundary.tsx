import { useAtomSet } from '@effect/atom-react';
import { useHeaderHeight } from '@react-navigation/elements';
import { useIsFocused } from '@react-navigation/native';
import { Cause, Effect } from 'effect';
import { Component, type ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../design/button';
import { Message } from '../design/message';
import { space } from '../design/space';
import { appRuntime } from '../runtime/runtime';

/**
 * Records what a screen threw while rendering, as a defect. The trace keeps the error's class and never its message,
 * which can quote what a server replied. Concurrent, so two screens failing together leave a record each.
 */
const recordFailure = appRuntime.fn(
  ({ screen, error }: { readonly screen: string; readonly error: unknown }) =>
    Effect.logError('screen failed to render', Cause.die(error)).pipe(
      Effect.annotateLogs('screen', screen),
    ),
  { concurrent: true },
);

/**
 * Shows a message in place of a screen that throws while rendering, which would otherwise close the app. A title bar
 * and Back stay. "Try again" renders the screen afresh, and so does coming back to it from a screen opened over it.
 */
export const ScreenBoundary = ({
  screen,
  children,
}: {
  /** The screen's name in the navigator. Never its path or parameters, which can name the person's things. */
  readonly screen: string;
  readonly children: ReactNode;
}) => {
  const record = useAtomSet(recordFailure);
  const focused = useIsFocused();
  return (
    <Boundary focused={focused} onFailure={(error) => record({ screen, error })}>
      {children}
    </Boundary>
  );
};

interface BoundaryProps {
  readonly focused: boolean;
  readonly onFailure: (error: unknown) => void;
  readonly children: ReactNode;
}

/** A class, because React offers no hook that catches a render error. */
class Boundary extends Component<BoundaryProps, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    this.props.onFailure(error);
  }

  override componentDidUpdate(previous: BoundaryProps) {
    if (this.state.failed && this.props.focused && !previous.focused) this.renderAgain();
  }

  private readonly renderAgain = () => this.setState({ failed: false });

  override render() {
    return this.state.failed ? <Failed onRetry={this.renderAgain} /> : this.props.children;
  }
}

const Failed = ({ onRetry }: { readonly onRetry: () => void }) => {
  const { top, bottom } = useSafeAreaInsets();
  // The title bar covers the top inset, on a screen that has one.
  const uncovered = useHeaderHeight() > 0 ? 0 : top;
  return (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        { paddingTop: uncovered + space[4], paddingBottom: bottom + space[4] },
      ]}
    >
      <Message
        kind="error"
        title="Couldn't show this screen"
        body="Something went wrong in the app. What's saved on this phone was not changed. Try again, or close the app and open it again if this keeps happening."
        actions={<Button kind="primary" label="Try again" onPress={onRetry} />}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({ content: { padding: space[4] } });

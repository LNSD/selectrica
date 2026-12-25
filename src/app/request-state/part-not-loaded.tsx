import { Option } from 'effect';
import type { ReactNode } from 'react';
import type { Failure } from '../../client/failure';
import { Text } from '../../design/text';
import { leftToTell, ToldProblemContext, useToldProblem } from '../connection/view';
import { FailureNotice, HeldNotice, type heldTap } from './request-view';

/** What a part says in place of its content. */
interface PartTexts {
  /** While it is tried again. */
  readonly loading: string;
  /** The title of its failure. */
  readonly notLoaded: string;
  /** Nothing loads and nothing failed: the sign-in cannot send requests yet. */
  readonly notYet: string;
  /** Nothing is saved, while the connection bar tells why. */
  readonly notOnPhone: string;
}

/**
 * What stands in place of one part of a page while the rest shows, as `NotLoaded` does for a whole screen: a placeholder
 * while it loads, its failure with its own try again, or that it is not on this phone.
 */
export const PartNotLoaded = ({
  failure,
  loading,
  placeholder,
  texts,
  heldUntil,
  onTryAgain,
  onSignInAgain,
}: {
  readonly failure: Option.Option<Failure>;
  readonly loading: boolean;
  readonly placeholder: ReactNode;
  readonly texts: PartTexts;
  readonly heldUntil: ReturnType<typeof heldTap>;
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const problem = useToldProblem();
  // A server that failed this read may have answered every other: then this part alone is missing, and is tried alone,
  // whatever the connection bar says of the server.
  const failedAlone =
    problem === 'server-problem' && Option.exists(failure, ({ kind }) => kind === problem);
  if (problem !== undefined && !failedAlone && Option.isNone(leftToTell(failure, problem)))
    return (
      <Text color="textSecondary">
        {problem === 'signed-out' ? texts.notYet : texts.notOnPhone}
      </Text>
    );
  if (Option.isNone(failure))
    return loading ? placeholder : <Text color="textSecondary">{texts.notYet}</Text>;
  return (
    <ToldProblemContext value={failedAlone ? undefined : problem}>
      <FailureNotice
        failure={failure.value}
        staleTitle={texts.notLoaded}
        onTryAgain={onTryAgain}
        onSignInAgain={onSignInAgain}
        retryingText={loading ? texts.loading : undefined}
      />
      <HeldNotice until={heldUntil} />
    </ToldProblemContext>
  );
};

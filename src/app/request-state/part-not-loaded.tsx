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

interface PartProps {
  readonly failure: Option.Option<Failure>;
  readonly loading: boolean;
  readonly placeholder: ReactNode;
  readonly texts: PartTexts;
  readonly heldUntil: ReturnType<typeof heldTap>;
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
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
}: PartProps) => {
  const problem = useToldProblem();
  // A server that failed this read may have answered every other: then this part alone is missing, and is tried alone,
  // whatever the connection bar says of the server.
  const failedAlone =
    problem === 'server-problem' && Option.exists(failure, ({ kind }) => kind === problem);
  // And it may yet answer this one, which another part's failure says nothing of.
  const stillLoads = problem === 'server-problem' && loading && Option.isNone(failure);
  if (
    problem !== undefined &&
    !failedAlone &&
    !stillLoads &&
    Option.isNone(leftToTell(failure, problem))
  )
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

/**
 * What stands under one part that loaded before and stays on screen: its failure with its own try again, or that it
 * cannot be brought up to date now. Nothing while the server's only problem is with another part.
 */
export const PartNotUpdated = (props: Omit<PartProps, 'placeholder'>) => {
  const problem = useToldProblem();
  if (Option.isNone(props.failure) && (problem === undefined || problem === 'server-problem'))
    return null;
  return <PartNotLoaded {...props} placeholder={null} />;
};

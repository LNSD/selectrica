import { useAtomValue } from '@effect/atom-react';
import { Data, Effect, Result, Stream } from 'effect';
import { HttpClient } from 'effect/http';
import { AsyncResult, Atom } from 'effect/reactivity';
import { useEffect, useState } from 'react';
import { NoRedirectClient } from '../../client/no-redirect';
import { appRuntime } from '../../runtime/runtime';
import { type AddressProblem, type ApiRoot, parseAddress, rootText } from './address';
import { check, type Progress } from './check';

/** How long typing must pause before the address is checked (prd-007, "Connect and sign in"). */
export const typingPause = 700;

/** How a check ended: the server it found, or the step that failed. */
export type Final = Extract<Progress, { _tag: 'Passed' | 'Failed' }>;

/** Where the check of the typed address stands: not asked for, not an address, or the progress of its check. */
export type AddressCheck =
  | { readonly _tag: 'NotAsked' }
  | { readonly _tag: 'NotAnAddress'; readonly problem: AddressProblem }
  | { readonly _tag: 'Cancelled' }
  | Progress;

/** What was asked of the check: nothing, a text waiting for the typing pause, or a text to check now. */
type Phase =
  | { readonly _tag: 'NotAsked' }
  | { readonly _tag: 'Waiting'; readonly text: string }
  | { readonly _tag: 'Asked'; readonly text: string; readonly cancelled: boolean };

/** One run of the check of a root, equal by value so a re-render reads the same run. A retry is a new attempt. */
class RootKey extends Data.Class<ApiRoot> {}
class RunKey extends Data.Class<{ readonly root: RootKey; readonly attempt: number }> {}

/** The check of one run; leaving it unread interrupts it. */
const checkRun = Atom.family(({ root }: RunKey) =>
  appRuntime.atom(
    Stream.unwrap(
      Effect.gen(function* () {
        const client = yield* NoRedirectClient;
        return check(root).pipe(Stream.provideService(HttpClient.HttpClient, client));
      }),
    ),
  ),
);

/** What is read while no check runs. */
const noRun = Atom.make(AsyncResult.initial<Progress>());

/**
 * The one owner of the checks of a typed address: when one starts, which one runs, and whose outcome is shown. At most
 * one run is read at a time, and only the run being read can publish: a new text, withdrawing, cancelling or retrying
 * stops reading it, which interrupts it, so a late reply has nowhere to go. It knows nothing of the field, the save or
 * the navigation.
 */
export const useAddressCheck = () => {
  const [phase, setPhase] = useState<Phase>({ _tag: 'NotAsked' });
  const [attempt, setAttempt] = useState(0);
  // The last outcome for each root, so returning to a checked address shows it without sending again.
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, Final>>(new Map());

  useEffect(() => {
    if (phase._tag !== 'Waiting') return;
    const { text } = phase;
    const timer = setTimeout(
      () => setPhase({ _tag: 'Asked', text, cancelled: false }),
      typingPause,
    );
    return () => clearTimeout(timer);
  }, [phase]);

  const parsed = phase._tag === 'Asked' ? parseAddress(phase.text) : undefined;
  const cancelled = phase._tag === 'Asked' && phase.cancelled;
  const root = parsed !== undefined && Result.isSuccess(parsed) ? parsed.success : undefined;
  const address = root === undefined ? undefined : rootText(root);
  const outcome = address === undefined ? undefined : outcomes.get(address);

  const running = root !== undefined && outcome === undefined && !cancelled;
  const result = useAtomValue(
    running ? checkRun(new RunKey({ root: new RootKey(root), attempt })) : noRun,
  );
  const progress: Progress = AsyncResult.isSuccess(result)
    ? result.value
    : { _tag: 'At', step: 'reach' };

  useEffect(() => {
    if (!running || address === undefined || progress._tag === 'At') return;
    setOutcomes((previous) => new Map(previous).set(address, progress));
  }, [running, address, progress]);

  const state = (): AddressCheck => {
    if (parsed === undefined) return { _tag: 'NotAsked' };
    if (Result.isFailure(parsed)) return { _tag: 'NotAnAddress', problem: parsed.failure };
    if (outcome !== undefined) return outcome;
    return cancelled ? { _tag: 'Cancelled' } : progress;
  };

  return {
    state: state(),
    /** Checks `text` at once. Asking for the text already asked for changes nothing, a cancelled check included. */
    checkNow: (text: string) =>
      setPhase((previous) =>
        previous._tag === 'Asked' && previous.text === text
          ? previous
          : { _tag: 'Asked', text, cancelled: false },
      ),
    /** Stops the current check, and checks `text` once typing has paused. */
    checkAfterPause: (text: string) => setPhase({ _tag: 'Waiting', text }),
    /** Stops the current check and asks for none. Outcomes already known are kept. */
    withdraw: () => setPhase({ _tag: 'NotAsked' }),
    cancel: () =>
      setPhase((previous) =>
        previous._tag === 'Asked' ? { ...previous, cancelled: true } : previous,
      ),
    /** Checks the same address again, forgetting its last outcome. */
    retry: () => {
      if (address !== undefined)
        setOutcomes((previous) => {
          const next = new Map(previous);
          next.delete(address);
          return next;
        });
      setPhase((previous) =>
        previous._tag === 'Asked' ? { ...previous, cancelled: false } : previous,
      );
      setAttempt((previous) => previous + 1);
    },
  };
};

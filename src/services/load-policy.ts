import { Duration } from 'effect';

/** When the lists the phone keeps, the workspaces and the agents, load again on their own (prd-007). */
export const loadPolicy = {
  /** How long the app is away before a return loads a list again. */
  awayLimit: Duration.minutes(5),
  /**
   * The least time between the starts of two reloads of the agents asked for by live events, so a burst costs two
   * requests: one at its first event and one for the rest.
   */
  reloadSpacing: Duration.seconds(1),
  /**
   * How long a workspace stays chosen after a switch before its agents load, so passing through several loads only the
   * one the person stops on. Its kept copy shows at once.
   */
  settleDelay: Duration.millis(400),
} as const;

/** A list loads when whose it is changed, or when its sign-in became able to send requests; never without one. */
export const loadsOnArrival = ({
  changed,
  wasSignedIn,
  isSignedIn,
}: {
  readonly changed: boolean;
  readonly wasSignedIn: boolean;
  readonly isSignedIn: boolean;
}) => isSignedIn && (changed || !wasSignedIn);

import { Duration } from 'effect';

/** When the lists the phone keeps, the workspaces and the agents, load again on their own (prd-007). */
export const loadPolicy = {
  /** How long the app is away before a return loads a list again. */
  awayLimit: Duration.minutes(5),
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

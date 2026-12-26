import { Option } from 'effect';
import type { Failure } from '../../client/failure';

/** A server that will not tell this person of a part, or has no such part: no failure to show them. */
const refusals: ReadonlyArray<Failure['kind']> = ['not-allowed', 'not-found', 'feature-turned-off'];

/** Whether the server refused a part of a page, which is then left out with no error. */
export const isRefused = (failure: Option.Option<Failure>) =>
  Option.exists(failure, ({ kind }) => refusals.includes(kind));

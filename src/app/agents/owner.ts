import { Effect, Option, Stream } from 'effect';
import type { AccountId } from '../../client/account';
import { appRuntime } from '../../runtime/runtime';
import type { Kept } from '../../services/agents';
import { type MemberCopy, MemberList } from '../../services/members';
import { ownText } from '../computers/messages';
import { makeListHook } from '../request-state/list-view';

/** The members of the workspace a screen names. */
export const useMembersOf = makeListHook(
  appRuntime.atom(Stream.unwrap(Effect.map(MemberList, ({ view }) => view))),
);

/** An agent's owner to `account`: "You", or the member's name. Undefined when no name is known, never an ID. */
export const ownerName = (
  { owner }: Kept,
  account: AccountId,
  members: Option.Option<MemberCopy>,
): string | undefined => {
  if (owner === undefined) return undefined;
  if (owner === account) return ownText;
  const member = Option.flatMap(members, (copy) =>
    Option.fromUndefinedOr(copy.members.find(({ id }) => id === owner)),
  );
  return Option.match(member, {
    onNone: () => undefined,
    onSome: ({ name }) => name.trim() || undefined,
  });
};

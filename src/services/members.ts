import { Context, Layer, Schema } from 'effect';
import { AccountId } from '../client/account';
import { type Member, readMembers } from '../client/members';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { type ListView, makeWorkspaceList, type WorkspaceList } from './workspace-list';

/**
 * The names of a workspace's members and when they loaded, to name an agent's owner (adr-014 decision 15). No email
 * address and no role is kept.
 */
const Copy = Schema.Struct({
  members: Schema.Array(Schema.Struct({ id: AccountId, name: Schema.String })),
  loadedAt: Schema.Number,
});
export type MemberCopy = typeof Copy.Type;

const toCopy = (entries: ReadonlyArray<Member | UnreadableItem>, loadedAt: number): MemberCopy => ({
  members: entries.flatMap((entry) =>
    isUnreadable(entry) ? [] : [{ id: entry.user_id, name: entry.name }],
  ),
  loadedAt,
});

export type MembersView = ListView<MemberCopy>;

export class MemberList extends Context.Service<
  MemberList,
  Pick<WorkspaceList<MemberCopy>, 'view' | 'refresh'>
>()('members/MemberList') {}

/**
 * The kind of live event after which who is a member may differ.
 *
 * @server since Multica v0.1.8
 */
const reloadKinds = ['member'];

/** The members of the chosen workspace by name, kept and kept current as every such list is. */
export const layer = Layer.effect(
  MemberList,
  makeWorkspaceList({
    name: 'member',
    record: { key: 'members', schema: Copy },
    read: readMembers,
    toCopy,
    reloadKinds,
    retriesFirstLoad: true,
  }),
);

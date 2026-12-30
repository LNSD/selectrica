import { useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useMemo } from 'react';
import { AgentId } from '../../client/agents';
import { mentionedItem, mentionedPage } from '../../client/web-app';
import type { WorkspaceId } from '../../client/workspaces';
import type { Links } from '../../design/markdown';
import { Reference } from '../../design/reference';
import {
  type OpenReference,
  pullAt,
  type Reference as Referred,
} from '../../design/reference-address';
import type { PlaceId } from '../../services/workspace-list';
import { agentPictures } from '../agents/view';
import { useWebApp } from '../web-app';
import { leavingAbout } from './messages';
import { useAgentOf } from './view';

/** Where a link leads outside the app, as the sheet before it says. */
interface Way {
  readonly address: string;
  readonly name: string;
  readonly about: string;
}

/** A web address with nothing before its host, where a name could pass for another site. */
const webAddress = /^https?:\/\/([^\s/?#@\\]+)(?:[/?#]\S*)?$/i;
/** Characters that show nothing, or turn the order of those beside them. */
const unseen = /[\p{C}\p{Z}]/gu;

/** The way a link leads, from its address; its words alone say nothing of it. Undefined for one that opens nothing. */
const wayOf = (
  sent: string,
  words: string,
  webApp: Option.Option<string>,
  workspace: { readonly slug: string; readonly name: string },
): Way | undefined => {
  const item = mentionedItem(sent);
  if (item !== undefined) {
    const page = Option.getOrUndefined(mentionedPage(webApp, workspace.slug, sent));
    if (page === undefined) return undefined;
    return { address: page, name: words, about: leavingAbout[item.kind](workspace.name) };
  }
  const address = sent.replace(unseen, encodeURIComponent);
  const pull = pullAt(address);
  if (pull !== undefined)
    return { address, name: `${pull.repository}#${pull.number}`, about: leavingAbout.pull };
  const host = webAddress.exec(address)?.[1];
  return host === undefined ? undefined : { address, name: host, about: leavingAbout.web };
};

/**
 * What the links and references of a conversation do. One that leaves the app shows where it leads first. The mention of an
 * agent opens nothing, nor does one of an item whose page the phone cannot name.
 */
export const useReferences = (
  place: PlaceId,
  workspace: { readonly slug: string; readonly name: string },
) => {
  const navigation = useNavigation();
  const webApp = Option.getOrUndefined(useWebApp(place));
  const { slug, name } = workspace;
  const { workspace: id } = place;
  return useMemo(() => {
    const way = (address: string, words: string) =>
      wayOf(address, words, Option.fromUndefinedOr(webApp), { slug, name });
    const leave = (to: Way) => {
      navigation.navigate('LeaveApp', to);
    };
    const links = {
      isLink: (address: string) => way(address, '') !== undefined,
      // A person, a squad or an item with no page: who or what it is, and no more.
      isName: (address: string) => address.startsWith('mention://'),
      onPress: (address: string, words: string) => {
        const to = way(address, words);
        if (to !== undefined) leave(to);
      },
      chip: (reference: Referred) => {
        const to = way(reference.address, reference.text);
        return (
          <Chip
            reference={reference}
            workspace={id}
            onPress={to === undefined ? undefined : () => leave(to)}
          />
        );
      },
    } satisfies Links;
    return {
      links,
      /** For a chip in the message field. */
      openReference: ({ address, text }: OpenReference) => links.onPress(address, text),
    };
  }, [navigation, webApp, slug, name, id]);
};

export type ReferenceLinks = ReturnType<typeof useReferences>['links'];

const Chip = ({
  reference,
  workspace,
  onPress,
}: {
  readonly reference: Referred;
  readonly workspace: WorkspaceId;
  readonly onPress: (() => void) | undefined;
}) => {
  const { kind, text, address } = reference;
  if (kind === 'agent') return <AgentChip text={text} address={address} workspace={workspace} />;
  const target =
    kind === 'pull'
      ? { kind, repository: reference.repository, number: reference.number }
      : { kind, identifier: text };
  return onPress === undefined ? (
    <Reference {...target} />
  ) : (
    <Reference {...target} onPress={onPress} />
  );
};

/** An agent by the name and picture the phone holds for its ID, or as it was written when it holds none. */
const AgentChip = ({
  text,
  address,
  workspace,
}: {
  readonly text: string;
  readonly address: string;
  readonly workspace: WorkspaceId;
}) => {
  const agent = useAgentOf(workspace)(
    AgentId.make(address.slice(address.lastIndexOf('/') + 1).toLowerCase()),
  );
  const pictures = useAtomValue(agentPictures);
  return (
    <Reference
      kind="agent"
      name={agent?.name ?? text.slice(1)}
      emoji={agent?.emoji}
      image={
        agent !== undefined && AsyncResult.isSuccess(pictures)
          ? pictures.value.get(agent.id)
          : undefined
      }
    />
  );
};

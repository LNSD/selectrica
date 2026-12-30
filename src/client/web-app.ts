import { Option } from 'effect';

/**
 * A page of a workspace in the server's web app, for the phone's browser. None unless the server named its web app with an
 * `http` or `https` address, which alone may be opened: any other scheme could start another app on the phone. An address
 * holding a name or a password is refused too, as it can pass for another site.
 *
 * @server present by Multica v0.15.0, unconfirmed (its paths are read in upstream `packages/core/paths/paths.ts` alone)
 */
export const webPage = (
  webApp: Option.Option<string>,
  workspaceSlug: string,
  view: 'issues' | 'projects' | 'docs',
  item: string,
): Option.Option<string> =>
  Option.flatMap(webApp, (sent) => {
    if (workspaceSlug === '') return Option.none();
    let base: URL;
    try {
      base = new URL(sent.trim());
    } catch {
      return Option.none();
    }
    if (base.protocol !== 'http:' && base.protocol !== 'https:') return Option.none();
    if (base.username !== '' || base.password !== '') return Option.none();
    const under = base.pathname.replace(/\/+$/, '');
    return Option.some(
      `${base.origin}${under}/${encodeURIComponent(workspaceSlug)}/${view}/${encodeURIComponent(item)}`,
    );
  });

const mention =
  /^mention:\/\/(issue|project|doc)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const views = { issue: 'issues', project: 'projects', doc: 'docs' } as const;
type Mentioned = keyof typeof views;

/** What a mention in a message leads to, by the ID in its address; undefined for one that has no page. */
export const mentionedItem = (address: string) => {
  const [, kind, id] = mention.exec(address) ?? [];
  return kind === undefined || id === undefined
    ? undefined
    : { kind: kind.toLowerCase() as Mentioned, id: id.toLowerCase() };
};

/**
 * The page of what a mention in a message names. Its ID alone says which: the words of the mention can name another item.
 *
 * @server present by Multica v0.15.0, unconfirmed (its paths are read in upstream `packages/core/paths/paths.ts` alone)
 */
export const mentionedPage = (
  webApp: Option.Option<string>,
  workspaceSlug: string,
  address: string,
): Option.Option<string> =>
  Option.flatMap(Option.fromUndefinedOr(mentionedItem(address)), ({ kind, id }) =>
    webPage(webApp, workspaceSlug, views[kind], id),
  );

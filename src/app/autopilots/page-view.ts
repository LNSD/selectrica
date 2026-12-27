import { useAtomValue } from '@effect/atom-react';
import { Data, Effect, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { Linking } from 'react-native';
import type { AccountId } from '../../client/account';
import type { AutopilotId } from '../../client/autopilots';
import { type IssueId, issueAddress } from '../../client/issues';
import type { ProjectId } from '../../client/projects';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import {
  openAutopilotRuns,
  openDetail,
  openIssue,
  openProject,
  openWebApp,
} from '../../services/autopilot-page';
import type { PartState } from '../../services/page-part';
import type { Place, PlaceId } from '../../services/workspace-list';
import { isRefused } from '../request-state/refusal';
import type { IssueName } from './page-messages';

/** Where something is read, and which: equal by value, so a re-render and another screen read the same one. */
class Of<Id extends string> extends Data.Class<{
  readonly environment: Place['owner']['environment'];
  readonly account: AccountId;
  readonly workspace: WorkspaceId;
  readonly generation: number;
  readonly id: Id;
}> {}

const of = <Id extends string>({ owner, workspace, generation }: PlaceId, id: Id) =>
  new Of({
    environment: owner.environment,
    account: owner.account,
    workspace,
    generation,
    id,
  });
const placeOf = ({ environment, account, workspace, generation }: Of<string>): PlaceId => ({
  owner: { environment, account },
  workspace,
  generation,
});

// Each is read while a screen shows it. Leaving it unread stops its requests, so no late reply has a page to reach.
const details = Atom.family((key: Of<AutopilotId>) =>
  appRuntime.atom(Stream.unwrap(openDetail(placeOf(key), key.id))),
);
const runs = Atom.family((key: Of<AutopilotId>) =>
  appRuntime.atom(Stream.unwrap(openAutopilotRuns(placeOf(key), key.id))),
);
const issues = Atom.family((key: Of<IssueId>) =>
  appRuntime.atom(Stream.unwrap(openIssue(placeOf(key), key.id))),
);
const projects = Atom.family((key: Of<ProjectId>) =>
  appRuntime.atom(Stream.unwrap(openProject(placeOf(key), key.id))),
);
/** The web app is the server's own, so it has no ID: every key of it holds `''`. */
const webApps = Atom.family((key: Of<''>) =>
  appRuntime.atom(Stream.unwrap(openWebApp(placeOf(key)))),
);
/** Read in place of one there is nothing to ask for. */
const nothing = appRuntime.atom(Effect.succeed(undefined));

const shown = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) ? result.value : undefined;

/** The prompt and the triggers of an autopilot, undefined until the phone was asked for its copy. */
export const useDetail = (place: PlaceId, id: AutopilotId) =>
  shown(useAtomValue(details(of(place, id))));

/** The runs of an autopilot, the same ones on its page and on the screen of all of them. */
export const useRuns = (place: PlaceId, id: AutopilotId) =>
  shown(useAtomValue(runs(of(place, id))));

/** The title of a project, undefined until it is known. */
export const useProjectTitle = (place: PlaceId, project: ProjectId | undefined) => {
  const part = shown(
    useAtomValue<
      AsyncResult.AsyncResult<PartState<{ readonly title: string }> | undefined, unknown>
    >(project === undefined ? nothing : projects(of(place, project))),
  );
  return Option.getOrUndefined(part?.value ?? Option.none())?.title;
};

/** What names the issue of a run, and its page in the server's web app when that can be opened. */
export const useIssue = (
  place: PlaceId,
  slug: string,
  issue: IssueId | undefined,
): { readonly name: IssueName; readonly address: string | undefined } => {
  const part = shown(
    useAtomValue<
      AsyncResult.AsyncResult<
        PartState<{ readonly identifier: string; readonly title: string }> | undefined,
        unknown
      >
    >(issue === undefined ? nothing : issues(of(place, issue))),
  );
  const web = shown(
    useAtomValue<AsyncResult.AsyncResult<PartState<Option.Option<string>> | undefined, unknown>>(
      issue === undefined ? nothing : webApps(of(place, '')),
    ),
  );
  const read = Option.getOrUndefined(part?.value ?? Option.none());
  if (read === undefined) {
    const failure = part?.failure ?? Option.none();
    const cannotRead =
      isRefused(failure) || Option.exists(failure, ({ kind }) => kind === 'unreadable');
    return { name: cannotRead ? 'refused' : 'not-known', address: undefined };
  }
  const { identifier, title } = read;
  return {
    name: { key: identifier, title },
    address: Option.getOrUndefined(
      issueAddress(Option.flatten(web?.value ?? Option.none()), slug, identifier),
    ),
  };
};

/** Opens a page of the server's web app in the phone's browser. Only `issueAddress` makes such an address. */
export const openInBrowser = (address: string) => void Linking.openURL(address);

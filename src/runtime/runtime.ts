import { Layer } from 'effect';
import type { KeyValueStore } from 'effect/persistence';
import * as Atom from 'effect/reactivity/Atom';
import * as Socket from 'effect/socket/Socket';
import { devServerUrl } from '../client/dev-server';
import type { LiveConnection } from '../client/live';
import * as PhoneEvents from '../client/phone-events';
import * as Server from '../client/server';
import type { AppClient, ClientServices } from '../client/services';
import * as ActionNotices from '../services/action-notices';
import * as AgentList from '../services/agents';
import * as AutopilotTriggers from '../services/autopilot-triggers';
import * as AutopilotList from '../services/autopilots';
import * as ChatActions from '../services/chat-actions';
import * as ChatAgents from '../services/chat-agents';
import * as ChatDrafts from '../services/chat-drafts';
import * as ChatImages from '../services/chat-images';
import * as ChatTranscripts from '../services/chat-transcripts';
import * as ChatUploads from '../services/chat-uploads';
import * as ChatList from '../services/chats';
import * as ComputerList from '../services/computers';
import * as ConnectionStatus from '../services/connection-status';
import * as Environments from '../services/environment/environments';
import type { ImageFiles } from '../services/environment/image-files';
import type { PhonePhotos } from '../services/environment/phone-photos';
import type { StorageFailure } from '../services/environment/record';
import type { SecretStore } from '../services/environment/secrets';
import * as Images from '../services/images';
import * as LastShown from '../services/last-shown';
import * as LiveEvents from '../services/live-events';
import * as LiveWorkspace from '../services/live-workspace';
import type * as WorkspaceLogos from '../services/logos';
import * as MemberList from '../services/members';
import * as NewChat from '../services/new-chat';
import * as Person from '../services/person';
import type * as PersonPicture from '../services/person-picture';
import type * as Pictures from '../services/pictures';
import * as Recovery from '../services/recovery';
import * as Session from '../services/session';
import * as SkillTexts from '../services/skill-texts';
import * as SkillList from '../services/skills';
import * as SquadList from '../services/squads';
import * as TaskList from '../services/tasks';
import * as WeekList from '../services/week';
import * as WorkspaceChoice from '../services/workspace';
import * as Trace from '../trace/trace';
import { identityLayer, imageLayer, signalsLayer, transportLayer } from './device';
import * as DeviceImages from './device-images';
import * as DevicePhotos from './device-photos';
import * as DeviceSecrets from './device-secrets';
import * as DeviceStore from './device-store';

/** Everything a screen reaches: the client's services, app storage, the servers kept in it and the session. */
export type AppServices =
  | AppClient
  | ClientServices
  | KeyValueStore.KeyValueStore
  | Environments.Environments
  | Session.Session
  | WorkspaceChoice.WorkspaceChoice
  | WorkspaceLogos.WorkspaceLogos
  | PersonPicture.PersonPicture
  | Pictures.AgentPictures
  | Pictures.SquadPictures
  | LiveConnection
  | LiveEvents.LiveEvents
  | AgentList.AgentList
  | ComputerList.ComputerList
  | SkillList.SkillList
  | SkillTexts.SkillTexts
  | TaskList.TaskList
  | WeekList.WeekList
  | MemberList.MemberList
  | AutopilotList.AutopilotList
  | AutopilotList.AutopilotAllowance
  | AutopilotTriggers.AutopilotTriggers
  | SquadList.SquadList
  | ChatList.ChatList
  | ChatTranscripts.ChatTranscripts
  | ChatImages.ChatImages
  | ChatDrafts.ChatDrafts
  | ChatActions.ChatActions
  | ChatAgents.ChatAgents
  | NewChat.NewChat
  | ActionNotices.ActionNotices
  | LastShown.LastShown
  | ConnectionStatus.ConnectionStatus
  | Recovery.Recovery;

/** The client's services over `fetch`, as the app runs them. */
export const liveClient: Layer.Layer<AppClient> = Layer.mergeAll(
  transportLayer,
  // Multica Cloud in a release build, until a stored server is read; see devServerUrl.
  Server.layer(devServerUrl),
  imageLayer,
  signalsLayer,
  identityLayer,
  Socket.layerWebSocketConstructorGlobal,
);

/**
 * The app's services from the client's, app storage, the protected store, the image files and the phone's photo picker: the servers kept on the
 * phone, the session on the active one, which supplies the credential (adr-014 decision 1), the person signed in and
 * their picture, the workspace chosen, the logos of its list, the live connection held open for it, its agents with
 * their pictures, tasks, week and owners, its squads, its computers, its skills with the texts of those opened, its
 * autopilots with their allowance and triggers and when they were last shown, the person's conversations with the messages
 * and images loaded, who they are with, what is done to them and the one about to be started, the actions that failed after their screen was left, what all of them say of the
 * connection, and what runs again once it may be back.
 */
export const appServices = (
  client: Layer.Layer<AppClient>,
  store: Layer.Layer<KeyValueStore.KeyValueStore>,
  secrets: Layer.Layer<SecretStore>,
  imageFiles: Layer.Layer<ImageFiles>,
  photos: Layer.Layer<PhonePhotos>,
): Layer.Layer<AppServices> => {
  // The type names the failures a start can have, which `StartupGate` tells the person: another must not join them
  // unseen.
  const services: Layer.Layer<AppServices, StorageFailure | Environments.UnreadableServerList> =
    Recovery.layer.pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          LiveWorkspace.layer,
          Person.layer,
          PhoneEvents.layer,
          ConnectionStatus.layer,
          SkillTexts.layer,
          LastShown.layer,
          NewChat.layer,
          ChatActions.layer,
          ChatAgents.layer,
        ),
      ),
      Layer.provideMerge(ChatDrafts.layer),
      Layer.provide(ChatUploads.layer),
      Layer.provideMerge(
        Layer.mergeAll(
          AgentList.layer,
          ComputerList.layer,
          SkillList.layer,
          TaskList.layer,
          WeekList.layer,
          MemberList.layer,
          AutopilotList.layer,
          AutopilotList.allowanceLayer,
          AutopilotTriggers.layer,
          SquadList.layer,
          ChatList.layer,
          ChatTranscripts.layer,
          ChatImages.layer,
        ),
      ),
      Layer.provideMerge(ActionNotices.layer),
      Layer.provideMerge(WorkspaceChoice.layer),
      Layer.provideMerge(LiveEvents.layer),
      Layer.provideMerge(Images.layer),
      Layer.provideMerge(Session.layer),
      Layer.provideMerge(Environments.layer),
      Layer.provideMerge(Layer.mergeAll(client, store, secrets, imageFiles, photos, Trace.layer)),
    );
  // `StartupGate` alone answers them. The screens below it run once this has started, so none of their
  // atoms carries a failure in its type.
  return Layer.orDie(services);
};

/** The phone's stores alone, for what must work while the app's services cannot start. */
export const phoneStores = (secrets: Layer.Layer<SecretStore>) =>
  Layer.mergeAll(DeviceStore.layer, secrets, DeviceImages.layer, Trace.layer);

/**
 * The runtime of what works without `appRuntime`: the appearance every start reads, and `StartupGate`'s "Start over",
 * which erases what stops `appRuntime` from starting.
 */
export const storesRuntime = Atom.runtime(phoneStores(DeviceSecrets.layer));

/**
 * The one runtime every screen's client call runs on, built once per atom registry (adr-004 decision 24). It is
 * kept alive: the client's state, such as the current server, outlives every screen, and only the screen's own
 * reads stop when it leaves.
 */
export const appRuntime = Atom.runtime(
  appServices(
    liveClient,
    DeviceStore.layer,
    DeviceSecrets.layer,
    DeviceImages.layer,
    DevicePhotos.layer,
  ),
).pipe(Atom.keepAlive);

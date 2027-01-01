import { Duration } from 'effect';
import type { CheckEnd, ImageFailure, RequestName } from '../../client/activity';
import type { LiveEndReason } from '../../client/live-end';
import type { NetworkType } from '../../client/signals';

// The words of the record of what the app did, on its screens and in the copied text, in one place so a later change can
// revise them at once. Each comes from a fixed list: nothing here is built from an address, an account or a reply.

export const diagnosticsTitle = 'Diagnostics';

export const requestTitles: { readonly [N in RequestName]: string } = {
  'check server address': 'Look for the server',
  'check server readiness': 'Ask if the server is ready',
  'read server capabilities': 'Read the server’s features',
  'send sign-in code': 'Send a sign-in code',
  'check sign-in code': 'Sign in',
  'check second step': 'Finish two-step sign-in',
  'check account': 'Check the sign-in',
  'renew session': 'Renew the sign-in',
  'list access tokens': 'List access tokens',
  'withdraw access token': 'Withdraw the access token',
  'load workspaces': 'Load workspaces',
  'load agents': 'Load agents',
  'load agent': 'Load an agent’s instructions',
  'load runtimes': 'Load computers',
  'load skills': 'Load skills',
  'load skill': 'Load a skill’s content and files',
  'load skill version': 'Load a skill’s version',
  'load tasks': 'Load tasks',
  'load activity': 'Load the week of the agents',
  'load runs': 'Load an agent’s recent work',
  'load members': 'Load members',
  'load autopilots': 'Load autopilots',
  'load autopilot allowance': 'Load autopilot allowance',
  'load squads': 'Load squads',
  'load squad members': 'Load a squad’s members',
  'load autopilot': 'Load autopilot',
  'load autopilot runs': 'Load autopilot runs',
  'load issue': 'Load issue',
  'load project': 'Load project',
  'load squad work': 'Load a squad’s recent work',
  'load chats': 'Load conversations',
  'load working chats': 'Load where agents work',
  'load chat messages': 'Load a conversation’s messages',
  'load chat work': 'Load the work in a conversation',
  'load steps': 'Load the steps of a reply',
  'mark chat read': 'Mark a conversation read',
  'send chat message': 'Send a message',
  'upload chat image': 'Upload an image',
  'stop chat reply': 'Stop a reply',
  'take out waiting chat message': 'Take back or remove a waiting message',
  'load chat drafts': 'Load messages taken back',
  'drop chat draft': 'Say that a message was taken back',
  'start chat': 'Start a conversation',
  'delete chat': 'Delete a conversation',
  'rename chat': 'Rename a conversation',
  'pin chat': 'Pin or unpin a conversation',
  'archive chat': 'Archive or unarchive a conversation',
  'load archived agents': 'Load archived agents',
};

export const serverCheckTitle = 'Server check';
export const networkFirstTitle = 'Network';
export const networkChangedTitle = 'Network changed';
export const appLeftTitle = 'App moved to the background';
export const appReturnedTitle = 'App returned from the background';
export const liveLostTitle = 'Live updates lost';
export const liveClosedTitle = 'Live updates closed';
export const logosTitle = 'Load workspace logos';
export const picturesTitle = 'Load agent and squad pictures';
export const personPictureTitle = 'Load your picture';

export const answeredText = 'Answered';
export const failedText = 'Failed';
export const stoppedText = 'Stopped by the app';
export const checkEndText = {
  passed: 'Passed',
  cancelled: 'Stopped',
} as const satisfies { readonly [E in CheckEnd]?: string };

export const networkText: { readonly [T in NetworkType]: string } = {
  none: 'no network',
  unknown: 'an unknown network',
  cellular: 'mobile data',
  wifi: 'Wi-Fi',
  bluetooth: 'Bluetooth',
  ethernet: 'Ethernet',
  wimax: 'WiMAX',
  vpn: 'VPN',
  other: 'another network',
};
export const onlineText = 'online';
export const notOnlineText = 'no internet';

export const liveEndText: { readonly [R in LiveEndReason]: string } = {
  'not-available-in-workspace': 'not available in this workspace',
  'account-disabled': 'the account is disabled',
  'account-deleted': 'the account was deleted',
  'not-allowed-on-server': 'the account is not allowed on this server',
  'token-refused': 'the server refused the sign-in',
  'error-frame': 'the server reported an error',
  'took-too-long': 'the server took too long to answer',
  'no-pong': 'no answer',
  'send-failed': 'the phone could not send',
  closed: 'the connection was closed',
  unreachable: 'the server cannot be reached',
  'closed-by-app': 'by the app',
};

/** Why logos or pictures did not load. */
export const imageFailureText: { readonly [R in ImageFailure]: string } = {
  unreachable: 'could not be reached',
  'timed out': 'took too long to load',
  'error status': 'the server answered with an error',
  'redirect refused': 'sent on to an address the app does not follow',
  'too many redirects': 'sent on too many times',
  'not an image': 'not an image the app can show',
  'too large': 'too large',
  'signed out': 'needs a sign-in',
  'not available': 'not available to this account',
  'not saved': 'could not be saved on this phone',
};

export const triesText = (count: number) => {
  if (count === 0) return 'Nothing sent';
  return count === 1 ? '1 try' : `${count} tries`;
};

/** "6.2 s", or in a sentence that is spoken "6.2 seconds". */
export const tookText = (duration: Duration.Duration, unit: 's' | 'seconds' = 's') => {
  const seconds = Duration.toSeconds(duration);
  return seconds > 0 && seconds < 0.05 ? `less than 0.1 ${unit}` : `${seconds.toFixed(1)} ${unit}`;
};

/** A length of time in its two largest units: "1 h 10 min", "5 min" or "12 s". */
export const lengthText = (milliseconds: number) => {
  const minutes = Math.floor(milliseconds / 60_000);
  if (minutes < 1) return `${Math.floor(milliseconds / 1000)} s`;
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest === 0 ? '' : ` ${rest} min`}`;
};

export const awayText = (milliseconds: number) => `Away for ${lengthText(milliseconds)}`;
export const quietText = (milliseconds: number) =>
  `${lengthText(milliseconds)} with nothing recorded`;

/** "8 events, 2 failed". */
export const countText = ({ all, failed }: { readonly all: number; readonly failed: number }) =>
  `${all === 1 ? '1 event' : `${all} events`}, ${failed} failed`;

export const sinceText = (when: string) => `Since ${when}`;
export const nothingYetText = (when: string) => `Nothing recorded since the app opened ${when}.`;
export const noFailuresText = 'Nothing failed.';
export const keptText = 'This record is kept on this phone until the app closes.';
export const onlyLastText = (count: number) => `Only the last ${count} events are kept.`;

export const tileLabels = { requests: 'Requests', failed: 'Failed', slowest: 'Slowest' } as const;
export const noneText = 'None';

export const copyLabel = 'Copy diagnostics';
export const copyHint =
  'Copies these details and the diagnostics as text, with the server address. No token, name or email.';
export const copiedText = 'Diagnostics copied. The server address is included.';
export const idCopiedText = 'Request ID copied';
export const notCopiedText = "Couldn't copy. Try again.";

export const triesTitle = 'Tries';
export const tryName = (place: number) => `Try ${place}`;
export const statusText = (status: number) => `Status ${status}`;
export const noAnswerText = 'No answer';
export const requestIdLabel = 'Request ID';
export const copyIdName = (name: string) => `Copy the request ID of ${name.toLowerCase()}`;
/** "Sent 10:51:40. Answered after 2.1 s". */
export const timingText = (sent: string, how: TryWay, took: string) =>
  `Sent ${sent}. ${tryWays[how]} after ${took}`;
const tryWays = {
  answered: 'Answered',
  unfinished: 'Answered in part, stopped waiting',
  unanswered: 'No answer',
  stopped: 'Stopped',
} as const;
/** How a try went on after it was sent. */
export type TryWay = keyof typeof tryWays;
const limitText = (limit: Duration.Duration) => `${Duration.toSeconds(limit)} s`;
export const triesNote = (count: number, took: string, limit: Duration.Duration) =>
  `${took} in all${count > 1 ? ', waits between tries included' : ''}. Each bar is measured against the ${limitText(limit)} limit for one try. A request ID finds that try in the server's log.`;
export const checkNote = (took: string, limit: Duration.Duration) =>
  `Took ${took}. A check may take ${limitText(limit)}.`;
export const goneText = 'This entry is no longer in the record.';
export const nothingSentText = 'Nothing was sent to the server.';

export const phoneTitle = 'Phone network';
export const notKnownText = 'Not known';
export const appTitle = 'App';
export const appPlace = {
  foreground: { value: 'Foreground', detail: 'In use at the time' },
  background: { value: 'Background', detail: 'Not in use at the time' },
} as const;

export const featuresTitle = 'Features on this server';
export const featuresUnknown = 'Not known yet. Check the connection to read them.';
export const featuresText = (available: number, all: number) => `${available} of ${all} available`;
export const tooOldLabel = 'Server too old';

import type { LucideIcon } from 'lucide-react-native';
import { CircleAlert, CircleCheck, ServerOff, TriangleAlert, WifiOff } from './icons';
import { connectionTitle } from './state-words';

/**
 * Each state of the connection that more than one part tells, with its one symbol and title. The symbol's shape and the
 * words tell the state, never a colour.
 */
export const connectionForm = {
  'phone-offline': { icon: WifiOff, title: connectionTitle['phone-offline'] },
  'server-unreachable': { icon: ServerOff, title: connectionTitle['server-unreachable'] },
  'server-problem': { icon: TriangleAlert, title: connectionTitle['server-problem'] },
  'signed-out': { icon: CircleAlert, title: connectionTitle['signed-out'] },
  connected: { icon: CircleCheck, title: connectionTitle.connected },
} as const satisfies {
  readonly [form: string]: { readonly icon: LucideIcon; readonly title: string };
};

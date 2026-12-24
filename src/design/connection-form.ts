import type { LucideIcon } from 'lucide-react-native';
import { CircleAlert, CircleCheck, ServerOff, TriangleAlert, WifiOff } from './icons';

/**
 * Each state of the connection that more than one part tells, with its one symbol and title. The symbol's shape and the
 * words tell the state, never a colour.
 */
export const connectionForm = {
  'phone-offline': { icon: WifiOff, title: 'Phone offline' },
  'server-unreachable': { icon: ServerOff, title: 'Server unreachable' },
  'server-problem': { icon: TriangleAlert, title: 'Server problem' },
  'signed-out': { icon: CircleAlert, title: 'Signed out' },
  connected: { icon: CircleCheck, title: 'Connected' },
} as const satisfies {
  readonly [form: string]: { readonly icon: LucideIcon; readonly title: string };
};

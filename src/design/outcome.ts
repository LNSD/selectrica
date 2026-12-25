import type { LucideIcon } from 'lucide-react-native';
import { CircleCheck, CircleMinus, OctagonX } from './icons';
import type { Member } from './palette';

/** How something the app asked for ended: it was answered, it failed, or the app stopped it and it says nothing. */
export type Outcome = 'answered' | 'failed' | 'stopped';

/** Each outcome's symbol and colour. The words are the screen's. */
export const outcomeForm: {
  readonly [O in Outcome]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  answered: { icon: CircleCheck, color: 'idle' },
  failed: { icon: OctagonX, color: 'failed' },
  stopped: { icon: CircleMinus, color: 'offline' },
};

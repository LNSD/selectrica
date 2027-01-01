// The phone's photo picker, which is another app: what the person picks there, as a copy among the phone's files.
import { beforeEach, vi } from 'vitest';
import { putOnPhone } from './file-system.setup';

interface Pick {
  readonly name: string;
  readonly type: string;
  readonly content: Uint8Array;
}

/** What the person picks, in turn; they leave the picker without an image once there is no more. */
export const picks: Array<Pick> = [];

vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: async () => {
    const picked = picks.shift();
    if (picked === undefined) return { canceled: true, assets: null };
    const uri = `file:///caches/the-picker/${picked.name}`;
    putOnPhone(uri, picked.content);
    return { canceled: false, assets: [{ uri, fileName: picked.name, mimeType: picked.type }] };
  },
}));

beforeEach(() => {
  picks.length = 0;
});

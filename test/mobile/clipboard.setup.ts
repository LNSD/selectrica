// The phone's clipboard, which is native: what the app last copied, emptied before each test.
import { beforeEach, vi } from 'vitest';

export const clipboard = {
  text: undefined as string | undefined,
  /** How it does not take a text: the phone says no, or the native call throws, quoting the text. */
  fails: undefined as 'refused' | 'broken' | undefined,
};

vi.mock('expo-clipboard', () => ({
  setStringAsync: async (text: string) => {
    if (clipboard.fails === 'broken') throw new Error(`No clipboard for ${text}`);
    if (clipboard.fails === 'refused') return false;
    clipboard.text = text;
    return true;
  },
}));

beforeEach(() => {
  clipboard.text = undefined;
  clipboard.fails = undefined;
});

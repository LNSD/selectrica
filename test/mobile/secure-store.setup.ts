// The phone's protected store, which vitest-native does not replace: an in-memory `expo-secure-store`, emptied
// before each test, so the app's own protected-store layer runs over it.
import { beforeEach, vi } from 'vitest';

export const secureStore = new Map<string, string>();

vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => secureStore.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void secureStore.set(key, value),
  deleteItemAsync: async (key: string) => void secureStore.delete(key),
}));

beforeEach(() => secureStore.clear());

import * as SecureStore from 'expo-secure-store';
import type { SessionStorage, StoredSession } from './session';

const KEY = 'session';

const options: SecureStore.SecureStoreOptions = {
  // Readable while the phone is locked, and never copied to another phone.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const secureStorage: SessionStorage = {
  async read() {
    const value = await SecureStore.getItemAsync(KEY, options);
    return value ? (JSON.parse(value) as StoredSession) : null;
  },
  async write(session) {
    if (session) await SecureStore.setItemAsync(KEY, JSON.stringify(session), options);
    else await SecureStore.deleteItemAsync(KEY, options);
  },
};

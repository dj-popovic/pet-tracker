import type { SessionStorage, StoredSession } from './session';

const KEY = 'session';

/**
 * Only for the demo in a browser, which has no Keychain / Keystore. The login is gone when the
 * tab is closed. Real phones use `storage.ts`.
 */
export const secureStorage: SessionStorage = {
  read() {
    const value = sessionStorage.getItem(KEY);
    return Promise.resolve(value ? (JSON.parse(value) as StoredSession) : null);
  },
  write(session) {
    if (session) sessionStorage.setItem(KEY, JSON.stringify(session));
    else sessionStorage.removeItem(KEY);
    return Promise.resolve();
  },
};

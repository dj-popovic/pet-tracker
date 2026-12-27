import { getMe, login, logout, refresh, unwrap } from '@pet-tracker/api-client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { Session, type SessionState } from './session';
import { secureStorage } from './storage';

export const session = new Session(secureStorage, {
  login: (body) => unwrap(login({ body: { ...body, client: 'MOBILE' } })),
  refresh: (refresh_token) => unwrap(refresh({ body: { refresh_token } })),
  logout: (refresh_token) => unwrap(logout({ body: { refresh_token } })),
});

export function useSession(): SessionState {
  return useSyncExternalStore(session.subscribe, session.getState);
}

/** Check the login and the user's data with the server whenever the app is opened. */
export function useSyncUser(enabled: boolean): void {
  const { data } = useQuery({
    queryKey: ['me'],
    queryFn: () => session.request((options) => getMe(options)),
    enabled,
  });
  useEffect(() => {
    if (data) void session.updateUser(data);
  }, [data]);
}

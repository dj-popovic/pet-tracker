import { ApiError, client } from '@pet-tracker/api-client';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

export const CSRF_COOKIE = 'pt_csrf';

export function readCookie(name: string): string | undefined {
  const prefix = `${name}=`;
  return document.cookie
    .split('; ')
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

/** The login is an HttpOnly cookie. Writes also return the CSRF cookie in a header. */
export function configureApi(): void {
  client.setConfig({ baseUrl: window.location.origin, credentials: 'same-origin' });
  client.interceptors.request.use((request) => {
    const token = readCookie(CSRF_COOKIE);
    if (token && !['GET', 'HEAD'].includes(request.method)) {
      request.headers.set('X-CSRF-Token', token);
    }
    return request;
  });
}

export const ME_KEY = ['me'];

export function createQueryClient(): QueryClient {
  // The login may end at any moment, so any request may be the one to find out.
  const onError = (error: Error) => {
    if (error instanceof ApiError && error.code === 'not_authenticated') {
      queryClient.setQueryData(ME_KEY, null);
    }
    // The second step has just become mandatory: `/api/me` says so, and the app shows its page.
    if (error instanceof ApiError && error.code === 'totp_setup_required') {
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    }
  };
  // A list that was asked for before the change, and has not come yet, would be shown without it.
  // Refreshing waits for such an answer in place of asking again, so it is given up here.
  const onSuccess = () =>
    queryClient.cancelQueries({
      predicate: (query) => query.state.data === undefined && !query.isActive(),
    });
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError, onSuccess }),
    defaultOptions: {
      // Fail at once without internet. Waiting for it would pause a perimeter later, unseen.
      mutations: { networkMode: 'always' },
      queries: {
        retry: (count, error) =>
          count < 2 && !(error instanceof ApiError && error.status && error.status < 500),
      },
    },
  });
  return queryClient;
}

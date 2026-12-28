import { ApiError, getMe, login, logout, unwrap, type MeOut } from '@pet-tracker/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ME_KEY } from './api';

/** The logged-in user, or `null` when nobody is logged in. */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<MeOut | null> => {
      try {
        return await unwrap(getMe());
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string; totp_code?: string }) =>
      unwrap(login({ body: { ...body, client: 'PANEL' } })),
    onSuccess: ({ user }) => queryClient.setQueryData(ME_KEY, user),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(logout({ body: {} })),
    onSuccess: () => {
      queryClient.setQueryData(ME_KEY, null);
      // Nothing of this user may stay for the next one.
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== ME_KEY[0] });
    },
  });
}

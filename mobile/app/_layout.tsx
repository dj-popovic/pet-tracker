import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { ApiError } from '@pet-tracker/api-client';
import {
  focusManager,
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { configureApi } from '@/api';
import { liveFeed } from '@/live';
import { session, useSession, useSyncUser } from '@/session';
import { SimulatedMessages } from '@/ui/SimulatedMessages';
import { useColors } from '@/ui/theme';
import { UpdateGate } from '@/ui/UpdateGate';

export { ErrorBoundary } from 'expo-router';

void SplashScreen.preventAutoHideAsync();
configureApi();

// A list that was asked for before the change, and has not come yet, would be shown without it.
// Refreshing waits for such an answer in place of asking again, so it is given up here.
const onSuccess = () =>
  queryClient.cancelQueries({
    predicate: (query) => query.state.data === undefined && !query.isActive(),
  });
const queryClient: QueryClient = new QueryClient({
  mutationCache: new MutationCache({ onSuccess }),
  defaultOptions: {
    // Fail at once without internet. Waiting for it would pause a perimeter later, unseen.
    mutations: { networkMode: 'always' },
    queries: {
      retry: (count, error) =>
        count < 2 && !(error instanceof ApiError && error.status && error.status < 500),
    },
  },
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });

  useEffect(() => {
    void session.restore();
    // Refetch when the user comes back to the app.
    const subscription = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
      liveFeed.setActive(state === 'active');
    });
    return () => subscription.remove();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="auto" />
      {/* If a font fails to load, the system font is good enough. */}
      {(fontsLoaded || fontError) && (
        <UpdateGate>
          <Screens />
        </UpdateGate>
      )}
    </QueryClientProvider>
  );
}

function Screens() {
  const state = useSession();
  const colors = useColors();
  const loading = state.status === 'loading';
  const role = state.status === 'signedIn' ? state.user.role : null;
  useSyncUser(role !== null);

  useEffect(() => {
    if (!loading) SplashScreen.hide();
  }, [loading]);

  useEffect(() => {
    // Nothing of this user may stay for the next one, however the login ended.
    if (state.status !== 'signedOut') return;
    queryClient.clear();
    liveFeed.clear();
  }, [state.status]);

  if (loading) return null;
  const start = role === null ? 'auth/login' : role === 'OWNER' ? '(owner)' : '(operator)';
  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        {/* Never shown: "/" always leads to the first screen of the current user. */}
        <Stack.Protected guard={false} redirectTo={start}>
          <Stack.Screen name="index" />
        </Stack.Protected>
        <Stack.Protected guard={role === null} redirectTo={start}>
          <Stack.Screen name="auth/login" />
          <Stack.Screen name="auth/reset-password" />
          <Stack.Screen name="auth/invitation" />
        </Stack.Protected>
        <Stack.Protected guard={role !== null} redirectTo={start}>
          <Stack.Screen name="alarm/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={role === 'OWNER'} redirectTo={start}>
          <Stack.Screen name="(owner)" />
        </Stack.Protected>
        <Stack.Protected guard={role === 'OPERATOR' || role === 'ADMIN'} redirectTo={start}>
          <Stack.Screen name="(operator)" />
        </Stack.Protected>
      </Stack>
      {role !== null && <SimulatedMessages />}
    </>
  );
}

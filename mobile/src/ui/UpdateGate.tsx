import { getAppConfig, unwrap } from '@pet-tracker/api-client';
import { isOlderVersion } from '@pet-tracker/domain';
import { QueryClient, useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import * as SplashScreen from 'expo-splash-screen';
import { RefreshCw } from 'lucide-react-native';
import { useEffect, type ReactNode } from 'react';
import { Linking, Platform } from 'react-native';
import { Button, FormScreen, Notice, Txt } from './components';

const VERSION = Constants.expoConfig?.version ?? '';
const PACKAGE = Constants.expoConfig?.android?.package;

// Apart from the user's data, which is thrown away at logout.
const queryClient = new QueryClient();

/**
 * Stops a version that the server no longer supports. It asks when the app starts and whenever
 * the user comes back to it. Without an answer everything works, because alarms matter more.
 */
export function UpdateGate({ children }: { children: ReactNode }) {
  const config = useQuery(
    { queryKey: ['app-config'], queryFn: () => unwrap(getAppConfig()) },
    queryClient,
  );
  const isOld = config.data ? isOlderVersion(VERSION, config.data.min_version) : false;

  useEffect(() => {
    if (isOld) SplashScreen.hide();
  }, [isOld]);

  if (!isOld) return children;
  return (
    <FormScreen icon={RefreshCw} title="Ažurirajte aplikaciju">
      <Notice kind="warning">
        Ova verzija više ne radi. Praćenje ljubimca i pozivi zbog alarma rade i dalje.
      </Notice>
      <Txt>
        {Platform.OS === 'ios'
          ? 'Otvorite App Store, pronađite Pet Tracker i dodirnite „Ažuriraj“.'
          : 'Otvorite Google Play, pronađite Pet Tracker i dodirnite „Ažuriraj“.'}
      </Txt>
      {Platform.OS === 'android' && (
        <Button
          label="Otvori Google Play"
          onPress={() => void Linking.openURL(`market://details?id=${PACKAGE}`)}
        />
      )}
      <Button
        kind="secondary"
        label="Proveri ponovo"
        busy={config.isFetching}
        onPress={() => void config.refetch()}
      />
      <Txt variant="note">Vaša verzija: {VERSION}</Txt>
    </FormScreen>
  );
}

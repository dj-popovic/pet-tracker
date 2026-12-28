import type { AlarmDetailOut } from '@pet-tracker/api-client';
import {
  ALARM_EVENT,
  ALARM_TYPE,
  alarmText,
  distanceM,
  formatMeters,
  formatTime,
} from '@pet-tracker/domain';
import type { MapMarker } from '@pet-tracker/web-map/types';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Navigation, User, X } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useAlarm, useAlarmChanges } from '@/alarms';
import { useMyPlace } from '@/myPlace';
import { useSession } from '@/session';
import { OwnerActions, TakeOverButton } from '@/ui/AlarmActions';
import { AlarmState } from '@/ui/AlarmCard';
import { CallButton } from '@/ui/CallButton';
import { Button, Notice, Txt } from '@/ui/components';
import { MapButton } from '@/ui/MapButton';
import { Card, Page, QueryView } from '@/ui/page';
import { space, useColors } from '@/ui/theme';
import { TodayMap } from '@/ui/TodayMap';
import { LastPlace, PetHeader } from '@/ui/Tracking';

/** What opens from an alarm on the phone, for the owner and for the staff. */
export default function AlarmScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const alarm = useAlarm(id);
  const router = useRouter();
  const colors = useColors();
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: alarm.data ? ALARM_TYPE[alarm.data.type] : 'Alarm',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          headerBackVisible: false,
          // One way out, which also works when a message opened this screen.
          headerLeft: () => null,
          headerRight: () => (
            <View style={{ marginRight: space.sm }}>
              <MapButton icon={X} label="Zatvori" onPress={close} />
            </View>
          ),
        }}
      />
      <QueryView query={alarm}>
        {(data) => <Alarm alarm={data} refresh={alarm.refetch} />}
      </QueryView>
    </>
  );
}

function Alarm({ alarm, refresh }: { alarm: AlarmDetailOut; refresh: () => Promise<unknown> }) {
  const { pets, now } = useAlarmChanges();
  const user = useSession();
  const me = useMyPlace(useIsFocused());
  const pet = pets?.find(({ pet_id }) => pet_id === alarm.pet_id);
  const isOwner = user.status === 'signedIn' && user.user.role === 'OWNER';
  const isClosed = alarm.status === 'RESOLVED';
  const place = pet?.position;
  const text = alarmText(alarm);
  const phone: MapMarker[] = me.place
    ? [{ ...me.place, id: 'me', kind: 'ME', label: 'Vi', name: 'Vi' }]
    : [];
  return (
    <Page onRefresh={refresh}>
      <Card>
        {pet ? <PetHeader pet={pet} now={now} /> : <Txt variant="heading">{alarm.pet_name}</Txt>}
        <AlarmState alarm={alarm} now={now} />
        {text !== '' && <Txt>{text}</Txt>}
      </Card>
      {isOwner ? (
        <OwnerActions alarm={alarm} asked={alarm.help_offered} />
      ) : (
        <>
          {alarm.help_needed_at && (
            <Notice kind="error">Vlasnik traži pomoć ili ne odgovara. Pozovite ga.</Notice>
          )}
          <TakeOverButton alarm={alarm} />
        </>
      )}
      {!isClosed && pet && (
        <TodayMap pet={pet} now={now} extra={phone} near>
          <MapButton icon={User} label="Moja lokacija" active={me.on} onPress={me.toggle} />
        </TodayMap>
      )}
      {me.error && <Notice kind="warning">{me.error}</Notice>}
      {!isClosed && me.place && place && (
        <Txt variant="label">
          {`Od vas do poslednje lokacije: ${formatMeters(Math.round(distanceM(me.place, place)))}, vazdušnom linijom.`}
        </Txt>
      )}
      {!isClosed && pet && <LastPlace pet={pet} now={now} />}
      {!isClosed && place && <NavigateButton lat={place.lat} lon={place.lon} />}
      {isOwner
        ? alarm.duty && (
            <CallButton kind="secondary" phone={alarm.duty.phone} label="Pozovi operatera" />
          )
        : !isClosed && (
            <CallButton kind="secondary" phone={alarm.owner_phone} label="Pozovi vlasnika" />
          )}
      <Card title="Šta se do sada desilo">
        {alarm.events.map((event) => (
          <View key={event.id} accessible>
            <Txt variant="label">{ALARM_EVENT[event.type]}</Txt>
            <Txt variant="note">
              {[formatTime(event.at), event.actor, event.note].filter(Boolean).join(', ')}
            </Txt>
          </View>
        ))}
      </Card>
    </Page>
  );
}

/** Opens the map application of the phone. */
function NavigateButton({ lat, lon }: { lat: number; lon: number }) {
  const [failed, setFailed] = useState(false);
  const open = () => {
    setFailed(false);
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`).catch(() =>
      setFailed(true),
    );
  };
  return (
    <>
      <Button kind="secondary" icon={Navigation} label="Navigacija" onPress={open} />
      {failed && <Notice kind="error">Mapa ne može da se otvori na ovom uređaju.</Notice>}
    </>
  );
}

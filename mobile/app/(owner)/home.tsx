import { ALARM_TYPE, perimeterAreas, petMarkers } from '@pet-tracker/domain';
import { NOVI_SAD, type MapMarker } from '@pet-tracker/web-map/types';
import { useIsFocused, useRouter } from 'expo-router';
import { LocateFixed, PawPrint, Siren, User } from 'lucide-react-native';
import { useState } from 'react';
import { useNotifications } from '@/alarms';
import { useLive } from '@/live';
import { useMyPlace } from '@/myPlace';
import { Chips } from '@/ui/Chips';
import { Button, Notice } from '@/ui/components';
import { PUSH_OFF } from '@/ui/NotificationsCard';
import { MapButton } from '@/ui/MapButton';
import { LiveWaiting, MapScreen, useStable } from '@/ui/MapScreen';
import { MapView } from '@/ui/MapView';
import { LostReport } from '@/ui/LostReport';
import { EmptyState } from '@/ui/page';
import { LastPlace, LocateButton, PetHeader } from '@/ui/Tracking';
import { WalkActions } from '@/ui/WalkActions';

export default function HomeScreen() {
  const { pets, error, now } = useLive();
  const router = useRouter();
  const notifications = useNotifications();
  const me = useMyPlace(useIsFocused());
  const [chosen, setChosen] = useState<string>();
  // Changes when the user asks to see the pet again.
  const [again, setAgain] = useState(0);
  const pet = pets?.find(({ pet_id }) => pet_id === chosen) ?? pets?.[0];

  const markers: MapMarker[] = pet ? petMarkers(pet, now, true) : [];
  if (me.place) markers.push({ ...me.place, id: 'me', kind: 'ME', label: 'Vi', name: 'Vi' });
  const focus = markers.length > 0 ? markers : [pet?.residence ?? NOVI_SAD];
  if (pet?.residence) {
    markers.unshift({ ...pet.residence, id: 'home', kind: 'HOME', label: 'Mesto boravka' });
  }
  const content = useStable({ markers, areas: pet ? perimeterAreas(pet) : [] });

  if (!pets) return <LiveWaiting error={error} />;
  if (!pet) {
    return (
      <EmptyState icon={PawPrint}>
        Praćenje još nije uključeno. Počinje kada ljubimac dobije ogrlicu.
      </EmptyState>
    );
  }
  return (
    <MapScreen
      top={
        pets.length > 1 && (
          <Chips
            label="Ljubimac"
            value={pet.pet_id}
            options={pets.map(({ pet_id, name }) => ({ value: pet_id, label: name }))}
            onChange={setChosen}
          />
        )
      }
      map={
        <MapView
          label={`Mapa: ${pet.name}`}
          content={content}
          focus={focus}
          focusKey={[pet.pet_id, again, Boolean(pet.position), Boolean(me.place)].join()}
        >
          <MapButton
            icon={LocateFixed}
            label="Prikaži ljubimca"
            onPress={() => setAgain(again + 1)}
          />
          <MapButton icon={User} label="Moja lokacija" active={me.on} onPress={me.toggle} />
        </MapView>
      }
    >
      <PetHeader pet={pet} now={now} />
      {/* Of every pet, not only of the one on the map. */}
      {pets.flatMap(({ pet_id, name, alarms }) =>
        alarms.map((alarm) => (
          <Button
            key={alarm.id}
            kind="danger"
            icon={Siren}
            label={[pet_id !== pet.pet_id && name, ALARM_TYPE[alarm.type]]
              .filter(Boolean)
              .join(': ')}
            onPress={() => router.push(`/alarm/${alarm.id}`)}
          />
        )),
      )}
      {notifications.data?.push_enabled === false && (
        <>
          <Notice kind="error">{PUSH_OFF}</Notice>
          <Button
            kind="secondary"
            label="Podešavanje obaveštenja"
            onPress={() => router.push('/profile')}
          />
        </>
      )}
      {error !== null && (
        <Notice kind="error">Nema veze sa serverom. Lokacija se trenutno ne osvežava.</Notice>
      )}
      {me.error && <Notice kind="warning">{me.error}</Notice>}
      <WalkActions
        key={`walk-${pet.pet_id}`}
        pet={pet}
        others={pets.filter(({ pet_id }) => pet_id !== pet.pet_id)}
        now={now}
      />
      <LastPlace pet={pet} now={now} />
      <LocateButton key={`locate-${pet.pet_id}`} pet={pet} />
      <LostReport
        key={`lost-${pet.pet_id}`}
        pet={{ id: pet.pet_id, name: pet.name, status: pet.status }}
        now={now}
      />
    </MapScreen>
  );
}

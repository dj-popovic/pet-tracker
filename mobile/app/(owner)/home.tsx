import { perimeterAreas, petMarkers } from '@pet-tracker/domain';
import { NOVI_SAD, type MapMarker } from '@pet-tracker/web-map/types';
import { useIsFocused } from 'expo-router';
import { LocateFixed, PawPrint, User } from 'lucide-react-native';
import { useState } from 'react';
import { useLive } from '@/live';
import { useMyPlace } from '@/myPlace';
import { Chips } from '@/ui/Chips';
import { Notice } from '@/ui/components';
import { MapButton } from '@/ui/MapButton';
import { LiveWaiting, MapScreen, useStable } from '@/ui/MapScreen';
import { MapView } from '@/ui/MapView';
import { EmptyState } from '@/ui/page';
import { LastPlace, LocateButton, PetHeader } from '@/ui/Tracking';

export default function HomeScreen() {
  const { pets, error, now } = useLive();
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
      {error !== null && (
        <Notice kind="error">Nema veze sa serverom. Lokacija se trenutno ne osvežava.</Notice>
      )}
      {me.error && <Notice kind="warning">{me.error}</Notice>}
      <LastPlace pet={pet} now={now} />
      <LocateButton key={pet.pet_id} pet={pet} />
    </MapScreen>
  );
}

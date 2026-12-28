import type { LivePetOut, PetOut, PositionOut } from '@pet-tracker/api-client';
import {
  describePet,
  exactPoints,
  localToday,
  perimeterAreas,
  PET_STATUS,
  petMarkers,
  trackParts,
} from '@pet-tracker/domain';
import type { MapMarker } from '@pet-tracker/web-map/types';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { History } from 'lucide-react-native';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { photoSource } from '@/api';
import { useLive } from '@/live';
import { usePet } from '@/queries';
import { CallButton } from '@/ui/CallButton';
import { Button, Txt } from '@/ui/components';
import { LostReport } from '@/ui/LostReport';
import { useStable } from '@/ui/MapScreen';
import { MapView } from '@/ui/MapView';
import { Card, Detail, Page, QueryView } from '@/ui/page';
import { useHistory } from '@/ui/PetHistory';
import { space, useColors } from '@/ui/theme';
import { LastPlace, LocateButton, PetHeader } from '@/ui/Tracking';
import { WalkActions } from '@/ui/WalkActions';

/** What somebody needs who is looking for the pet: where it is, how it looks and behaves. */
export default function OperatorPetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pet = usePet(id);
  const router = useRouter();
  const { pets, now } = useLive();
  const live = pets?.find(({ pet_id }) => pet_id === id);
  return (
    <QueryView query={pet}>
      {(data) => {
        const status = live?.status ?? data.status;
        const { vet_clinic: clinic } = data;
        return (
          <Page onRefresh={pet.refetch}>
            {live ? (
              <Card>
                <PetHeader pet={live} now={now} />
                <TodayMap pet={live} now={now} />
                <LastPlace pet={live} now={now} />
                <LocateButton pet={live} />
                <WalkActions pet={live} now={now} staff />
              </Card>
            ) : (
              <Card title={data.name}>
                <Txt>Ljubimac trenutno ne nosi uređaj.</Txt>
              </Card>
            )}
            <CallButton phone={data.owner.phone} label="Pozovi vlasnika" />
            {clinic?.phone && (
              <CallButton kind="secondary" phone={clinic.phone} label="Pozovi veterinara" />
            )}
            <LostReport pet={{ id, name: data.name, status }} now={now} />
            <Button
              kind="secondary"
              icon={History}
              label="Istorija kretanja"
              onPress={() => router.push(`/live-map/${id}/history`)}
            />
            <Photos pet={data} />
            <Card title="Vlasnik i status">
              <Detail label="Vlasnik" value={`${data.owner.first_name} ${data.owner.last_name}`} />
              <Detail label="Telefon" value={data.owner.phone} />
              <Detail label="Status ljubimca" value={PET_STATUS[status]} />
            </Card>
            {describePet(data).map(({ title, rows }) => (
              <Card key={title} title={title}>
                {rows.map((row) => (
                  <Detail key={row.label} {...row} />
                ))}
              </Card>
            ))}
          </Page>
        );
      }}
    </QueryView>
  );
}

/** Today's way, which grows as new places arrive. */
function TodayMap({ pet, now }: { pet: LivePetOut; now: number }) {
  const colors = useColors();
  const history = useHistory(pet.pet_id, localToday());
  const [added, setAdded] = useState<PositionOut[]>([]);
  const { position } = pet;
  if (position && added.at(-1)?.time !== position.time) setAdded([...added, position]);

  const known = exactPoints(history.data?.points ?? []);
  const end = known.at(-1)?.time ?? '';
  const newer = added.filter(({ time }) => Date.parse(time) > (Date.parse(end) || 0));
  const points = [...known, ...newer];
  const markers: MapMarker[] = petMarkers(pet, now, true);
  if (pet.residence) {
    markers.unshift({ ...pet.residence, id: 'home', kind: 'HOME', label: 'Mesto boravka' });
  }
  const content = useStable({
    markers,
    areas: perimeterAreas(pet),
    track: trackParts(points).map((part) => part.map(({ lat, lon }) => ({ lat, lon }))),
  });
  return (
    <View style={[styles.map, { borderColor: colors.border }]}>
      <MapView
        label={`Današnji trag: ${pet.name}`}
        content={content}
        focus={points.length > 0 ? points : markers}
        focusKey={String(history.isSuccess)}
      />
    </View>
  );
}

function Photos({ pet }: { pet: PetOut }) {
  if (pet.photos.length === 0) return null;
  return (
    <ScrollView horizontal contentContainerStyle={styles.photos}>
      {pet.photos.map(({ id, url }) => (
        <Image
          key={id}
          source={photoSource(url)}
          accessibilityLabel={`Slika: ${pet.name}`}
          style={styles.photo}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  map: { height: 320, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  photos: { gap: space.sm + 4 },
  photo: { width: 240, height: 240, borderRadius: 16 },
});

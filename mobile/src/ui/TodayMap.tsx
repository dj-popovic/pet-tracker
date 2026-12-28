import type { LivePetOut, PositionOut } from '@pet-tracker/api-client';
import {
  exactPoints,
  localToday,
  perimeterAreas,
  petMarkers,
  trackParts,
} from '@pet-tracker/domain';
import type { MapMarker } from '@pet-tracker/web-map/types';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useStable } from './MapScreen';
import { MapView } from './MapView';
import { useHistory } from './PetHistory';
import { useColors } from './theme';

/** Today's way, which grows as new places arrive. */
export function TodayMap({
  pet,
  now,
  extra = [],
  near = false,
  children,
}: {
  pet: LivePetOut;
  now: number;
  /** More places to show, such as the phone. */
  extra?: MapMarker[];
  /** Look at where the pet is now, and not at the whole way. */
  near?: boolean;
  /** Buttons over the map. */
  children?: ReactNode;
}) {
  const colors = useColors();
  const history = useHistory(pet.pet_id, localToday());
  const [added, setAdded] = useState<PositionOut[]>([]);
  const { position } = pet;
  if (position && added.at(-1)?.time !== position.time) setAdded([...added, position]);

  const known = exactPoints(history.data?.points ?? []);
  const end = known.at(-1)?.time ?? '';
  const newer = added.filter(({ time }) => Date.parse(time) > (Date.parse(end) || 0));
  const points = [...known, ...newer];
  const markers: MapMarker[] = [...petMarkers(pet, now, true), ...extra];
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
        focus={near || points.length === 0 ? markers : points}
        focusKey={[history.isSuccess, extra.length].join()}
      >
        {children}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { height: 320, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
});

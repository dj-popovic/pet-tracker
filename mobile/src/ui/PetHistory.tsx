import {
  addDays,
  dayBounds,
  exactPoints,
  formatDate,
  formatTime,
  localToday,
  plural,
  trackParts,
} from '@pet-tracker/domain';
import { listPositions } from '@pet-tracker/api-client';
import type { MapMarker } from '@pet-tracker/web-map/types';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, MapPinOff } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { session } from '@/session';
import { Txt } from './components';
import { MapButton } from './MapButton';
import { MapScreen, useStable } from './MapScreen';
import { MapView } from './MapView';
import { EmptyState, QueryView } from './page';
import { SelectField } from './SelectField';
import { space } from './theme';

/** The server gives an owner the last 30 days. */
const DAYS = 30;

/** The way of one pet, day by day. */
export function PetHistory({ petId, top }: { petId: string; top?: ReactNode }) {
  const today = localToday();
  const [day, setDay] = useState(today);
  const history = useHistory(petId, day);
  const days = Array.from({ length: DAYS }, (_, index) => addDays(today, -index));
  const index = days.indexOf(day);
  const name = (date: string) =>
    date === today ? 'Danas' : date === days[1] ? 'Juče' : formatDate(date);
  const earlier = days[index + 1];
  const later = days[index - 1];

  return (
    <View style={styles.fill}>
      {top}
      <View style={styles.days}>
        {earlier && (
          <MapButton icon={ChevronLeft} label="Prethodni dan" onPress={() => setDay(earlier)} />
        )}
        <View style={styles.fill}>
          <SelectField
            label="Dan"
            list
            value={day}
            options={days.map((value) => ({ value, label: name(value) }))}
            onChange={setDay}
          />
        </View>
        {later && (
          <MapButton icon={ChevronRight} label="Sledeći dan" onPress={() => setDay(later)} />
        )}
      </View>
      <QueryView query={history}>
        {({ points }) => {
          const exact = exactPoints(points);
          const last = exact.at(-1);
          if (!last) {
            return (
              <EmptyState icon={MapPinOff}>
                {points.length > 0
                  ? 'Za ovaj dan postoje samo približne lokacije, pa trag ne može da se nacrta.'
                  : 'Za ovaj dan nema lokacija.'}
              </EmptyState>
            );
          }
          const track = trackParts(exact);
          const from = formatTime(exact[0]?.time ?? last.time);
          return (
            <MapScreen map={<Track key={day} track={track} />}>
              <Txt>
                {`Od ${from} do ${formatTime(last.time)}, ${plural(exact.length, 'lokacija', 'lokacije', 'lokacija')}.`}
                {track.length > 1 && ' Gde je linija prekinuta, ogrlica se nije javljala.'}
              </Txt>
            </MapScreen>
          );
        }}
      </QueryView>
    </View>
  );
}

/** The first and the last place have their time, so the direction is clear. */
function Track({ track }: { track: ReturnType<typeof trackParts> }) {
  const points = track.flat();
  const [first, last] = [points[0], points.at(-1)];
  const markers: MapMarker[] = [];
  if (first && last && first !== last) {
    const time = formatTime(first.time);
    const { lat, lon } = first;
    markers.push({ id: 'first', kind: 'PIN', lat, lon, label: `Početak u ${time}`, name: time });
  }
  if (last) {
    const time = formatTime(last.time);
    const { lat, lon } = last;
    markers.push({
      id: 'last',
      kind: 'FRESH',
      lat,
      lon,
      label: `Kraj u ${time}`,
      name: time,
      selected: true,
    });
  }
  const content = useStable({
    markers,
    track: track.map((part) => part.map(({ lat, lon }) => ({ lat, lon }))),
  });
  return <MapView label="Trag kretanja" content={content} focus={points} focusKey="track" />;
}

export function useHistory(petId: string, day: string) {
  return useQuery({
    queryKey: ['history', petId, day],
    queryFn: () => {
      const { from, to } = dayBounds(day);
      return session.request((options) =>
        listPositions({ ...options, path: { pet_id: petId }, query: { from, to } }),
      );
    },
    // Every look at the history is recorded, so it is not repeated behind the user's back.
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  days: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
});

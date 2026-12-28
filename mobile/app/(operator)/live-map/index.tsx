import {
  matchesPet,
  perimeterAreas,
  petMarkers,
  TRACKING,
  trackingState,
  type TrackingState,
} from '@pet-tracker/domain';
import { NOVI_SAD } from '@pet-tracker/web-map/types';
import { useRouter } from 'expo-router';
import { List, Map as MapIcon, Maximize, PawPrint, Search } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useLive } from '@/live';
import { CallButton } from '@/ui/CallButton';
import { Chips } from '@/ui/Chips';
import { Button, Notice, Txt } from '@/ui/components';
import { MapButton } from '@/ui/MapButton';
import { LiveWaiting, MapScreen, useStable } from '@/ui/MapScreen';
import { MapView } from '@/ui/MapView';
import { EmptyState } from '@/ui/page';
import { PetPicture } from '@/ui/PetPicture';
import { font, space, useColors } from '@/ui/theme';
import { LastPlace, PetHeader, TrackingBadge } from '@/ui/Tracking';

const STATES = Object.keys(TRACKING) as TrackingState[];

export default function LiveMapScreen() {
  const { pets, error, now } = useLive();
  const router = useRouter();
  const colors = useColors();
  const [search, setSearch] = useState('');
  const [state, setState] = useState<TrackingState | 'ALL'>('ALL');
  const [asList, setAsList] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Changes when the user asks for all the pets.
  const [overview, setOverview] = useState(0);

  const found = (pets ?? [])
    .filter((pet) => matchesPet(pet, search))
    .map((pet) => ({ pet, state: trackingState(pet, now) }));
  const shown = found.filter((item) => state === 'ALL' || item.state === state);
  const selected = shown.find(({ pet }) => pet.pet_id === selectedId)?.pet;
  const markers = shown.flatMap(({ pet }) => petMarkers(pet, now, pet === selected));
  const content = useStable({
    markers,
    areas: selected ? perimeterAreas(selected) : [],
    cluster: true,
  });

  if (!pets) return <LiveWaiting error={error} />;
  const count = (key: TrackingState) => found.filter((item) => item.state === key).length;
  const top = (
    <View>
      <View style={styles.top}>
        <View
          style={[
            styles.search,
            { backgroundColor: colors.surface, borderColor: colors.controlBorder },
          ]}
        >
          <Search size={22} color={colors.textMuted} />
          <TextInput
            accessibilityLabel="Ime, vlasnik, telefon, IMEI ili broj čipa"
            placeholder="Ime, vlasnik, telefon"
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            clearButtonMode="while-editing"
            value={search}
            onChangeText={setSearch}
            style={[styles.input, { color: colors.text }]}
          />
        </View>
        <MapButton
          icon={asList ? MapIcon : List}
          label={asList ? 'Prikaži mapu' : 'Prikaži listu'}
          onPress={() => setAsList(!asList)}
        />
      </View>
      <Chips
        label="Stanje"
        value={state}
        options={[
          { value: 'ALL', label: `Svi (${found.length})` },
          ...STATES.filter((key) => key === state || count(key) > 0).map((key) => ({
            value: key,
            label: `${TRACKING[key]} (${count(key)})`,
          })),
        ]}
        onChange={setState}
      />
      {error !== null && (
        <View style={styles.notice}>
          <Notice kind="error">Nema veze sa serverom. Lokacije se trenutno ne osvežavaju.</Notice>
        </View>
      )}
    </View>
  );

  if (asList) {
    return (
      <View style={styles.fill}>
        {top}
        <FlatList
          data={shown}
          keyExtractor={({ pet }) => pet.pet_id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <EmptyState icon={PawPrint}>
              {pets.length > 0
                ? 'Nijedan ljubimac ne odgovara pretrazi i filteru.'
                : 'Nijedan ljubimac trenutno ne nosi uređaj.'}
            </EmptyState>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/live-map/${item.pet.pet_id}`)}
              style={({ pressed }) => [
                styles.row,
                { backgroundColor: colors.surface, borderBottomColor: colors.border },
                pressed && styles.pressed,
              ]}
            >
              <PetPicture path={item.pet.photo?.thumb_url} size={48} />
              <View style={styles.fill}>
                <Txt variant="label">{item.pet.name}</Txt>
                <Txt variant="note">{item.pet.owner_name}</Txt>
              </View>
              <View style={styles.state}>
                <TrackingBadge pet={item.pet} now={now} />
              </View>
            </Pressable>
          )}
        />
      </View>
    );
  }

  const focus = selected ? markers.filter(({ id }) => id.startsWith(selected.pet_id)) : markers;
  return (
    <MapScreen
      top={top}
      map={
        <MapView
          label="Mapa sa ljubimcima"
          content={content}
          focus={focus.length > 0 ? focus : [NOVI_SAD]}
          // Stays in place when a pet is only no longer selected.
          focusKey={selected ? selected.pet_id : `all-${overview}-${pets.length > 0}`}
          onSelect={(id) =>
            setSelectedId(shown.find(({ pet }) => id.startsWith(pet.pet_id))?.pet.pet_id ?? null)
          }
        >
          <MapButton
            icon={Maximize}
            label="Prikaži sve"
            onPress={() => {
              setSelectedId(null);
              setOverview(overview + 1);
            }}
          />
        </MapView>
      }
    >
      {selected && (
        <>
          <PetHeader pet={selected} now={now} />
          <LastPlace pet={selected} now={now} />
          <Button
            label="Otvori ljubimca"
            onPress={() => router.push(`/live-map/${selected.pet_id}`)}
          />
          <CallButton kind="secondary" phone={selected.owner_phone} label="Pozovi vlasnika" />
        </>
      )}
    </MapScreen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
  },
  search: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.sm + 4,
    borderWidth: 1.5,
    borderRadius: 12,
  },
  input: { flex: 1, minWidth: 0, minHeight: 48, fontFamily: font.regular, fontSize: 17 },
  notice: { paddingHorizontal: space.md, paddingBottom: space.sm },
  row: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm + 4,
    paddingHorizontal: space.md,
    borderBottomWidth: 1,
  },
  state: { flexShrink: 1, maxWidth: '50%' },
  pressed: { opacity: 0.7 },
});

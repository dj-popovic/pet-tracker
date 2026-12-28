import { errorText, locateNow, type LivePetOut } from '@pet-tracker/api-client';
import {
  formatAgo,
  formatDateTime,
  placeState,
  POSITION_SOURCE,
  trackingState,
  trackingText,
} from '@pet-tracker/domain';
import { useMutation } from '@tanstack/react-query';
import {
  BatteryMedium,
  Clock,
  Footprints,
  House,
  LinkBroken,
  LoaderCircle,
  Radio,
  RefreshCw,
  Search,
  Siren,
  TriangleAlert,
  WifiOff,
} from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { session } from '@/session';
import { Button, Notice, Txt } from './components';
import { PetPicture } from './PetPicture';
import { space, useColors } from './theme';

const ICON = {
  LOST: Siren,
  REMOVED: LinkBroken,
  WALK: Footprints,
  OUTSIDE: TriangleAlert,
  SUSPECT: Search,
  INSIDE: House,
  FRESH: Radio,
  OLD: Clock,
  OFFLINE: WifiOff,
  WAITING: LoaderCircle,
};

/** The same color as the marker on the map. */
export function TrackingBadge({ pet, now }: { pet: LivePetOut; now: number }) {
  const colors = useColors();
  const state = trackingState(pet, now);
  const text = trackingText(pet, now);
  const color = {
    LOST: colors.statusOutside,
    REMOVED: colors.statusOutside,
    WALK: colors.statusWalk,
    OUTSIDE: colors.statusOutside,
    SUSPECT: colors.statusChecking,
    INSIDE: colors.statusInside,
    FRESH: colors.text,
    OLD: colors.statusChecking,
    OFFLINE: colors.statusOffline,
    WAITING: colors.textMuted,
  }[state];
  const Icon = ICON[state];
  return (
    <View accessible accessibilityLabel={text} style={styles.row}>
      <Icon size={18} color={color} style={styles.icon} />
      <Txt variant="label" style={[styles.shrink, { color }]}>
        {text}
      </Txt>
    </View>
  );
}

export function PetHeader({ pet, now }: { pet: LivePetOut; now: number }) {
  const colors = useColors();
  const { battery_percent: battery } = pet.device;
  return (
    <View style={styles.header}>
      <PetPicture path={pet.photo?.thumb_url} size={56} />
      <View style={styles.fill}>
        <Txt variant="heading">{pet.name}</Txt>
        <TrackingBadge pet={pet} now={now} />
      </View>
      {battery !== null && (
        <View accessible accessibilityLabel={`Baterija ogrlice: ${battery}%`} style={styles.row}>
          <BatteryMedium size={22} color={colors.text} />
          <Txt variant="label">{battery}%</Txt>
        </View>
      )}
    </View>
  );
}

/** When the place is from. An old place is never shown as the current one. */
export function LastPlace({ pet, now }: { pet: LivePetOut; now: number }) {
  const { position, approximate, device } = pet;
  const state = placeState(pet, now);
  const when = (time: string) => `${formatAgo(time, now)} (${formatDateTime(time)})`;
  const source = approximate?.source ? `, ${POSITION_SOURCE[approximate.source]}` : '';
  const { perimeter } = pet;
  return (
    <>
      {position && state !== 'FRESH' && (
        <Notice kind="warning">Ovo nije trenutna lokacija, nego poslednja poznata.</Notice>
      )}
      <View accessible>
        <Txt variant="note">Poslednja lokacija</Txt>
        <Txt variant="label">{position ? when(position.time) : 'Ogrlica je još nije poslala.'}</Txt>
      </View>
      {approximate && (
        <View accessible>
          <Txt variant="note">Novija, ali samo približna lokacija{source}</Txt>
          <Txt variant="label">{when(approximate.time)}</Txt>
        </View>
      )}
      {state === 'OFFLINE' && device.last_seen_at && (
        <View accessible>
          <Txt variant="note">Ogrlica se poslednji put javila</Txt>
          <Txt variant="label">{when(device.last_seen_at)}</Txt>
        </View>
      )}
      {!perimeter && (
        <Notice kind="warning">
          Perimetar još nije nacrtan, pa za sada nema alarma kada ljubimac izađe.
        </Notice>
      )}
    </>
  );
}

/** Shown only when the collar understands the command. */
export function LocateButton({ pet }: { pet: LivePetOut }) {
  const locate = useMutation({
    mutationFn: () =>
      session.request((options) => locateNow({ ...options, path: { pet_id: pet.pet_id } })),
  });
  if (!pet.device.can_locate) return null;
  return (
    <>
      <Button
        kind="secondary"
        icon={RefreshCw}
        label="Osveži lokaciju"
        busy={locate.isPending}
        onPress={() => locate.mutate()}
      />
      {locate.isError && <Notice kind="error">{errorText(locate.error)}</Notice>}
      {locate.isSuccess && (
        <Notice kind="success">Zahtev je poslat. Nova lokacija stiže za nekoliko minuta.</Notice>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  icon: { flexShrink: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
});

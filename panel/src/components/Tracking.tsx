import { errorText, locateNow, unwrap, type LivePetOut } from '@pet-tracker/api-client';
import {
  formatAgo,
  formatDateTime,
  placeState,
  POSITION_SOURCE,
  TRACKING,
  trackingState,
  trackingText,
} from '@pet-tracker/domain';
import { useMutation } from '@tanstack/react-query';
import {
  Clock,
  Footprints,
  House,
  LinkBroken,
  LoaderCircle,
  Radio,
  Search,
  Siren,
  TriangleAlert,
  WifiOff,
} from 'lucide-react';
import { Details } from './Details';
import { Button, Notice } from './ui';

const LOOK = {
  LOST: { icon: Siren, color: 'text-status-outside' },
  REMOVED: { icon: LinkBroken, color: 'text-status-outside' },
  WALK: { icon: Footprints, color: 'text-status-walk' },
  OUTSIDE: { icon: TriangleAlert, color: 'text-status-outside' },
  SUSPECT: { icon: Search, color: 'text-status-checking' },
  INSIDE: { icon: House, color: 'text-status-inside' },
  FRESH: { icon: Radio, color: 'text-text' },
  OLD: { icon: Clock, color: 'text-status-checking' },
  OFFLINE: { icon: WifiOff, color: 'text-status-offline' },
  WAITING: { icon: LoaderCircle, color: 'text-text-muted' },
} as const;

/** The same color as the marker on the map. */
export function TrackingBadge({ pet, now }: { pet: LivePetOut; now: number }) {
  const { icon: Icon, color } = LOOK[trackingState(pet, now)];
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${color}`}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {trackingText(pet, now)}
    </span>
  );
}

/** When a place is from, always with its age. An old place is never shown as the current one. */
export function TrackingDetails({ pet, now }: { pet: LivePetOut; now: number }) {
  const { position, approximate, device } = pet;
  const when = (time: string) => `${formatDateTime(time)}, ${formatAgo(time, now)}`;
  const place = placeState(pet, now);
  return (
    <Details
      stacked
      rows={[
        // The state of the perimeter comes first, but it does not say how old the place is.
        ['Veza', place !== trackingState(pet, now) && TRACKING[place]],
        ['Poslednja lokacija', position ? when(position.time) : 'Ogrlica je još nije poslala'],
        [
          'Približna lokacija',
          approximate &&
            `${when(approximate.time)}${approximate.source ? ` (${POSITION_SOURCE[approximate.source]})` : ''}`,
        ],
        ['Ogrlica se javila', device.last_seen_at ? when(device.last_seen_at) : 'Još nijednom'],
        ['Baterija', device.battery_percent !== null && `${device.battery_percent}%`],
      ]}
    />
  );
}

export function LocateButton({ pet }: { pet: LivePetOut }) {
  const locate = useMutation({
    mutationFn: () => unwrap(locateNow({ path: { pet_id: pet.pet_id } })),
  });
  if (!pet.device.can_locate) return null;
  return (
    <>
      <Button
        type="button"
        kind="secondary"
        busy={locate.isPending}
        onClick={() => locate.mutate()}
      >
        Osveži lokaciju
      </Button>
      {locate.isError && <Notice kind="error">{errorText(locate.error)}</Notice>}
      {locate.isSuccess && (
        <Notice kind="success">Zahtev je poslat. Nova lokacija stiže za nekoliko minuta.</Notice>
      )}
    </>
  );
}

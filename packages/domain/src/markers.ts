import type { LivePetOut, Point } from '@pet-tracker/api-client';
import { placeState, TRACKING, trackingState, trackingText, type TrackingState } from './live';

/** The markers of one pet: the last GPS place, and a newer approximate one if there is one. */
export function petMarkers(pet: LivePetOut, now: number, selected: boolean) {
  const state = trackingState(pet, now);
  const place = placeState(pet, now);
  const isOld = place !== 'FRESH';
  const { position, approximate } = pet;
  const markers: PetMarker[] = [];
  if (position && state !== 'WAITING') {
    markers.push({
      id: pet.pet_id,
      kind: state,
      lat: position.lat,
      lon: position.lon,
      // An escape is also shown when the place is old, but never as if it was current.
      label: [pet.name, trackingText(pet, now), isOld && state !== place && TRACKING[place]]
        .filter(Boolean)
        .join(', '),
      isOld,
      name: pet.name,
      selected,
      accuracyM: selected ? position.accuracy_m : null,
    });
  }
  // For the others it would only be in the way, unless there is nothing else.
  if (approximate && (selected || !position)) {
    markers.push({
      id: position ? `${pet.pet_id}-approximate` : pet.pet_id,
      kind: 'APPROXIMATE',
      lat: approximate.lat,
      lon: approximate.lon,
      label: `${pet.name}, približna lokacija`,
      name: position ? 'Približno' : pet.name,
      accuracyM: approximate.accuracy_m,
    });
  }
  return markers;
}

type PetMarker = {
  id: string;
  kind: Exclude<TrackingState, 'WAITING'> | 'APPROXIMATE';
  lat: number;
  lon: number;
  label: string;
  name: string;
  selected?: boolean;
  isOld?: boolean;
  accuracyM: number | null;
};

/** The perimeter of one pet, for the map. */
export function perimeterAreas({ perimeter }: Pick<LivePetOut, 'perimeter'>): PerimeterArea[] {
  if (!perimeter) return [];
  const { center, radius_m, points } = perimeter;
  return [center && radius_m ? { center, radiusM: radius_m } : { points }];
}

type PerimeterArea = { center: Point; radiusM: number } | { points: Point[] };

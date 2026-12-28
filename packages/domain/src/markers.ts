import type { LivePetOut } from '@pet-tracker/api-client';
import { TRACKING, trackingState } from './live';

/** The markers of one pet: the last GPS place, and a newer approximate one if there is one. */
export function petMarkers(pet: LivePetOut, now: number, selected: boolean) {
  const state = trackingState(pet, now);
  const { position, approximate } = pet;
  const markers: PetMarker[] = [];
  if (position && state !== 'WAITING') {
    markers.push({
      id: pet.pet_id,
      kind: state,
      lat: position.lat,
      lon: position.lon,
      label: `${pet.name}, ${TRACKING[state].toLowerCase()}`,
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
  kind: 'FRESH' | 'OLD' | 'OFFLINE' | 'APPROXIMATE';
  lat: number;
  lon: number;
  label: string;
  name: string;
  selected?: boolean;
  accuracyM: number | null;
};

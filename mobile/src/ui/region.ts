import type { LatLon } from '@pet-tracker/web-map/types';

/** About 600 meters: the streets around one place are readable. */
const SMALLEST = 0.006;

/** The part of the map that shows all the places, with some room around them. */
export function regionOf(places: LatLon[]) {
  const lats = places.map(({ lat }) => lat);
  const lons = places.map(({ lon }) => lon);
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  const [west, east] = [Math.min(...lons), Math.max(...lons)];
  return {
    latitude: (south + north) / 2,
    longitude: (west + east) / 2,
    latitudeDelta: Math.max((north - south) * 1.5, SMALLEST),
    longitudeDelta: Math.max((east - west) * 1.5, SMALLEST),
  };
}

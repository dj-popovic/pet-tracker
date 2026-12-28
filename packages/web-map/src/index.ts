import type { MapOptions, WebMap } from './types';

export { markerElement } from './marker';
export * from './types';

/** Google Maps when there is a key. Otherwise OpenStreetMap, for development and the demo. */
export async function createWebMap(element: HTMLElement, options: MapOptions): Promise<WebMap> {
  if (options.googleKey) {
    const { createGoogleMap } = await import('./google');
    return createGoogleMap(element, options.googleKey, options);
  }
  const { createLeafletMap } = await import('./leaflet');
  return createLeafletMap(element, options);
}

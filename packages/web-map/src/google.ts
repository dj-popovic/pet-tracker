/// <reference types="google.maps" />
import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { MarkerClusterer } from '@googlemaps/markerclusterer';
import { AREA_COLOR, clusterElement, looks, markerElement, PET_KINDS, TRACK_COLOR } from './marker';
import { NOVI_SAD, STREET_ZOOM, type MapMarker, type MapOptions, type WebMap } from './types';

/**
 * Google charges for every map that is created. A closed map waits here for the next page, so
 * that one login usually needs one map.
 */
const idle: { map: google.maps.Map; node: HTMLElement }[] = [];

let configured = false;

/** https://developers.google.com/maps/documentation/javascript/advanced-markers/overview */
export async function createGoogleMap(
  element: HTMLElement,
  key: string,
  { googleMapId = 'DEMO_MAP_ID', onSelect, onClick, onDrag }: MapOptions,
): Promise<WebMap> {
  if (!configured) {
    configured = true;
    setOptions({ key, v: 'weekly', language: 'sr-Latn', region: 'RS' });
  }
  const [
    { Map: GoogleMap, Circle, Polygon, Polyline },
    { AdvancedMarkerElement },
    { LatLngBounds, ControlPosition },
  ] = await Promise.all([importLibrary('maps'), importLibrary('marker'), importLibrary('core')]);
  const reused = idle.pop();
  const node = reused?.node ?? document.createElement('div');
  node.style.height = '100%';
  element.append(node);
  const options = {
    mapId: googleMapId,
    center: { lat: NOVI_SAD.lat, lng: NOVI_SAD.lon },
    zoom: 13,
    disableDefaultUI: true,
    zoomControl: true,
    zoomControlOptions: { position: ControlPosition.INLINE_END_BLOCK_START },
    clickableIcons: false,
    gestureHandling: 'greedy',
  };
  const map = reused?.map ?? new GoogleMap(node, options);
  if (onClick) {
    map.addListener('click', ({ latLng }: google.maps.MapMouseEvent) => {
      if (latLng) onClick({ lat: latLng.lat(), lon: latLng.lng() });
    });
  }

  type Shown = {
    marker: google.maps.marker.AdvancedMarkerElement;
    looks: string;
    clustered: boolean;
  };
  const shown = new Map<string, Shown>();
  let shapes: (google.maps.Circle | google.maps.Polygon | google.maps.Polyline)[] = [];
  // It is under the pointer, so only the pointer moves it.
  let dragged: string | null = null;
  const centered = (
    content: HTMLElement,
    position: google.maps.LatLng | google.maps.LatLngLiteral,
  ) => {
    const marker = new AdvancedMarkerElement({ position, anchorLeft: '-50%', anchorTop: '-50%' });
    marker.append(content);
    return marker;
  };
  const clusterer = new MarkerClusterer({
    map,
    renderer: {
      render: ({ count, position }) => {
        const marker = centered(clusterElement(count), position);
        marker.gmpClickable = true;
        marker.zIndex = 500;
        return marker;
      },
    },
  });

  const remove = (id: string) => {
    const known = shown.get(id);
    if (!known) return;
    if (known.clustered) clusterer.removeMarker(known.marker, true);
    known.marker.map = null;
    shown.delete(id);
  };
  const add = (item: MapMarker, clustered: boolean) => {
    const marker = centered(markerElement(item), { lat: item.lat, lng: item.lon });
    marker.title = item.label;
    marker.zIndex = item.selected ? 1000 : item.kind === 'CORNER' ? 500 : 0;
    if (onSelect) {
      marker.gmpClickable = true;
      marker.addEventListener('gmp-click', () => onSelect(item.id));
    }
    if (item.draggable && onDrag) {
      marker.gmpDraggable = true;
      const report = (ended: boolean) => {
        const { position } = marker;
        dragged = ended ? null : item.id;
        if (position) onDrag(item.id, { lat: position.lat, lon: position.lng }, ended);
      };
      marker.addEventListener('gmp-drag', () => report(false));
      marker.addEventListener('gmp-dragend', () => report(true));
    }
    if (clustered) clusterer.addMarker(marker, true);
    else marker.map = map;
    shown.set(item.id, { marker, looks: looks(item), clustered });
  };

  return {
    hasSatellite: true,
    show({ markers, areas = [], track = [], cluster = false, satellite = false }) {
      map.setMapTypeId(satellite ? 'hybrid' : 'roadmap');
      const ids = new Set(markers.map(({ id }) => id));
      for (const id of [...shown.keys()].filter((known) => !ids.has(known))) remove(id);
      shapes.forEach((shape) => shape.setMap(null));
      shapes = track.flatMap((part) => {
        const path = part.map(({ lat, lon }) => ({ lat, lng: lon }));
        return [
          new Polyline({ map, path, strokeColor: '#fff', strokeWeight: 8, clickable: false }),
          new Polyline({ map, path, strokeColor: TRACK_COLOR, strokeWeight: 4, clickable: false }),
        ];
      });
      for (const area of areas) {
        // A light line under the dark one, so that it is visible on every ground.
        for (const line of [
          { strokeColor: '#fff', strokeWeight: 6, strokeOpacity: 0.8, fillOpacity: 0 },
          { strokeColor: AREA_COLOR, strokeWeight: 2.5, fillColor: AREA_COLOR, fillOpacity: 0.08 },
        ]) {
          const style = { ...line, map, clickable: false };
          if ('center' in area) {
            const center = { lat: area.center.lat, lng: area.center.lon };
            shapes.push(new Circle({ ...style, center, radius: area.radiusM }));
          } else {
            const path = area.points.map(({ lat, lon }) => ({ lat, lng: lon }));
            shapes.push(
              area.isOpen
                ? new Polyline({ ...style, path })
                : new Polygon({ ...style, paths: path }),
            );
          }
        }
      }
      for (const item of markers) {
        if (item.id === dragged) continue;
        const center = { lat: item.lat, lng: item.lon };
        if (item.accuracyM) {
          shapes.push(
            new Circle({
              map,
              center,
              radius: item.accuracyM,
              strokeColor: TRACK_COLOR,
              strokeWeight: 1.5,
              fillColor: TRACK_COLOR,
              fillOpacity: 0.1,
              clickable: false,
            }),
          );
        }
        const clustered = cluster && PET_KINDS.has(item.kind) && !item.selected;
        const known = shown.get(item.id);
        if (known?.looks === looks(item) && known.clustered === clustered) {
          known.marker.position = center;
        } else {
          remove(item.id);
          add(item, clustered);
        }
      }
      clusterer.render();
    },
    fit(places) {
      if (places.length === 0) return;
      const bounds = new LatLngBounds();
      for (const { lat, lon } of places) bounds.extend({ lat, lng: lon });
      map.fitBounds(bounds, 56);
      // Google has no limit of its own for one place or a very small area.
      google.maps.event.addListenerOnce(map, 'idle', () => {
        if ((map.getZoom() ?? 0) > STREET_ZOOM) map.setZoom(STREET_ZOOM);
      });
    },
    destroy() {
      for (const id of shown.keys()) remove(id);
      shapes.forEach((shape) => shape.setMap(null));
      clusterer.setMap(null);
      google.maps.event.clearInstanceListeners(map);
      node.remove();
      idle.push({ map, node });
    },
  };
}

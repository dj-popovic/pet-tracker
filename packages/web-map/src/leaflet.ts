import {
  circle,
  control,
  divIcon,
  latLngBounds,
  layerGroup,
  map as createMap,
  marker as createMarker,
  polygon,
  polyline,
  tileLayer,
  type LayerGroup,
  type Marker,
} from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import {
  AREA_COLOR,
  clusterElement,
  looks,
  markerElement,
  markerSize,
  PET_KINDS,
  TRACK_COLOR,
} from './marker';
import { NOVI_SAD, STREET_ZOOM, type MapMarker, type MapOptions, type WebMap } from './types';

export function createLeafletMap(
  element: HTMLElement,
  { onSelect, onClick, onDrag }: MapOptions,
): WebMap {
  const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = createMap(element, {
    center: [NOVI_SAD.lat, NOVI_SAD.lon],
    zoom: 13,
    zoomControl: false,
    zoomAnimation: animate,
    markerZoomAnimation: animate,
    fadeAnimation: animate,
  });
  control
    .zoom({ position: 'topright', zoomInTitle: 'Približi', zoomOutTitle: 'Udalji' })
    .addTo(map);
  map.attributionControl.setPrefix(false);
  // Leaflet itself notices only a change of the whole window.
  const resized = new ResizeObserver(() => map.invalidateSize());
  resized.observe(element);
  // https://operations.osmfoundation.org/policies/tiles/ : fine for development, not for many users.
  tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    // Without the address of this site it sends "Access blocked" in place of the map. Whatever is in
    // front of the page, like GitHub Codespaces, may have turned that off.
    referrerPolicy: 'strict-origin-when-cross-origin',
  }).addTo(map);
  if (onClick) {
    map.on('click', ({ latlng }) => onClick({ lat: latlng.lat, lon: latlng.lng }));
  }

  let moving = false;
  let next: (() => void) | undefined;
  map.on('zoomstart', () => (moving = true));
  map.on('zoomend', () => {
    moving = false;
    const move = next;
    next = undefined;
    move?.();
  });

  const shapes = layerGroup().addTo(map);
  const plain = layerGroup().addTo(map);
  const clustered = new MarkerClusterGroup({
    showCoverageOnHover: false,
    animate,
    maxClusterRadius: 48,
    iconCreateFunction: (cluster) =>
      divIcon({
        html: clusterElement(cluster.getChildCount()),
        className: '',
        iconSize: [48, 48],
      }),
    // Its types are written for Leaflet 2, where the classes are different.
  }) as unknown as LayerGroup;
  map.addLayer(clustered);
  const shown = new Map<string, { marker: Marker; looks: string; group: LayerGroup }>();

  // It is under the pointer, so only the pointer moves it.
  let dragged: string | null = null;

  const add = (item: MapMarker, group: LayerGroup) => {
    const draggable = Boolean(item.draggable && onDrag);
    const marker = createMarker([item.lat, item.lon], {
      icon: divIcon({
        html: markerElement(item),
        className: '',
        iconSize: [markerSize(item.kind), markerSize(item.kind)],
      }),
      alt: item.label,
      keyboard: Boolean(onSelect),
      // Leaflet drags only what is interactive.
      interactive: Boolean(onSelect) || draggable,
      draggable,
      zIndexOffset: item.selected ? 1000 : item.kind === 'CORNER' ? 500 : 0,
    });
    if (item.draggable && onDrag) {
      const report = (ended: boolean) => {
        const { lat, lng } = marker.getLatLng();
        dragged = ended ? null : item.id;
        onDrag(item.id, { lat, lon: lng }, ended);
      };
      marker.on('drag', () => report(false)).on('dragend', () => report(true));
    }
    if (onSelect) marker.on('click keypress', () => onSelect(item.id));
    group.addLayer(marker);
    shown.set(item.id, { marker, looks: looks(item), group });
  };
  const remove = (id: string) => {
    const known = shown.get(id);
    known?.group.removeLayer(known.marker);
    shown.delete(id);
  };

  return {
    hasSatellite: false,
    show({ markers, areas = [], track = [], cluster = false }) {
      const ids = new Set(markers.map(({ id }) => id));
      for (const id of [...shown.keys()].filter((key) => !ids.has(key))) remove(id);
      shapes.clearLayers();
      for (const area of areas) {
        // A light line under the dark one, so that it is visible on every ground.
        for (const line of [
          { color: '#fff', weight: 6, opacity: 0.8, fill: false },
          { color: AREA_COLOR, weight: 2.5, fillOpacity: 0.08 },
        ]) {
          const style = { ...line, interactive: false };
          if ('center' in area) {
            const { center, radiusM: radius } = area;
            circle([center.lat, center.lon], { ...style, radius }).addTo(shapes);
          } else {
            const places = area.points.map(({ lat, lon }) => [lat, lon] as [number, number]);
            const shape = area.isOpen
              ? polyline(places, { ...style, fill: false })
              : polygon(places, style);
            shape.addTo(shapes);
          }
        }
      }
      for (const part of track) {
        const places = part.map(({ lat, lon }) => [lat, lon] as [number, number]);
        polyline(places, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }).addTo(
          shapes,
        );
        polyline(places, { color: TRACK_COLOR, weight: 4, interactive: false }).addTo(shapes);
      }
      for (const item of markers) {
        if (item.accuracyM) {
          circle([item.lat, item.lon], {
            radius: item.accuracyM,
            color: TRACK_COLOR,
            weight: 1.5,
            fillOpacity: 0.1,
            interactive: false,
          }).addTo(shapes);
        }
        // The selected pet is always visible, never hidden in a group.
        const group = cluster && PET_KINDS.has(item.kind) && !item.selected ? clustered : plain;
        if (item.id === dragged) continue;
        const known = shown.get(item.id);
        if (known?.looks !== looks(item) || known.group !== group) {
          remove(item.id);
          add(item, group);
          continue;
        }
        const place = known.marker.getLatLng();
        if (place.lat === item.lat && place.lng === item.lon) continue;
        if (group === clustered) {
          // A group does not follow a marker that moves far, so it is put in again.
          clustered.removeLayer(known.marker);
          known.marker.setLatLng([item.lat, item.lon]);
          clustered.addLayer(known.marker);
        } else {
          known.marker.setLatLng([item.lat, item.lon]);
        }
      }
    },
    fit(places, smooth = true) {
      if (places.length === 0) return;
      const move = () => {
        map.fitBounds(latLngBounds(places.map(({ lat, lon }) => [lat, lon])), {
          padding: [56, 56],
          maxZoom: STREET_ZOOM,
          animate: smooth && animate,
        });
      };
      // Leaflet ignores a move that is asked for during another one.
      if (moving) next = move;
      else move();
    },
    destroy() {
      resized.disconnect();
      map.remove();
      // Leaflet finishes a zoom with a timer, also on a map that is gone, and then it throws.
      Object.assign(map, { _animatingZoom: false });
    },
  };
}

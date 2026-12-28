// @vitest-environment jsdom
import { beforeAll, expect, test, vi } from 'vitest';
import { createWebMap, markerElement, type MapMarker } from './index';

const dog: MapMarker = { id: 'a', kind: 'FRESH', label: 'Reks', name: 'Reks', lat: 45, lon: 19 };

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  // jsdom does not have it.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Element.prototype.getAnimations = () => [];
});

test('a name is never read as HTML', () => {
  const element = markerElement({ ...dog, name: '<img src=x onerror=alert(1)>' });
  expect(element.querySelector('img')).toBeNull();
  expect(element.textContent).toContain('<img');
});

test('every state has its own icon, not only its own color', () => {
  const kinds = [
    'LOST',
    'OUTSIDE',
    'SUSPECT',
    'WALK',
    'FRESH',
    'OLD',
    'OFFLINE',
    'APPROXIMATE',
  ] as const;
  const icons = kinds.map(
    (kind) => markerElement({ ...dog, kind }).querySelector('svg')?.innerHTML,
  );
  expect(new Set(icons).size).toBe(kinds.length);
});

test('without a key: shows, moves, selects and removes markers', async () => {
  const element = document.createElement('div');
  // jsdom has no layout, and markers outside the visible part are not drawn.
  Object.defineProperties(element, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  document.body.append(element);
  const onSelect = vi.fn();
  const map = await createWebMap(element, { onSelect });
  expect(map.hasSatellite).toBe(false);
  const count = () => element.querySelectorAll('[data-marker]').length;
  const first = () => element.querySelector<HTMLElement>('[data-marker=FRESH]');

  map.fit([dog]);
  map.show({ markers: [dog], track: [[dog, { lat: 45.1, lon: 19 }]] });
  const before = first();
  map.show({ markers: [{ ...dog, lat: 45.0001 }] });
  // The same element was moved. A new one would blink.
  expect(first()).toBe(before);
  first()?.click();
  expect(onSelect).toHaveBeenCalledWith('a');

  map.show({ markers: [{ ...dog, kind: 'OLD' }], cluster: true });
  expect(element.querySelectorAll('[data-marker=OLD]').length).toBe(1);
  map.show({ markers: [] });
  expect(count()).toBe(0);
  map.destroy();
});

test('an old place is never filled like the current one', () => {
  const now = markerElement({ ...dog, kind: 'OUTSIDE' }).style.background;
  const old = markerElement({ ...dog, kind: 'OUTSIDE', isOld: true }).style.background;
  expect(old).not.toBe(now);
});

function mouse(target: EventTarget, type: string, clientX: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX, clientY: 0 });
  // The left button. jsdom does not have it.
  target.dispatchEvent(Object.defineProperty(event, 'which', { value: 1 }));
}

test('shows perimeters, and reports where a corner is dragged', async () => {
  const element = document.createElement('div');
  Object.defineProperties(element, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  document.body.append(element);
  const onDrag = vi.fn();
  const map = await createWebMap(element, { onDrag });
  const corner: MapMarker = { ...dog, id: 'c', kind: 'CORNER', draggable: true };
  const areas = [
    { center: dog, radiusM: 60 },
    { points: [dog, { lat: 45.01, lon: 19 }, { lat: 45.01, lon: 19.01 }] },
  ];
  map.fit([dog]);
  map.show({ markers: [corner], areas });
  // Two lines for each of them.
  expect(element.querySelectorAll('.leaflet-overlay-pane path')).toHaveLength(4);

  const icon = element.querySelector<HTMLElement>('.leaflet-marker-icon')!;
  mouse(icon, 'mousedown', 0);
  mouse(document.body, 'mousemove', 40);
  expect(onDrag).toHaveBeenLastCalledWith('c', expect.anything(), false);
  mouse(document.body, 'mouseup', 40);
  expect(onDrag).toHaveBeenLastCalledWith('c', expect.anything(), true);
  const [, place] = onDrag.mock.lastCall as [string, { lat: number; lon: number }];
  expect(place.lon).toBeGreaterThan(19);
  map.show({ markers: [], areas: [] });
  expect(element.querySelectorAll('.leaflet-overlay-pane path')).toHaveLength(0);
  map.destroy();
});

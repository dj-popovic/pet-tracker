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
  const kinds = ['FRESH', 'OLD', 'OFFLINE', 'APPROXIMATE'] as const;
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

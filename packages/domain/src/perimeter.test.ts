import { expect, test } from 'vitest';
import {
  clickMap,
  distanceM,
  drawingOf,
  handles,
  isSmall,
  missing,
  moveHandle,
  NEW_DRAWING,
  removeCorner,
  toPerimeter,
  type Drawing,
} from './perimeter';

const HOME = { lat: 45.2571, lon: 19.8479 };
/** Meters from home. */
const at = (east: number, north: number) => ({
  lat: HOME.lat + north / 111_320,
  lon: HOME.lon + east / (111_320 * Math.cos((HOME.lat * Math.PI) / 180)),
});
const square: Drawing = {
  ...NEW_DRAWING,
  shape: 'POLYGON',
  points: [at(0, 0), at(200, 0), at(200, 200), at(0, 200)],
  isClosed: true,
};

test('a circle: a click is the center, and its edge changes the radius', () => {
  expect(missing(NEW_DRAWING)).not.toBeNull();
  const circle = clickMap(NEW_DRAWING, HOME, null);
  expect(missing(circle)).toBeNull();
  const edge = handles(circle).find(({ id }) => id === 'edge')!;
  expect(distanceM(HOME, edge)).toBeCloseTo(100, 3);

  expect(moveHandle(circle, 'edge', at(0, 70)).drawing.radius).toBe('70');
  // Never less than the server allows.
  expect(moveHandle(circle, 'edge', at(5, 0)).drawing.radius).toBe('30');
  expect(moveHandle(circle, 'center', at(10, 0)).drawing.center).toEqual(at(10, 0));
  // A number that is being typed must not break the map.
  expect(handles({ ...circle, radius: '' }).map(({ id }) => id)).toEqual(['center']);
});

test('a polygon: corners one after another, and then the shape is closed', () => {
  let drawing: Drawing = { ...NEW_DRAWING, shape: 'POLYGON' };
  for (const place of square.points.slice(0, 2)) drawing = clickMap(drawing, place, null);
  expect(missing(drawing)).toContain('najmanje tri');
  drawing = clickMap(drawing, at(200, 200), null);
  expect(missing(drawing)).toContain('zatvorite');
  expect(handles(drawing).map(({ kind }) => kind)).toEqual(['CORNER', 'CORNER', 'CORNER']);
  expect(missing({ ...drawing, isClosed: true })).toBeNull();
});

test('a closed polygon changes by its corners and by the middles of its edges', () => {
  expect(handles(square).filter(({ kind }) => kind === 'MIDDLE')).toHaveLength(4);
  // Also the edge from the last corner to the first one.
  const last = moveHandle(square, 'middle-3', at(-50, 100));
  expect(last.id).toBe('corner-4');
  expect(last.drawing.points[4]).toEqual(at(-50, 100));
  const second = moveHandle(square, 'middle-0', at(100, -50));
  expect(second.drawing.points.map((point) => square.points.indexOf(point))).toEqual([
    0, -1, 1, 2, 3,
  ]);

  // Without dragging: a corner is selected, and then its new place.
  expect(clickMap(square, at(300, 0), 'corner-1').points[1]).toEqual(at(300, 0));
  expect(clickMap(square, at(300, 0), null)).toBe(square);

  const triangle = removeCorner(square, 'corner-2');
  expect(triangle.points).toEqual([square.points[0], square.points[1], square.points[3]]);
  expect(removeCorner(triangle, 'corner-0')).toBe(triangle);
  // The one before it did not change.
  expect(square.points).toHaveLength(4);
});

test('a small perimeter is recognised by its radius or by its area', () => {
  expect(isSmall({ ...NEW_DRAWING, radius: '49,9' })).toBe(true);
  expect(isSmall({ ...NEW_DRAWING, radius: '50' })).toBe(false);
  expect(isSmall(square)).toBe(false);
  expect(isSmall({ ...square, points: [at(0, 0), at(80, 0), at(80, 80), at(0, 80)] })).toBe(true);
});

test('what is saved can be opened again', () => {
  const circle = { ...clickMap(NEW_DRAWING, HOME, null), radius: '62,5' };
  const body = toPerimeter(circle, { name: 'Dvorište', buffer: '' });
  expect(body).toEqual({
    name: 'Dvorište',
    shape: 'CIRCLE',
    center: HOME,
    radius_m: 62.5,
    buffer_m: null,
  });
  const stored = {
    id: 'p',
    name: 'Dvorište',
    shape: 'CIRCLE',
    center: HOME,
    radius_m: 62.5,
    points: [],
    buffer_m: 15,
    created_at: '2026-05-31T10:00:00Z',
    state: 'ARMED',
    position_state: 'INSIDE',
    pause: null,
  } as const;
  expect(drawingOf({ ...stored, points: [] })).toEqual(circle);
  expect(toPerimeter(square, { name: 'x', buffer: '20' })).toEqual({
    name: 'x',
    shape: 'POLYGON',
    points: square.points,
    buffer_m: 20,
  });
});

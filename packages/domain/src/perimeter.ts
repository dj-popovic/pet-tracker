/** Drawing a perimeter. Every function returns a new drawing, so that a step can be undone. */
import type { PerimeterIn, PerimeterOut, Point } from '@pet-tracker/api-client';

export type Drawing = {
  shape: PerimeterIn['shape'];
  center: Point | null;
  /** As typed, in meters. */
  radius: string;
  points: Point[];
  /** False while the corners are still being added one after another. */
  isClosed: boolean;
};

export const MIN_RADIUS_M = 30;
export const MAX_RADIUS_M = 10_000;
/** Below this the mistakes of GPS cause false alarms. */
export const SAFE_RADIUS_M = 50;
export const MAX_POINTS = 200;

export const NEW_DRAWING: Drawing = {
  shape: 'CIRCLE',
  center: null,
  radius: '100',
  points: [],
  isClosed: false,
};

export function drawingOf(perimeter: PerimeterOut | null): Drawing {
  if (!perimeter) return NEW_DRAWING;
  const { shape, center, radius_m, points } = perimeter;
  return {
    shape,
    center,
    radius: radius_m === null ? NEW_DRAWING.radius : String(radius_m).replace('.', ','),
    points,
    isClosed: shape === 'POLYGON',
  };
}

export function radiusOf({ radius }: Drawing): number | null {
  const value = Number(radius.replace(',', '.'));
  return radius.trim() !== '' && value > 0 ? value : null;
}

const METERS_PER_DEGREE = 111_320;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** East and north of `from`, in meters. Exact enough for a few kilometers. */
function offset(from: Point, to: Point): [number, number] {
  const east = (to.lon - from.lon) * Math.cos(radians(from.lat)) * METERS_PER_DEGREE;
  return [east, (to.lat - from.lat) * METERS_PER_DEGREE];
}

export function distanceM(from: Point, to: Point): number {
  return Math.hypot(...offset(from, to));
}

function areaM2(points: Point[]): number {
  const [first] = points;
  if (!first) return 0;
  const flat = points.map((point) => offset(first, point));
  const twice = flat.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = flat[(index + 1) % flat.length] ?? [0, 0];
    return sum + x * nextY - nextX * y;
  }, 0);
  return Math.abs(twice) / 2;
}

export function isSmall(drawing: Drawing): boolean {
  if (drawing.shape === 'CIRCLE') {
    const radius = radiusOf(drawing);
    return radius !== null && radius < SAFE_RADIUS_M;
  }
  return drawing.isClosed && areaM2(drawing.points) < Math.PI * SAFE_RADIUS_M ** 2;
}

export type HandleKind = 'CORNER' | 'MIDDLE';
export type Handle = Point & { id: string; kind: HandleKind; label: string };

const EDGE = 'edge';
const CENTER = 'center';

/** What can be dragged. A middle becomes a new corner. */
export function handles(drawing: Drawing): Handle[] {
  const { shape, center, points, isClosed } = drawing;
  if (shape === 'CIRCLE') {
    const radius = radiusOf(drawing);
    if (!center) return [];
    const result: Handle[] = [{ ...center, id: CENTER, kind: 'CORNER', label: 'Centar kruga' }];
    if (radius) {
      const east = radius / (METERS_PER_DEGREE * Math.cos(radians(center.lat)));
      const edge = { lat: center.lat, lon: center.lon + east };
      result.push({ ...edge, id: EDGE, kind: 'CORNER', label: 'Poluprečnik' });
    }
    return result;
  }
  const corners = points.map((point, index): Handle => {
    const closes = !isClosed && index === 0 && points.length >= 3;
    const label = closes ? 'Prva tačka, zatvara oblik' : `Tačka ${index + 1}`;
    return { ...point, id: `corner-${index}`, kind: 'CORNER', label };
  });
  if (!isClosed || points.length >= MAX_POINTS) return corners;
  const middles = points.map((point, index): Handle => {
    const next = points[(index + 1) % points.length] ?? point;
    return {
      lat: (point.lat + next.lat) / 2,
      lon: (point.lon + next.lon) / 2,
      id: `middle-${index}`,
      kind: 'MIDDLE',
      label: `Dodaj tačku posle tačke ${index + 1}`,
    };
  });
  return [...middles, ...corners];
}

/** A handle was dragged to `place`. Also returns the handle that is under the pointer now. */
export function moveHandle(
  drawing: Drawing,
  id: string,
  place: Point,
): { drawing: Drawing; id: string } {
  if (id === CENTER) return { drawing: { ...drawing, center: place }, id };
  if (id === EDGE && drawing.center) {
    const radius = Math.round(distanceM(drawing.center, place));
    const allowed = Math.min(MAX_RADIUS_M, Math.max(MIN_RADIUS_M, radius));
    return { drawing: { ...drawing, radius: String(allowed) }, id };
  }
  const [kind, number] = id.split('-');
  const index = Number(number);
  if (kind === 'middle') {
    const points = drawing.points.toSpliced(index + 1, 0, place);
    return { drawing: { ...drawing, points }, id: `corner-${index + 1}` };
  }
  return { drawing: { ...drawing, points: drawing.points.with(index, place) }, id };
}

/** A click on the map: the center, the next corner, or the new place of the selected corner. */
export function clickMap(drawing: Drawing, place: Point, selected: string | null): Drawing {
  if (drawing.shape === 'CIRCLE') return { ...drawing, center: place };
  if (!drawing.isClosed) {
    if (drawing.points.length >= MAX_POINTS) return drawing;
    return { ...drawing, points: [...drawing.points, place] };
  }
  return selected ? moveHandle(drawing, selected, place).drawing : drawing;
}

/** Three corners are the least that a shape can have. */
export function removeCorner(drawing: Drawing, id: string): Drawing {
  if (drawing.points.length <= 3) return drawing;
  const index = Number(id.split('-')[1]);
  return { ...drawing, points: drawing.points.toSpliced(index, 1) };
}

/** What is still missing, or null when it can be saved. */
export function missing(drawing: Drawing): string | null {
  if (drawing.shape === 'CIRCLE') {
    return drawing.center ? null : 'Kliknite na mapu gde je centar kruga.';
  }
  if (drawing.points.length < 3) return 'Oblik mora da ima najmanje tri tačke.';
  return drawing.isClosed ? null : 'Prvo zatvorite oblik.';
}

export function toPerimeter(
  drawing: Drawing,
  { name, buffer }: { name: string; buffer: string },
): PerimeterIn {
  const buffer_m = buffer.trim() === '' ? null : Number(buffer.replace(',', '.'));
  if (drawing.shape === 'POLYGON') {
    return { name, buffer_m, shape: 'POLYGON', points: drawing.points };
  }
  return {
    name,
    buffer_m,
    shape: 'CIRCLE',
    center: drawing.center,
    radius_m: Number(drawing.radius.replace(',', '.')),
  };
}

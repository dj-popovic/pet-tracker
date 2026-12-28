export type LatLon = { lat: number; lon: number };

export type MarkerKind =
  /** Pets, by their state. */
  | 'LOST'
  | 'REMOVED'
  | 'WALK'
  | 'OUTSIDE'
  | 'SUSPECT'
  | 'INSIDE'
  | 'FRESH'
  | 'OLD'
  | 'OFFLINE'
  /** For drawing: a corner, and the middle of an edge. */
  | 'CORNER'
  | 'MIDDLE'
  /** Less exact than GPS. */
  | 'APPROXIMATE'
  /** Where the pet lives. */
  | 'HOME'
  /** A place chosen on the map. */
  | 'PIN'
  /** The person who holds the phone. */
  | 'ME';

export type MapMarker = LatLon & {
  id: string;
  kind: MarkerKind;
  /** Read by screen readers. */
  label: string;
  /** Shown under the marker. */
  name?: string;
  selected?: boolean;
  /** Not the current place, so it is not filled. */
  isOld?: boolean;
  draggable?: boolean;
  /** Draws a circle of this many meters. */
  accuracyM?: number | null;
};

/** A circle, or a polygon by its corners. An open one is only a line. */
export type MapArea = { center: LatLon; radiusM: number } | { points: LatLon[]; isOpen?: boolean };

/** What the map shows. Both the web and the phone map draw this. */
export type MapContent = {
  markers: MapMarker[];
  areas?: MapArea[];
  /** Parts of the way. Between them the collar did not report. */
  track?: LatLon[][];
  /** Close markers are shown as one, with a number. */
  cluster?: boolean;
  satellite?: boolean;
};

export type MapOptions = {
  googleKey?: string;
  /** From Google Cloud. Without it Google's demo style is used. */
  googleMapId?: string;
  onSelect?: (id: string) => void;
  /** Many times while a marker is dragged, and once at the end. */
  onDrag?: (id: string, place: LatLon, ended: boolean) => void;
  /** A click on the map itself. */
  onClick?: (place: LatLon) => void;
};

export type WebMap = {
  /** OpenStreetMap has no satellite pictures. */
  hasSatellite: boolean;
  show(content: MapContent): void;
  /** Moves the map so that all the places are visible. */
  fit(places: LatLon[], smooth?: boolean): void;
  destroy(): void;
};

export const NOVI_SAD: LatLon = { lat: 45.2551, lon: 19.8452 };
/** Close enough to see the street. */
export const STREET_ZOOM = 16;

export type LatLon = { lat: number; lon: number };

export type MarkerKind =
  /** Pets, by the state of their collar. */
  | 'FRESH'
  | 'OLD'
  | 'OFFLINE'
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
  /** Draws a circle of this many meters. */
  accuracyM?: number | null;
};

/** What the map shows. Both the web and the phone map draw this. */
export type MapContent = {
  markers: MapMarker[];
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

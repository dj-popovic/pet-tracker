import type { LatLon, MapContent } from '@pet-tracker/web-map/types';
import type { ReactNode } from 'react';

/**
 * The map moves to `focus` when `focusKey` changes, and otherwise stays where the user left it.
 * Everything on it is also written next to it, for those who cannot see or use a map.
 */
export type MapViewProps = {
  label: string;
  content: MapContent;
  focus: LatLon[];
  focusKey: string;
  onSelect?: (id: string) => void;
  /** Buttons over the map. */
  children?: ReactNode;
};

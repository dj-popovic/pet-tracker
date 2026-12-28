import { light } from '@pet-tracker/design-tokens';
import type { MapMarker, MarkerKind } from './types';

// Maps are light in both themes, so the markers always use the light palette.
const {
  text,
  surface,
  primary,
  statusInside,
  statusChecking,
  statusOutside,
  statusOffline,
  statusWalk,
} = light;

// From lucide.dev, ISC license. The same icons as in the rest of the interface.
const ICONS = {
  paw: '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045q-.64-2.065-2.7-2.705A3.5 3.5 0 0 1 5.5 10Z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  wifiOff:
    '<path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/>',
  question: '<path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  house:
    '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  pin: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  alert:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
  siren:
    '<path d="M7 18v-6a5 5 0 1 1 10 0v6"/><path d="M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z"/><path d="M21 12h1"/><path d="M18.5 4.5 18 5"/><path d="M2 12h1"/><path d="M12 2v1"/><path d="m4.929 4.929.707.707"/><path d="M12 12v6"/>',
  linkBroken:
    '<path d="m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13"/><path d="m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11"/><path d="M17 20v2"/><path d="M2 7h2"/><path d="M20 17h2"/><path d="M7 2v2"/>',
  footprints:
    '<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/><path d="M16 17h4"/><path d="M4 13h4"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
};

export type MarkerStyle = { color: string; filled: boolean; icon: keyof typeof ICONS };

type HandleKind = 'CORNER' | 'MIDDLE';
const isHandle = (kind: MarkerKind): kind is HandleKind => kind === 'CORNER' || kind === 'MIDDLE';

/** Pets are put in groups when they are close to each other. */
export const PET_KINDS = new Set<MarkerKind>([
  'LOST',
  'REMOVED',
  'WALK',
  'OUTSIDE',
  'SUSPECT',
  'INSIDE',
  'FRESH',
  'OLD',
  'OFFLINE',
]);

/** A filled marker is a place that is current. The icon says the same as the color. */
export const MARKER_STYLE: Record<MarkerKind, MarkerStyle> = {
  LOST: { color: statusOutside, filled: true, icon: 'siren' },
  REMOVED: { color: statusOutside, filled: true, icon: 'linkBroken' },
  WALK: { color: statusWalk, filled: true, icon: 'footprints' },
  OUTSIDE: { color: statusOutside, filled: true, icon: 'alert' },
  SUSPECT: { color: statusChecking, filled: true, icon: 'search' },
  INSIDE: { color: statusInside, filled: true, icon: 'paw' },
  FRESH: { color: text, filled: true, icon: 'paw' },
  OLD: { color: statusChecking, filled: false, icon: 'clock' },
  OFFLINE: { color: statusOffline, filled: false, icon: 'wifiOff' },
  APPROXIMATE: { color: statusChecking, filled: false, icon: 'question' },
  HOME: { color: statusOffline, filled: false, icon: 'house' },
  PIN: { color: primary, filled: true, icon: 'pin' },
  ME: { color: primary, filled: true, icon: 'user' },
  // Drawn as plain dots, below. Only the panel has them.
  CORNER: { color: primary, filled: false, icon: 'pin' },
  MIDDLE: { color: primary, filled: false, icon: 'pin' },
};

export const TRACK_COLOR = primary;
/** The perimeter. Not the color of the track, nor of any state. */
export const AREA_COLOR = text;
export const MARKER_SIZE = 40;

/** The middle of the element is the place on the map. The name hangs under it. */
export function markerElement(item: MapMarker): HTMLElement {
  const { kind, label, name, selected, isOld } = item;
  if (isHandle(kind)) return handleElement(kind, item);
  const { color, icon, filled: isFilled } = MARKER_STYLE[kind];
  const filled = isFilled && !isOld;
  const element = document.createElement('div');
  element.dataset.marker = kind;
  element.title = label;
  Object.assign(element.style, {
    position: 'relative',
    display: 'grid',
    placeItems: 'center',
    boxSizing: 'border-box',
    width: `${MARKER_SIZE}px`,
    height: `${MARKER_SIZE}px`,
    borderRadius: '50%',
    border: `3px ${kind === 'APPROXIMATE' ? 'dashed' : 'solid'} ${filled ? surface : color}`,
    background: filled ? color : surface,
    boxShadow: selected ? `0 0 0 4px ${primary}` : '0 1px 4px rgb(0 0 0 / 50%)',
  });
  element.innerHTML = `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${filled ? surface : color}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon]}</svg>`;
  if (name) {
    const caption = document.createElement('span');
    // Typed by people, so never as HTML.
    caption.textContent = name;
    Object.assign(caption.style, {
      position: 'absolute',
      top: '100%',
      left: '50%',
      transform: 'translateX(-50%)',
      marginTop: '4px',
      padding: '1px 6px',
      borderRadius: '6px',
      background: surface,
      color: text,
      font: '600 13px/18px "Inter Variable", Inter, system-ui, sans-serif',
      whiteSpace: 'nowrap',
      boxShadow: '0 1px 3px rgb(0 0 0 / 40%)',
    });
    element.append(caption);
  }
  return element;
}

/** Small on the screen, but the place that can be touched is as big as a marker. */
function handleElement(kind: HandleKind, { label, selected }: MapMarker): HTMLElement {
  const element = document.createElement('div');
  element.dataset.marker = kind;
  element.title = label;
  Object.assign(element.style, {
    display: 'grid',
    placeItems: 'center',
    width: `${HANDLE_SIZE}px`,
    height: `${HANDLE_SIZE}px`,
    cursor: 'grab',
  });
  const dot = document.createElement('span');
  const size = kind === 'CORNER' ? 18 : 12;
  Object.assign(dot.style, {
    boxSizing: 'border-box',
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: '50%',
    border: `3px solid ${selected ? surface : primary}`,
    background: selected ? primary : surface,
    boxShadow: selected ? `0 0 0 3px ${primary}` : '0 0 0 1.5px #fff, 0 1px 4px rgb(0 0 0 / 60%)',
    opacity: kind === 'CORNER' ? '1' : '0.75',
  });
  element.append(dot);
  return element;
}

const HANDLE_SIZE = 32;
export const markerSize = (kind: MarkerKind) => (isHandle(kind) ? HANDLE_SIZE : MARKER_SIZE);

export function clusterElement(count: number): HTMLElement {
  const element = document.createElement('div');
  element.dataset.marker = 'CLUSTER';
  element.textContent = String(count);
  element.title = `Ljubimaca na ovom mestu: ${count}. Klik približava mapu.`;
  Object.assign(element.style, {
    display: 'grid',
    placeItems: 'center',
    boxSizing: 'border-box',
    width: '48px',
    height: '48px',
    borderRadius: '50%',
    border: `3px solid ${text}`,
    background: surface,
    color: text,
    font: '700 17px/1 "Inter Variable", Inter, system-ui, sans-serif',
    boxShadow: '0 1px 4px rgb(0 0 0 / 50%)',
  });
  return element;
}

/** What the element depends on. When it is the same, only the place is changed. */
export function looks({ kind, label, name, selected, isOld, draggable }: MapMarker): string {
  return [kind, label, name, selected, isOld, draggable].join('|');
}

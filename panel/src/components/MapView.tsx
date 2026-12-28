import {
  createWebMap,
  type LatLon,
  type MapContent,
  type MapOptions,
  type WebMap,
} from '@pet-tracker/web-map';
import { Satellite } from 'lucide-react';
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Loading, Notice } from './ui';

const googleKey = import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined;
const googleMapId = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || undefined;

type MapProps = {
  label: string;
  content: MapContent;
  focus: LatLon[];
  focusKey: string;
  onSelect?: MapOptions['onSelect'];
  onClick?: MapOptions['onClick'];
  onDrag?: MapOptions['onDrag'];
  className?: string;
  /** Shown over the map. */
  children?: ReactNode;
};

/**
 * The map moves to `focus` when `focusKey` changes, and otherwise stays where the user left it.
 * Everything on it is also written next to it, for those who cannot see or use a map.
 */
export function MapView(props: MapProps) {
  const [attempt, setAttempt] = useState(0);
  return <LoadedMap key={attempt} {...props} onRetry={() => setAttempt(attempt + 1)} />;
}

function LoadedMap({
  label,
  content,
  focus,
  focusKey,
  onSelect,
  onClick,
  onDrag,
  className = 'h-full',
  children,
  onRetry,
}: MapProps & { onRetry: () => void }) {
  const element = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<WebMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [satellite, setSatellite] = useState(false);
  const selected = useEffectEvent((id: string) => onSelect?.(id));
  const clicked = useEffectEvent((place: LatLon) => onClick?.(place));
  const dragged = useEffectEvent((id: string, place: LatLon, ended: boolean) =>
    onDrag?.(id, place, ended),
  );
  const selectable = onSelect !== undefined;
  const clickable = onClick !== undefined;
  const draggable = onDrag !== undefined;

  useEffect(() => {
    if (!element.current) return;
    let closed = false;
    let created: WebMap | undefined;
    createWebMap(element.current, {
      googleKey,
      googleMapId,
      onSelect: selectable ? (id) => selected(id) : undefined,
      onClick: clickable ? (place) => clicked(place) : undefined,
      onDrag: draggable ? (id, place, ended) => dragged(id, place, ended) : undefined,
    }).then(
      (value) => {
        if (closed) return value.destroy();
        created = value;
        setMap(value);
      },
      () => setFailed(true),
    );
    return () => {
      closed = true;
      created?.destroy();
      setMap(null);
    };
  }, [selectable, clickable, draggable]);

  useEffect(() => map?.show({ ...content, satellite }), [map, content, satellite]);

  const moved = useRef<{ map: WebMap; key: string } | null>(null);
  useEffect(() => {
    if (!map) return;
    if (moved.current?.map === map && moved.current.key === focusKey) return;
    if (focus.length > 0) map.fit(focus, moved.current?.map === map);
    moved.current = { map, key: focusKey };
  }, [map, focus, focusKey]);

  return (
    <section
      aria-label={label}
      className={`bg-border relative isolate overflow-hidden ${className}`}
    >
      <div ref={element} className="absolute inset-0" />
      {!map && (
        <div className="bg-background absolute inset-0 grid place-items-center">
          {failed ? (
            <div className="flex max-w-sm flex-col gap-4 p-6">
              <Notice kind="error">Mapa nije učitana. Proverite internet.</Notice>
              <Button type="button" onClick={onRetry}>
                Učitaj mapu ponovo
              </Button>
            </div>
          ) : (
            <Loading />
          )}
        </div>
      )}
      {/* Above what the map itself draws. */}
      <div className="pointer-events-none absolute inset-0 z-[1000] *:pointer-events-auto">
        {map?.hasSatellite && (
          <div className="absolute top-4 left-4">
            <Button
              type="button"
              kind="secondary"
              aria-pressed={satellite}
              onClick={() => setSatellite(!satellite)}
            >
              <Satellite aria-hidden className="size-5" />
              {satellite ? 'Običan prikaz' : 'Satelitski prikaz'}
            </Button>
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

/** The same object while the content is the same, so that the map is not drawn for nothing. */
export function useStable<T>(value: T): T {
  const text = JSON.stringify(value);
  return useMemo(() => JSON.parse(text) as T, [text]);
}

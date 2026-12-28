import { createWebMap, type WebMap } from '@pet-tracker/web-map';
import { useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Notice } from './components';
import type { MapViewProps } from './mapTypes';
import { space } from './theme';

/** Only for the demo in a browser. The app uses the phone's own map. */
export function MapView({ label, content, focus, focusKey, onSelect, children }: MapViewProps) {
  const element = useRef<ComponentRef<typeof View>>(null);
  const [map, setMap] = useState<WebMap | null>(null);
  const [failed, setFailed] = useState(false);
  const selected = useEffectEvent((id: string) => onSelect?.(id));
  const selectable = onSelect !== undefined;

  useEffect(() => {
    let closed = false;
    let created: WebMap | undefined;
    createWebMap(element.current as unknown as HTMLElement, {
      onSelect: selectable ? (id) => selected(id) : undefined,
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
    };
  }, [selectable]);

  useEffect(() => map?.show(content), [map, content]);

  const moved = useRef<string | null>(null);
  useEffect(() => {
    if (!map || moved.current === focusKey) return;
    map.fit(focus, moved.current !== null);
    moved.current = focusKey;
  }, [map, focus, focusKey]);

  return (
    <View role="region" aria-label={label} style={styles.fill}>
      <View ref={element} style={StyleSheet.absoluteFill} />
      {failed && (
        <View style={styles.notice}>
          <Notice kind="error">Mapa nije učitana. Proverite internet.</Notice>
        </View>
      )}
      <View pointerEvents="box-none" style={styles.buttons}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The map has layers of its own, which must stay under everything else.
  fill: { flex: 1, overflow: 'hidden', zIndex: 0 },
  notice: { padding: space.md },
  // Under the buttons for zooming.
  buttons: { position: 'absolute', top: 88, right: space.md, gap: space.sm, zIndex: 1000 },
});

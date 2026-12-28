import { errorText } from '@pet-tracker/api-client';
import type { LiveState } from '@pet-tracker/domain';
import { useMemo, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { liveFeed } from '@/live';
import { Button, Notice } from './components';
import { space, useColors } from './theme';

/** A map with its text under it, or next to it when the phone is held sideways. */
export function MapScreen({
  top,
  map,
  children,
}: {
  top?: ReactNode;
  map: ReactNode;
  children?: ReactNode;
}) {
  const colors = useColors();
  const { width, height } = useWindowDimensions();
  const wide = width > height;
  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      {top}
      <View style={[styles.fill, wide && styles.wide]}>
        <View style={styles.fill}>{map}</View>
        {children && (
          <ScrollView
            style={[
              wide ? styles.beside : styles.under,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            contentContainerStyle={styles.text}
          >
            {children}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

/** Before the first positions arrive. */
export function LiveWaiting({ error }: Pick<LiveState, 'error'>) {
  const colors = useColors();
  if (!error) {
    return (
      <View style={styles.middle}>
        <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Učitavanje" />
      </View>
    );
  }
  return (
    <View style={styles.middle}>
      <Notice kind="error">{errorText(error)}</Notice>
      <Button label="Pokušaj ponovo" onPress={() => void liveFeed.refresh()} />
    </View>
  );
}

/** The same object while the content is the same, so that the map is not drawn for nothing. */
export function useStable<T>(value: T): T {
  const text = JSON.stringify(value);
  return useMemo(() => JSON.parse(text) as T, [text]);
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wide: { flexDirection: 'row' },
  under: { flexGrow: 0, maxHeight: '55%', borderTopWidth: 1 },
  beside: { flexGrow: 0, width: 360, borderLeftWidth: 1 },
  text: { padding: space.md, gap: space.sm + 4 },
  middle: { flex: 1, justifyContent: 'center', gap: space.md, padding: space.lg },
});

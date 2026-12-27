import { errorText } from '@pet-tracker/api-client';
import type { UseQueryResult } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Notice, Txt } from './components';
import { space, useColors } from './theme';

/** A scrollable page. Pulling it down loads the data again. */
export function Page({
  onRefresh,
  children,
}: {
  onRefresh?: () => Promise<unknown>;
  children: ReactNode;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const colors = useColors();
  const refresh = () => {
    setRefreshing(true);
    void onRefresh?.().finally(() => setRefreshing(false));
  };
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.page}
      refreshControl={
        onRefresh && (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        )
      }
    >
      {children}
    </ScrollView>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {title && (
        <Txt variant="heading" accessibilityRole="header">
          {title}
        </Txt>
      )}
      {children}
    </View>
  );
}

/** A label with its value under it. */
export function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View accessible>
      <Txt variant="note">{label}</Txt>
      <Txt>{value}</Txt>
    </View>
  );
}

export function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  const colors = useColors();
  return (
    <View style={styles.middle}>
      <Icon size={48} color={colors.textMuted} />
      <Txt style={[styles.centered, { color: colors.textMuted }]}>{children}</Txt>
    </View>
  );
}

/** Loading, error with a retry, or the data. */
export function QueryView<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  const colors = useColors();
  // Old data stays on the screen when a refresh fails.
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) {
    return (
      <View style={styles.middle}>
        <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Učitavanje" />
      </View>
    );
  }
  return (
    <View style={styles.error}>
      <Notice kind="error">{errorText(query.error)}</Notice>
      <Button label="Pokušaj ponovo" busy={query.isFetching} onPress={() => void query.refetch()} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    padding: space.md,
    paddingBottom: space.xl,
    gap: space.md,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
  },
  card: { padding: space.md, gap: space.sm + 4, borderWidth: 1, borderRadius: 16 },
  middle: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    padding: space.lg,
  },
  centered: { textAlign: 'center' },
  error: { flex: 1, justifyContent: 'center', gap: space.md, padding: space.lg },
});

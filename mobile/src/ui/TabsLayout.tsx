import { Stack, Tabs } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, space, useColors } from './theme';

/** `nested`: the tab has several screens and its own header. */
export type Tab = { name: string; title: string; icon: LucideIcon; nested?: boolean };

const BAR_HEIGHT = 68;

export function TabsLayout({ tabs }: { tabs: Tab[] }) {
  const { bottom } = useSafeAreaInsets();
  const colors = useColors();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { fontFamily: font.semibold, color: colors.text },
        headerShadowVisible: false,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          // Room for the label in our font, above the phone's own navigation bar.
          height: BAR_HEIGHT + bottom,
          paddingTop: space.xs,
          paddingBottom: space.xs + bottom,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 12, lineHeight: 16 },
      }}
    >
      {tabs.map(({ name, title, icon: Icon, nested }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            headerShown: !nested,
            tabBarIcon: ({ color, size }) => <Icon color={color} size={size} />,
          }}
        />
      ))}
    </Tabs>
  );
}

/** The screens inside one tab. */
export function TabStack({ children }: { children?: ReactNode }) {
  const colors = useColors();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { fontFamily: font.semibold, color: colors.text },
        headerTintColor: colors.primary,
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      {children}
    </Stack>
  );
}

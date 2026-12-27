import { Tabs } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, space, useColors } from './theme';

export type Tab = { name: string; title: string; icon: LucideIcon };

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
      {tabs.map(({ name, title, icon: Icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{ title, tabBarIcon: ({ color, size }) => <Icon color={color} size={size} /> }}
        />
      ))}
    </Tabs>
  );
}

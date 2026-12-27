import { Stack } from 'expo-router';
import { TabStack } from '@/ui/TabsLayout';

export const unstable_settings = { initialRouteName: 'index' };

export default function ProfileLayout() {
  return (
    <TabStack>
      <Stack.Screen name="index" options={{ title: 'Profil' }} />
      <Stack.Screen name="edit" options={{ title: 'Izmena podataka' }} />
    </TabStack>
  );
}

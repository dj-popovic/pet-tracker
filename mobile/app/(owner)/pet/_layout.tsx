import { Stack } from 'expo-router';
import { TabStack } from '@/ui/TabsLayout';

// "Back" from an inner screen leads to the list even when that screen was opened directly.
export const unstable_settings = { initialRouteName: 'index' };

export default function PetLayout() {
  return (
    <TabStack>
      <Stack.Screen name="index" options={{ title: 'Ljubimac' }} />
      <Stack.Screen name="[id]/index" options={{ title: 'Ljubimac' }} />
      <Stack.Screen name="[id]/edit" options={{ title: 'Izmena podataka' }} />
      <Stack.Screen name="[id]/photo/[photoId]" options={{ title: 'Slika' }} />
      <Stack.Screen name="[id]/service/[serviceId]" options={{ title: 'Usluga' }} />
    </TabStack>
  );
}

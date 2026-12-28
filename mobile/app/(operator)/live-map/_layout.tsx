import { Stack } from 'expo-router';
import { TabStack } from '@/ui/TabsLayout';

// "Back" from an inner screen leads to the map even when that screen was opened directly.
export const unstable_settings = { initialRouteName: 'index' };

export default function LiveMapLayout() {
  return (
    <TabStack>
      <Stack.Screen name="index" options={{ title: 'Mapa' }} />
      <Stack.Screen name="[id]/index" options={{ title: 'Ljubimac' }} />
      <Stack.Screen name="[id]/history" options={{ title: 'Istorija kretanja' }} />
    </TabStack>
  );
}

import { useLocalSearchParams } from 'expo-router';
import { PetDetails } from '@/ui/PetDetails';

export default function PetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PetDetails id={id} />;
}

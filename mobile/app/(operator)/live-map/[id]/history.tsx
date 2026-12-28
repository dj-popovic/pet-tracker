import { useLocalSearchParams } from 'expo-router';
import { PetHistory } from '@/ui/PetHistory';

export default function PetHistoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PetHistory petId={id} />;
}

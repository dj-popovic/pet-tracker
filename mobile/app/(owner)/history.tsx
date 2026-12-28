import { PawPrint } from 'lucide-react-native';
import { useState } from 'react';
import { usePets } from '@/queries';
import { Chips } from '@/ui/Chips';
import { EmptyState, QueryView } from '@/ui/page';
import { PetHistory } from '@/ui/PetHistory';

export default function HistoryScreen() {
  const pets = usePets();
  const [chosen, setChosen] = useState<string>();
  return (
    <QueryView query={pets}>
      {({ items }) => {
        const pet = items.find(({ id }) => id === chosen) ?? items[0];
        if (!pet) return <EmptyState icon={PawPrint}>Još nema unetog ljubimca.</EmptyState>;
        return (
          <PetHistory
            petId={pet.id}
            top={
              items.length > 1 && (
                <Chips
                  label="Ljubimac"
                  value={pet.id}
                  options={items.map(({ id, name }) => ({ value: id, label: name }))}
                  onChange={setChosen}
                />
              )
            }
          />
        );
      }}
    </QueryView>
  );
}

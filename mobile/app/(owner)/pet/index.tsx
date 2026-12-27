import { SPECIES } from '@pet-tracker/domain';
import { useRouter } from 'expo-router';
import { ChevronRight, PawPrint } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { usePets } from '@/queries';
import { Txt } from '@/ui/components';
import { EmptyState, Page, QueryView } from '@/ui/page';
import { PetDetails } from '@/ui/PetDetails';
import { PetPicture } from '@/ui/PetPicture';
import { space, useColors } from '@/ui/theme';

/** Most owners have one pet, so its details are shown at once. */
export default function PetsScreen() {
  const pets = usePets();
  const router = useRouter();
  const colors = useColors();
  return (
    <QueryView query={pets}>
      {({ items }) => {
        const [first, ...others] = items;
        if (!first) {
          return (
            <EmptyState icon={PawPrint}>
              Još nema unetog ljubimca. Podatke unosi operater kada dobijete ogrlicu.
            </EmptyState>
          );
        }
        if (others.length === 0) return <PetDetails id={first.id} />;
        return (
          <Page onRefresh={pets.refetch}>
            {items.map((pet) => (
              <Pressable
                key={pet.id}
                accessibilityRole="button"
                accessibilityLabel={`Otvori: ${pet.name}`}
                onPress={() => router.push(`/pet/${pet.id}`)}
                style={({ pressed }) => [
                  styles.row,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <PetPicture path={pet.photo?.thumb_url} size={64} />
                <View style={styles.fill}>
                  <Txt variant="heading">{pet.name}</Txt>
                  <Txt variant="note">
                    {[SPECIES[pet.species], pet.breed].filter(Boolean).join(', ')}
                  </Txt>
                </View>
                <ChevronRight size={24} color={colors.textMuted} />
              </Pressable>
            ))}
          </Page>
        );
      }}
    </QueryView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderWidth: 1,
    borderRadius: 16,
  },
  fill: { flex: 1 },
  pressed: { opacity: 0.7 },
});

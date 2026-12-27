import { updatePet, type PetPatch } from '@pet-tracker/api-client';
import { PET_FORM, petBody, petValues, toPatch } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { usePet } from '@/queries';
import { session } from '@/session';
import { QueryView } from '@/ui/page';
import { RecordForm } from '@/ui/RecordForm';

export default function EditPetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const pet = usePet(id);
  const save = useMutation({
    mutationFn: (body: PetPatch) =>
      session.request((options) => updatePet({ ...options, path: { pet_id: id }, body })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['pets'] });
      router.back();
    },
  });
  return (
    <QueryView query={pet}>
      {(data) => {
        const initial = petValues(data);
        return (
          <RecordForm
            form={PET_FORM}
            initial={initial}
            submitLabel="Sačuvaj izmene"
            busy={save.isPending}
            error={save.error}
            onSubmit={(values) => save.mutate(petBody(toPatch(PET_FORM, initial, values)))}
          />
        );
      }}
    </QueryView>
  );
}

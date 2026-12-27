import { updateOwner, type OwnerPatch } from '@pet-tracker/api-client';
import { CONTACT_FORM, toPatch, toValues } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMyContact } from '@/queries';
import { session } from '@/session';
import { Txt } from '@/ui/components';
import { QueryView } from '@/ui/page';
import { RecordForm } from '@/ui/RecordForm';

export default function EditProfileScreen() {
  const contact = useMyContact();
  const router = useRouter();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: ({ id, body }: { id: string; body: OwnerPatch }) =>
      session.request((auth) => updateOwner({ ...auth, path: { owner_id: id }, body })),
    onSuccess: async () => {
      // The name and the phone are also a part of the login's data.
      await queryClient.invalidateQueries();
      router.back();
    },
  });
  return (
    <QueryView query={contact}>
      {(data) => {
        if (!data) return null;
        const initial = toValues(CONTACT_FORM, data);
        return (
          <RecordForm
            form={CONTACT_FORM}
            initial={initial}
            submitLabel="Sačuvaj izmene"
            busy={save.isPending}
            error={save.error}
            onSubmit={(values) =>
              save.mutate({ id: data.id, body: toPatch(CONTACT_FORM, initial, values) })
            }
          >
            <Txt variant="note">Za promenu emaila pozovite operatera.</Txt>
          </RecordForm>
        );
      }}
    </QueryView>
  );
}

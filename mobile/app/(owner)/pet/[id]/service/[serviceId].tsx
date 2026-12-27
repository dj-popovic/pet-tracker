import {
  createVetService,
  deleteVetService,
  errorText,
  updateVetService,
  type VetServiceIn,
  type VetServiceOut,
} from '@pet-tracker/api-client';
import { toBody, toPatch, toValues, VET_SERVICE_FORM, type FormValues } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Stethoscope } from 'lucide-react-native';
import { confirm } from '@/platform/confirm';
import { useVetServices } from '@/queries';
import { session } from '@/session';
import { Button, Notice } from '@/ui/components';
import { EmptyState, QueryView } from '@/ui/page';
import { RecordForm } from '@/ui/RecordForm';

/** `serviceId` is "new" for a service that is being added. */
export default function ServiceScreen() {
  const { id, serviceId } = useLocalSearchParams<{ id: string; serviceId: string }>();
  const services = useVetServices(id);
  if (serviceId === 'new') {
    return (
      <>
        <Stack.Screen options={{ title: 'Nova usluga' }} />
        <ServiceForm petId={id} service={null} />
      </>
    );
  }
  return (
    <>
      <Stack.Screen options={{ title: 'Izmena usluge' }} />
      <QueryView query={services}>
        {({ items }) => {
          const service = items.find((item) => item.id === serviceId);
          return service ? (
            <ServiceForm petId={id} service={service} />
          ) : (
            <EmptyState icon={Stethoscope}>Ova usluga više ne postoji.</EmptyState>
          );
        }}
      </QueryView>
    </>
  );
}

function ServiceForm({ petId, service }: { petId: string; service: VetServiceOut | null }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const initial = toValues(
    VET_SERVICE_FORM,
    service && { ...service, vet_clinic_id: service.clinic?.id },
  );
  const done = () => {
    router.back();
    return queryClient.invalidateQueries({ queryKey: ['pets', petId] });
  };
  const save = useMutation({
    mutationFn: (values: FormValues) =>
      session.request((auth) =>
        service
          ? updateVetService({
              ...auth,
              path: { pet_id: petId, service_id: service.id },
              body: toPatch(VET_SERVICE_FORM, initial, values),
            })
          : createVetService({
              ...auth,
              path: { pet_id: petId },
              body: toBody(VET_SERVICE_FORM, values) as VetServiceIn,
            }),
      ),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: (service_id: string) =>
      session.request((auth) => deleteVetService({ ...auth, path: { pet_id: petId, service_id } })),
    onSuccess: done,
  });
  const askAndRemove = async (id: string) => {
    const yes = await confirm({
      title: 'Obrisati ovu uslugu?',
      message: 'Usluga se briše trajno.',
      confirm: 'Obriši uslugu',
      cancel: 'Zadrži uslugu',
    });
    if (yes) remove.mutate(id);
  };
  return (
    <RecordForm
      form={VET_SERVICE_FORM}
      initial={initial}
      submitLabel="Sačuvaj uslugu"
      busy={save.isPending}
      error={save.error}
      onSubmit={(values) => save.mutate(values)}
    >
      {remove.isError && <Notice kind="error">{errorText(remove.error)}</Notice>}
      {service && (
        <Button
          kind="danger"
          label="Obriši uslugu"
          busy={remove.isPending}
          onPress={() => void askAndRemove(service.id)}
        />
      )}
    </RecordForm>
  );
}

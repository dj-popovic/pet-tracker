import {
  createVetService,
  deleteVetService,
  errorText,
  listVetServices,
  unwrap,
  updateVetService,
  type VetServiceIn,
  type VetServiceOut,
} from '@pet-tracker/api-client';
import {
  formatDate,
  toBody,
  toPatch,
  toValues,
  VET_SERVICE,
  VET_SERVICE_FORM,
  type FormValues,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Stethoscope } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Page, QueryView } from './Page';
import { RecordForm } from './RecordForm';
import { Button, ButtonLink, Card, ConfirmDialog, EmptyState } from './ui';

export function useVetServices(petId: string) {
  return useQuery({
    queryKey: ['vet-services', petId],
    queryFn: () => unwrap(listVetServices({ path: { pet_id: petId }, query: { limit: 200 } })),
  });
}

export function VetServices({ petId }: { petId: string }) {
  const services = useVetServices(petId);
  return (
    <Card
      title="Veterinarske usluge"
      actions={
        <ButtonLink kind="secondary" to={`/ljubimci/${petId}/usluge/nova`}>
          <Plus aria-hidden className="size-5" /> Dodaj uslugu
        </ButtonLink>
      }
    >
      <QueryView query={services}>
        {({ items }) =>
          items.length ? (
            <ul className="divide-border divide-y">
              {items.map((service) => (
                <li key={service.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{VET_SERVICE[service.type]}</p>
                    <p className="text-text-muted">
                      {[formatDate(service.performed_at), service.clinic?.name]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                    {service.next_due_at && <p>Sledeći put: {formatDate(service.next_due_at)}</p>}
                    {service.description && (
                      <p className="break-words whitespace-pre-line">{service.description}</p>
                    )}
                  </div>
                  <ButtonLink
                    kind="secondary"
                    to={`/ljubimci/${petId}/usluge/${service.id}`}
                    aria-label={`Izmeni: ${VET_SERVICE[service.type]}, ${formatDate(service.performed_at)}`}
                  >
                    Izmeni
                  </ButtonLink>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Stethoscope}>Još nema upisanih usluga.</EmptyState>
          )
        }
      </QueryView>
    </Card>
  );
}

function values(service: VetServiceOut | null): FormValues {
  return toValues(VET_SERVICE_FORM, service && { ...service, vet_clinic_id: service.clinic?.id });
}

export function VetServicePage() {
  const { id: petId = '', serviceId = '' } = useParams();
  const services = useVetServices(petId);
  const back = { to: `/ljubimci/${petId}`, label: 'Nazad na ljubimca' };
  if (serviceId === 'nova') {
    return (
      <Page title="Nova usluga" back={back} narrow>
        <VetServiceForm petId={petId} service={null} />
      </Page>
    );
  }
  return (
    <Page title="Izmena usluge" back={back} narrow>
      <QueryView query={services}>
        {({ items }) => {
          const service = items.find(({ id }) => id === serviceId);
          return service ? (
            <VetServiceForm petId={petId} service={service} />
          ) : (
            <EmptyState icon={Stethoscope}>Ova usluga više ne postoji.</EmptyState>
          );
        }}
      </QueryView>
    </Page>
  );
}

function VetServiceForm({ petId, service }: { petId: string; service: VetServiceOut | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const initial = values(service);
  const done = async () => {
    await navigate(`/ljubimci/${petId}`);
    await queryClient.invalidateQueries({ queryKey: ['vet-services', petId] });
  };
  const save = useMutation({
    mutationFn: (after: FormValues) =>
      service
        ? unwrap(
            updateVetService({
              path: { pet_id: petId, service_id: service.id },
              body: toPatch(VET_SERVICE_FORM, initial, after),
            }),
          )
        : unwrap(
            createVetService({
              path: { pet_id: petId },
              body: toBody(VET_SERVICE_FORM, after) as VetServiceIn,
            }),
          ),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(deleteVetService({ path: { pet_id: petId, service_id: id } })),
    onSuccess: done,
  });
  return (
    <>
      <RecordForm
        form={VET_SERVICE_FORM}
        initial={initial}
        submitLabel="Sačuvaj uslugu"
        cancelTo={`/ljubimci/${petId}`}
        busy={save.isPending}
        error={save.error}
        onSubmit={(after) => save.mutate(after)}
      />
      {service && (
        <div>
          <Button type="button" kind="danger" onClick={() => setConfirming(true)}>
            Obriši uslugu
          </Button>
        </div>
      )}
      {service && confirming && (
        <ConfirmDialog
          title={`Obrisati uslugu „${VET_SERVICE[service.type]}“?`}
          confirm="Obriši uslugu"
          cancel="Zadrži uslugu"
          busy={remove.isPending}
          error={remove.isError ? errorText(remove.error) : undefined}
          onConfirm={() => remove.mutate(service.id)}
          onClose={() => setConfirming(false)}
        >
          Upisana {formatDate(service.performed_at)} Briše se trajno.
        </ConfirmDialog>
      )}
    </>
  );
}

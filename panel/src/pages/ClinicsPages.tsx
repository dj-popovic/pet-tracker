import {
  createClinic,
  deleteClinic,
  errorText,
  getClinic,
  listClinics,
  unwrap,
  updateClinic,
  type ClinicIn,
  type ClinicOut,
} from '@pet-tracker/api-client';
import { CLINIC_FORM, toBody, toPatch, toValues, type FormValues } from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { RecordList } from '../components/List';
import { Page, QueryView } from '../components/Page';
import { RecordForm } from '../components/RecordForm';
import { Button, ButtonLink, ConfirmDialog } from '../components/ui';

const LIST = { to: '/veterinari', label: 'Veterinarske stanice' };

export function ClinicsPage() {
  return (
    <Page
      title="Veterinarske stanice"
      actions={
        <ButtonLink to="/veterinari/nova">
          <Plus aria-hidden className="size-5" /> Dodaj stanicu
        </ButtonLink>
      }
    >
      <RecordList
        queryKey="clinics"
        load={(query) => unwrap(listClinics({ query }))}
        searchLabel="Naziv, mesto, adresa ili telefon"
        icon={Building2}
        empty="Još nema veterinarskih stanica."
        rowLink={({ id }) => `/veterinari/${id}`}
        columns={[
          { title: 'Naziv', cell: (c) => c.name },
          { title: 'Mesto', cell: (c) => c.city },
          { title: 'Adresa', cell: (c) => c.address },
          { title: 'Telefon', cell: (c) => c.phone },
          { title: 'Hitni slučajevi', cell: (c) => c.emergency_phone },
        ]}
      />
    </Page>
  );
}

export function ClinicPage() {
  const { id = '' } = useParams();
  const clinic = useQuery({
    queryKey: ['clinics', id],
    queryFn: () => unwrap(getClinic({ path: { clinic_id: id } })),
  });
  return (
    <QueryView query={clinic}>
      {(data) => (
        <Page title={data.name} back={LIST} narrow>
          <ClinicForm clinic={data} />
        </Page>
      )}
    </QueryView>
  );
}

export function NewClinicPage() {
  return (
    <Page title="Nova veterinarska stanica" back={LIST} narrow>
      <ClinicForm clinic={null} />
    </Page>
  );
}

function ClinicForm({ clinic }: { clinic: ClinicOut | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const initial = toValues(CLINIC_FORM, clinic);
  const done = async () => {
    await navigate('/veterinari');
    await queryClient.invalidateQueries();
  };
  const save = useMutation({
    mutationFn: (values: FormValues) =>
      clinic
        ? unwrap(
            updateClinic({
              path: { clinic_id: clinic.id },
              body: toPatch(CLINIC_FORM, initial, values),
            }),
          )
        : unwrap(createClinic({ body: toBody(CLINIC_FORM, values) as ClinicIn })),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: (clinic_id: string) => unwrap(deleteClinic({ path: { clinic_id } })),
    onSuccess: done,
  });
  return (
    <>
      <RecordForm
        form={CLINIC_FORM}
        initial={initial}
        submitLabel="Sačuvaj stanicu"
        cancelTo="/veterinari"
        busy={save.isPending}
        error={save.error}
        onSubmit={(values) => save.mutate(values)}
      />
      {clinic && (
        <div>
          <Button type="button" kind="danger" onClick={() => setConfirming(true)}>
            Obriši stanicu
          </Button>
        </div>
      )}
      {clinic && confirming && (
        <ConfirmDialog
          title={`Obrisati stanicu „${clinic.name}“?`}
          confirm="Obriši stanicu"
          cancel="Zadrži stanicu"
          busy={remove.isPending}
          error={remove.isError ? errorText(remove.error) : undefined}
          onConfirm={() => remove.mutate(clinic.id)}
          onClose={() => {
            remove.reset();
            setConfirming(false);
          }}
        >
          Briše se trajno.
        </ConfirmDialog>
      )}
    </>
  );
}

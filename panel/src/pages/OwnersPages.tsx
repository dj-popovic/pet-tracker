import {
  createOwner,
  getOwnerDetails,
  listPets,
  unwrap,
  updateOwner,
  type OwnerIn,
} from '@pet-tracker/api-client';
import { OWNER_FORM, toBody, toPatch, toValues, type FormValues } from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PawPrint, Plus, Users } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { InvitationPanel } from '../components/Invitation';
import { Details, PhoneLink } from '../components/Details';
import { DataTable, RecordList } from '../components/List';
import { Page, QueryView } from '../components/Page';
import { RecordForm } from '../components/RecordForm';
import { ButtonLink, Card, EmptyState } from '../components/ui';
import { loadOwners, OWNER_COLUMNS } from './ownerList';
import { PET_COLUMNS } from './petList';

const LIST = { to: '/vlasnici', label: 'Vlasnici' };

function useOwner(id: string) {
  return useQuery({
    queryKey: ['owners', id],
    queryFn: () => unwrap(getOwnerDetails({ path: { owner_id: id } })),
  });
}

export function OwnersPage() {
  return (
    <Page
      title="Vlasnici"
      actions={
        <ButtonLink to="/vlasnici/novi">
          <Plus aria-hidden className="size-5" /> Dodaj vlasnika
        </ButtonLink>
      }
    >
      <RecordList
        queryKey="owners"
        load={loadOwners}
        searchLabel="Ime, telefon, email ili mesto"
        icon={Users}
        empty="Još nema vlasnika. Dodajte prvog kada izdajete ogrlicu."
        rowLink={({ id }) => `/vlasnici/${id}`}
        columns={OWNER_COLUMNS}
      />
    </Page>
  );
}

export function NewOwnerPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (values: FormValues) =>
      unwrap(createOwner({ body: toBody(OWNER_FORM, values) as OwnerIn })),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ['owners'] });
      await navigate(`/vlasnici/${id}`);
    },
  });
  return (
    <Page title="Novi vlasnik" back={LIST} narrow>
      <RecordForm
        form={OWNER_FORM}
        initial={toValues(OWNER_FORM, null)}
        submitLabel="Sačuvaj vlasnika"
        cancelTo="/vlasnici"
        busy={create.isPending}
        error={create.error}
        onSubmit={(values) => create.mutate(values)}
      />
    </Page>
  );
}

export function EditOwnerPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const owner = useOwner(id);
  const save = useMutation({
    mutationFn: (body: object) => unwrap(updateOwner({ path: { owner_id: id }, body })),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      await navigate(`/vlasnici/${id}`);
    },
  });
  return (
    <Page title="Izmena vlasnika" back={{ to: `/vlasnici/${id}`, label: 'Nazad' }} narrow>
      <QueryView query={owner}>
        {(data) => {
          const initial = toValues(OWNER_FORM, data);
          return (
            <RecordForm
              form={OWNER_FORM}
              initial={initial}
              submitLabel="Sačuvaj izmene"
              cancelTo={`/vlasnici/${id}`}
              busy={save.isPending}
              error={save.error}
              onSubmit={(values) => save.mutate(toPatch(OWNER_FORM, initial, values))}
            />
          );
        }}
      </QueryView>
    </Page>
  );
}

export function OwnerPage() {
  const { id = '' } = useParams();
  const owner = useOwner(id);
  const pets = useQuery({
    queryKey: ['pets', 'of', id],
    queryFn: () => unwrap(listPets({ query: { owner_id: id, limit: 200 } })),
  });
  return (
    <QueryView query={owner}>
      {(data) => (
        <Page
          title={`${data.first_name} ${data.last_name}`}
          back={LIST}
          actions={
            <ButtonLink kind="secondary" to={`/vlasnici/${id}/izmena`}>
              Izmeni podatke
            </ButtonLink>
          }
        >
          <div className="grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
            <Card title="Kontakt">
              <Details
                rows={[
                  ['Telefon', <PhoneLink key="phone" phone={data.phone} />],
                  ['Email', data.email],
                  [
                    'Adresa',
                    [data.address, data.postal_code, data.city].filter(Boolean).join(', '),
                  ],
                  [
                    'Rezervni kontakt',
                    data.backup_contact_phone ? (
                      <>
                        {data.backup_contact_name}, <PhoneLink phone={data.backup_contact_phone} />
                      </>
                    ) : (
                      'Nije unet'
                    ),
                  ],
                  ['Interna napomena', data.notes],
                ]}
              />
            </Card>
            <Card title="Nalog">
              <InvitationPanel user={data} />
            </Card>
          </div>
          <section className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-semibold">Ljubimci</h2>
              <ButtonLink to={`/ljubimci/novi?vlasnik=${id}`}>
                <Plus aria-hidden className="size-5" /> Dodaj ljubimca
              </ButtonLink>
            </div>
            <QueryView query={pets}>
              {({ items }) =>
                items.length ? (
                  <DataTable
                    columns={PET_COLUMNS.filter(({ title }) => title !== 'Vlasnik')}
                    items={items}
                    rowLink={(pet) => `/ljubimci/${pet.id}`}
                  />
                ) : (
                  <Card>
                    <EmptyState icon={PawPrint}>Ovaj vlasnik još nema unetog ljubimca.</EmptyState>
                  </Card>
                )
              }
            </QueryView>
          </section>
        </Page>
      )}
    </QueryView>
  );
}

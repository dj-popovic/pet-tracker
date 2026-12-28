import {
  createPet,
  getOwnerDetails,
  getPetDetails,
  listPets,
  unwrap,
  updatePet,
  type PetCreate,
  type PetOut,
} from '@pet-tracker/api-client';
import {
  describePet,
  options,
  PET_FORM,
  PET_STATUS,
  petBody,
  petValues,
  reminders,
  RESIDENCE_PLACE_SECTION,
  toBody,
  toPatch,
  toValues,
  type FormSection,
  type FormValues,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PawPrint, Plus, Siren, Users } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { PetAlarms } from '../components/Alarms';
import { Details, PhoneLink } from '../components/Details';
import { RecordList } from '../components/List';
import { Page, QueryView } from '../components/Page';
import { PetCollar, PetContracts, PetLocation, PetPerimeter } from '../components/PetTracking';
import { Photos } from '../components/Photos';
import { RecordForm } from '../components/RecordForm';
import { Badge, ButtonLink, Card, Notice } from '../components/ui';
import { useVetServices, VetServices } from '../components/VetServices';
import { useLive } from '../live';
import { loadOwners, OWNER_COLUMNS } from './ownerList';
import { PET_COLUMNS, STATUS_TONE } from './petList';

const LIST = { to: '/ljubimci', label: 'Ljubimci' };

/** The staff also place the pet's home on the map. */
const STAFF_PET_FORM = [...PET_FORM, RESIDENCE_PLACE_SECTION];

/** The staff also set the status. LOST comes only from a lost report. */
const STATUS_SECTION: FormSection = {
  title: 'Status',
  fields: [
    {
      key: 'status',
      label: 'Status ljubimca',
      kind: 'select',
      required: true,
      options: options(PET_STATUS).filter(({ value }) => value !== 'LOST'),
    },
  ],
};

export function usePet(id: string) {
  return useQuery({
    queryKey: ['pets', id],
    queryFn: () => unwrap(getPetDetails({ path: { pet_id: id } })),
  });
}

export function PetsPage() {
  return (
    <Page
      title="Ljubimci"
      actions={
        <ButtonLink to="/ljubimci/novi">
          <Plus aria-hidden className="size-5" /> Dodaj ljubimca
        </ButtonLink>
      }
    >
      <RecordList
        queryKey="pets"
        load={(query) => unwrap(listPets({ query }))}
        searchLabel="Ime, vlasnik, telefon ili broj čipa"
        icon={PawPrint}
        empty="Još nema ljubimaca. Prvo dodajte vlasnika, pa njegovog ljubimca."
        rowLink={({ id }) => `/ljubimci/${id}`}
        columns={PET_COLUMNS}
      />
    </Page>
  );
}

export function NewPetPage() {
  const [params] = useSearchParams();
  const ownerId = params.get('vlasnik');
  return ownerId ? <NewPetForm key={ownerId} ownerId={ownerId} /> : <ChooseOwner />;
}

function ChooseOwner() {
  return (
    <Page
      title="Čiji je ljubimac?"
      back={LIST}
      actions={
        <ButtonLink kind="secondary" to="/vlasnici/novi">
          <Plus aria-hidden className="size-5" /> Novi vlasnik
        </ButtonLink>
      }
    >
      <RecordList
        queryKey="owners"
        load={loadOwners}
        searchLabel="Ime, telefon, email ili mesto"
        icon={Users}
        empty="Još nema vlasnika. Prvo dodajte vlasnika."
        rowLink={({ id }) => `/ljubimci/novi?vlasnik=${id}`}
        columns={OWNER_COLUMNS}
      />
    </Page>
  );
}

function NewPetForm({ ownerId }: { ownerId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const owner = useQuery({
    queryKey: ['owners', ownerId],
    queryFn: () => unwrap(getOwnerDetails({ path: { owner_id: ownerId } })),
  });
  const create = useMutation({
    mutationFn: (values: FormValues) => {
      const body = { ...petBody(toBody(STAFF_PET_FORM, values)), owner_id: ownerId };
      return unwrap(createPet({ body: body as PetCreate }));
    },
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ['pets'] });
      await navigate(`/ljubimci/${id}`);
    },
  });
  return (
    <QueryView query={owner}>
      {(data) => (
        <Page
          title="Novi ljubimac"
          back={{ to: `/vlasnici/${ownerId}`, label: `${data.first_name} ${data.last_name}` }}
          narrow
        >
          <RecordForm
            form={STAFF_PET_FORM}
            initial={{ ...petValues(null), residence_address: `${data.address}, ${data.city}` }}
            submitLabel="Sačuvaj ljubimca"
            cancelTo={`/vlasnici/${ownerId}`}
            busy={create.isPending}
            error={create.error}
            onSubmit={(values) => create.mutate(values)}
          />
        </Page>
      )}
    </QueryView>
  );
}

export function EditPetPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pet = usePet(id);
  const save = useMutation({
    mutationFn: (body: object) => unwrap(updatePet({ path: { pet_id: id }, body })),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      await navigate(`/ljubimci/${id}`);
    },
  });
  return (
    <Page title="Izmena ljubimca" back={{ to: `/ljubimci/${id}`, label: 'Nazad' }} narrow>
      <QueryView query={pet}>
        {(data) => {
          const form =
            data.status === 'LOST' ? STAFF_PET_FORM : [...STAFF_PET_FORM, STATUS_SECTION];
          const initial = {
            ...petValues(data),
            ...toValues([RESIDENCE_PLACE_SECTION], data),
            status: data.status,
          };
          return (
            <RecordForm
              form={form}
              initial={initial}
              submitLabel="Sačuvaj izmene"
              cancelTo={`/ljubimci/${id}`}
              busy={save.isPending}
              error={save.error}
              onSubmit={(values) => save.mutate(petBody(toPatch(form, initial, values)))}
            />
          );
        }}
      </QueryView>
    </Page>
  );
}

export function PetPage() {
  const { id = '' } = useParams();
  const pet = usePet(id);
  return (
    <QueryView query={pet}>
      {(data) => (
        <Page
          title={data.name}
          back={LIST}
          actions={
            <ButtonLink kind="secondary" to={`/ljubimci/${id}/izmena`}>
              Izmeni podatke
            </ButtonLink>
          }
        >
          <PetNotices pet={data} />
          <div className="grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
            <div className="flex min-w-0 flex-col gap-6">
              <Photos pet={data} />
              {describePet(data).map(({ title, rows }) => (
                <Card key={title} title={title}>
                  <Details rows={rows.map(({ label, value }) => [label, value])} />
                </Card>
              ))}
              <VetServices petId={id} />
            </div>
            <div className="flex flex-col gap-6">
              <PetState pet={data} />
              <PetLocation petId={id} />
              <PetPerimeter petId={id} />
              <PetCollar pet={data} />
              <PetAlarms petId={id} />
              <Card title="Vlasnik">
                <p className="mb-1 font-medium">
                  {data.owner.first_name} {data.owner.last_name}
                </p>
                <p className="mb-4">
                  <PhoneLink phone={data.owner.phone} />
                </p>
                <ButtonLink kind="secondary" to={`/vlasnici/${data.owner.id}`}>
                  Otvori vlasnika
                </ButtonLink>
              </Card>
              <PetContracts petId={id} />
            </div>
          </div>
        </Page>
      )}
    </QueryView>
  );
}

function PetState({ pet }: { pet: PetOut }) {
  const live = useLive().pets?.find(({ pet_id }) => pet_id === pet.id);
  const status = live?.status ?? pet.status;
  const link = `/ljubimci/${pet.id}/nestanak`;
  return (
    <Card title="Status">
      <div className="flex flex-col gap-4">
        <Badge tone={STATUS_TONE[status]}>{PET_STATUS[status]}</Badge>
        {status === 'LOST' && <ButtonLink to={link}>Otvori potragu</ButtonLink>}
        {status === 'ACTIVE' && (
          <ButtonLink kind="danger" to={link}>
            <Siren aria-hidden className="size-5" /> Prijavi nestanak
          </ButtonLink>
        )}
      </div>
    </Card>
  );
}

function PetNotices({ pet }: { pet: PetOut }) {
  const services = useVetServices(pet.id);
  const due = services.data ? reminders(pet, services.data.items) : [];
  return (
    <>
      {pet.is_aggressive && (
        <Notice kind="error">
          <span className="font-medium">Može da ujede.</span>
        </Notice>
      )}
      {due.length > 0 && (
        <Notice kind="warning">
          <ul className="flex flex-col gap-1">
            {due.map(({ id, text }) => (
              <li key={id}>{text}</li>
            ))}
          </ul>
        </Notice>
      )}
    </>
  );
}

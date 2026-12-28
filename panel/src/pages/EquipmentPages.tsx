import {
  assignDevice,
  createCollar,
  createDevice,
  deleteCollar,
  deleteDevice,
  errorText,
  getCollar,
  getDevice,
  getPetDetails,
  listCollars,
  listDeviceAssignments,
  listDevices,
  listPets,
  returnDevice,
  unwrap,
  updateCollar,
  updateDevice,
  type AssignIn,
  type CollarIn,
  type CollarOut,
  type DeviceIn,
  type DeviceOut,
  type EquipmentStatus,
  type ReturnIn,
} from '@pet-tracker/api-client';
import {
  COLLAR_FORM,
  COLLAR_TYPE,
  DEVICE_FORM,
  EQUIPMENT_STATUS,
  EQUIPMENT_STATUS_SECTION,
  formatDateTime,
  NEW_DEVICE_FORM,
  RETURN_FORM,
  toBody,
  toPatch,
  toValues,
  yesNo,
  type FormSection,
  type FormValues,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PawPrint, Plus, Radio } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMe } from '../auth';
import { Details } from '../components/Details';
import { DataTable, RecordList } from '../components/List';
import { Page, QueryView } from '../components/Page';
import { RecordForm } from '../components/RecordForm';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  Notice,
  type Tone,
} from '../components/ui';
import { PET_COLUMNS } from './petList';

const DEVICES = { to: '/oprema', label: 'Uređaji' };
const COLLARS = { to: '/oprema/ogrlice', label: 'Ogrlice' };

const TONE: Record<EquipmentStatus, Tone> = {
  IN_STOCK: 'neutral',
  ASSIGNED: 'success',
  IN_SERVICE: 'warning',
  LOST: 'danger',
  RETIRED: 'neutral',
};

function StatusBadge({ status }: { status: EquipmentStatus }) {
  return <Badge tone={TONE[status]}>{EQUIPMENT_STATUS[status]}</Badge>;
}

function useIsAdmin() {
  return useMe().data?.role === 'ADMIN';
}

// --- lists -----------------------------------------------------------------

function EquipmentList({ add, children }: { add: ReactNode; children: ReactNode }) {
  const isAdmin = useIsAdmin();
  return (
    <Page title="Uređaji i ogrlice" actions={isAdmin && add}>
      <nav aria-label="Vrsta opreme" className="border-border flex gap-2 border-b">
        {[DEVICES, COLLARS].map(({ to, label }) => (
          <NavLink
            key={to}
            to={to}
            end
            className="text-text-muted aria-[current=page]:border-primary aria-[current=page]:text-primary -mb-px flex min-h-11 items-center border-b-3 border-transparent px-4 font-medium"
          >
            {label}
          </NavLink>
        ))}
      </nav>
      {children}
    </Page>
  );
}

export function DevicesPage() {
  return (
    <EquipmentList
      add={
        <ButtonLink to="/oprema/uredjaji/novi">
          <Plus aria-hidden className="size-5" /> Dodaj uređaj
        </ButtonLink>
      }
    >
      <RecordList
        key="devices"
        queryKey="devices"
        load={(query) => unwrap(listDevices({ query }))}
        searchLabel="IMEI, model, broj kartice, ljubimac ili vlasnik"
        icon={Radio}
        empty="Još nema uređaja."
        rowLink={({ id }) => `/oprema/uredjaji/${id}`}
        columns={[
          { title: 'IMEI', cell: (d) => d.imei },
          { title: 'Model', cell: (d) => d.model },
          { title: 'Stanje', cell: (d) => <StatusBadge status={d.status} /> },
          {
            title: 'Ljubimac',
            cell: ({ assignment }) =>
              assignment && `${assignment.pet_name} (${assignment.owner_name})`,
          },
          {
            title: 'Baterija',
            cell: (d) => (d.battery_percent === null ? '–' : `${d.battery_percent}%`),
          },
          {
            title: 'Poslednje javljanje',
            cell: (d) => (d.last_seen_at ? formatDateTime(d.last_seen_at) : 'Još nijednom'),
          },
        ]}
      />
    </EquipmentList>
  );
}

export function CollarsPage() {
  return (
    <EquipmentList
      add={
        <ButtonLink to="/oprema/ogrlice/nova">
          <Plus aria-hidden className="size-5" /> Dodaj ogrlicu
        </ButtonLink>
      }
    >
      <RecordList
        key="collars"
        queryKey="collars"
        load={(query) => unwrap(listCollars({ query }))}
        searchLabel="Inventarski broj ili veličina"
        icon={Radio}
        empty="Još nema ogrlica."
        rowLink={({ id }) => `/oprema/ogrlice/${id}`}
        columns={[
          { title: 'Inventarski broj', cell: (c) => c.inventory_code },
          { title: 'Vrsta', cell: (c) => COLLAR_TYPE[c.type] },
          { title: 'Veličina', cell: (c) => c.size },
          { title: 'Težina', cell: (c) => c.total_weight_g && `${c.total_weight_g} g` },
          { title: 'Stanje', cell: (c) => <StatusBadge status={c.status} /> },
        ]}
      />
    </EquipmentList>
  );
}

// --- one device ------------------------------------------------------------

function useDevice(id: string) {
  return useQuery({
    queryKey: ['devices', id],
    queryFn: () => unwrap(getDevice({ path: { device_id: id } })),
  });
}

export function NewDevicePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (values: FormValues) =>
      unwrap(createDevice({ body: toBody(NEW_DEVICE_FORM, values) as DeviceIn })),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ['devices'] });
      await navigate(`/oprema/uredjaji/${id}`);
    },
  });
  return (
    <Page title="Novi uređaj" back={DEVICES} narrow>
      <RecordForm
        form={NEW_DEVICE_FORM}
        initial={toValues(NEW_DEVICE_FORM, null)}
        submitLabel="Sačuvaj uređaj"
        cancelTo="/oprema"
        busy={create.isPending}
        error={create.error}
        onSubmit={(values) => create.mutate(values)}
      />
    </Page>
  );
}

export function DevicePage() {
  const { id = '' } = useParams();
  const isAdmin = useIsAdmin();
  const device = useDevice(id);
  const link = `/oprema/uredjaji/${id}`;
  return (
    <QueryView query={device}>
      {(data) => (
        <Page
          title={`Uređaj ${data.imei}`}
          back={DEVICES}
          actions={
            isAdmin && (
              <>
                <ButtonLink kind="secondary" to={`${link}/izmena`}>
                  Izmeni podatke
                </ButtonLink>
                {data.status === 'IN_STOCK' && (
                  <ButtonLink to={`/oprema/zaduzenje?uredjaj=${id}`}>Zaduži uređaj</ButtonLink>
                )}
              </>
            )
          }
        >
          {!data.is_registered && (
            <Notice kind="warning">
              Uređaj još nije prijavljen servisu za praćenje, pa ne može da šalje lokaciju. Sistem
              to ponavlja svakog minuta.
            </Notice>
          )}
          {data.assignment && <Assigned device={data} canReturn={isAdmin} />}
          <Card title="Podaci">
            <Details
              rows={[
                ['Stanje', <StatusBadge key="status" status={data.status} />],
                ['Model', data.model],
                ['Broj koji ogrlica šalje', data.tracker_id ?? 'IMEI'],
                ['Verzija softvera', data.firmware],
                ['Poslednje javljanje', formatTime(data.last_seen_at)],
                ['Poslednja GPS lokacija', formatTime(data.last_fix_at)],
                ['Baterija', data.battery_percent !== null && `${data.battery_percent}%`],
                [
                  'Šalje lokaciju',
                  data.report_interval_s && `na svakih ${data.report_interval_s} s`,
                ],
                ['Prima komandu za lokaciju', yesNo(data.supports_interval_command)],
                ['Javlja skidanje ogrlice', yesNo(data.supports_tamper_alarm)],
                ['Broj telefona kartice', data.sim_phone],
                ['Mreža', data.sim_operator],
                ['ICCID', data.sim_iccid],
              ]}
            />
          </Card>
          <Assignments deviceId={id} />
        </Page>
      )}
    </QueryView>
  );
}

function formatTime(time: string | null): string {
  return time ? formatDateTime(time) : 'Još nijednom';
}

function Assigned({
  device: { id, assignment },
  canReturn,
}: {
  device: DeviceOut;
  canReturn: boolean;
}) {
  if (!assignment) return null;
  const { collar } = assignment;
  return (
    <Card
      title="Trenutno zaduženje"
      actions={
        canReturn && <ButtonLink to={`/oprema/uredjaji/${id}/povracaj`}>Upiši povraćaj</ButtonLink>
      }
    >
      <Details
        rows={[
          [
            'Ljubimac',
            <Link
              key="pet"
              to={`/ljubimci/${assignment.pet_id}`}
              className="text-primary underline"
            >
              {assignment.pet_name}
            </Link>,
          ],
          ['Vlasnik', assignment.owner_name],
          ['Zadužen', formatDateTime(assignment.assigned_at)],
          ['Ogrlica', collar && `${collar.inventory_code}, ${COLLAR_TYPE[collar.type]}`],
          ['Stanje pri zaduženju', assignment.condition_out],
          ['Depozit', assignment.deposit_note],
        ]}
      />
    </Card>
  );
}

function Assignments({ deviceId }: { deviceId: string }) {
  const assignments = useQuery({
    queryKey: ['devices', deviceId, 'assignments'],
    queryFn: () =>
      unwrap(listDeviceAssignments({ path: { device_id: deviceId }, query: { limit: 200 } })),
  });
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Sva zaduženja</h2>
      <QueryView query={assignments}>
        {({ items }) =>
          items.length === 0 ? (
            <p className="text-text-muted">Uređaj još nije bio zadužen.</p>
          ) : (
            <DataTable
              items={items}
              rowLink={({ pet_id }) => `/ljubimci/${pet_id}`}
              columns={[
                { title: 'Ljubimac', cell: (a) => a.pet_name },
                { title: 'Vlasnik', cell: (a) => a.owner_name },
                { title: 'Od', cell: (a) => formatDateTime(a.assigned_at) },
                {
                  title: 'Do',
                  cell: (a) => (a.returned_at ? formatDateTime(a.returned_at) : 'I dalje nosi'),
                },
                { title: 'Ogrlica', cell: (a) => a.collar?.inventory_code },
                { title: 'Stanje pri povraćaju', cell: (a) => a.condition_in },
              ]}
            />
          )
        }
      </QueryView>
    </section>
  );
}

export function EditDevicePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const link = `/oprema/uredjaji/${id}`;
  const device = useDevice(id);
  const save = useMutation({
    mutationFn: (body: object) => unwrap(updateDevice({ path: { device_id: id }, body })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['devices'] });
      await navigate(link);
    },
  });
  const remove = useMutation({
    mutationFn: () => unwrap(deleteDevice({ path: { device_id: id } })),
    onSuccess: async () => {
      await navigate('/oprema');
      await queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
  });
  return (
    <Page title="Izmena uređaja" back={{ to: link, label: 'Nazad' }} narrow>
      <QueryView query={device}>
        {(data) => {
          const form = withStatus(DEVICE_FORM, data.status);
          const initial = toValues(form, data);
          return (
            <>
              <RecordForm
                form={form}
                initial={initial}
                submitLabel="Sačuvaj izmene"
                cancelTo={link}
                busy={save.isPending}
                error={save.error}
                onSubmit={(values) => save.mutate(toPatch(form, initial, values))}
              />
              {!data.assignment && (
                <Delete name="uređaj" title={`Obrisati uređaj ${data.imei}?`} remove={remove} />
              )}
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}

/** While the equipment is handed out, its status changes only when it comes back. */
function withStatus(form: FormSection[], status: EquipmentStatus): FormSection[] {
  return status === 'ASSIGNED' ? form : [...form, EQUIPMENT_STATUS_SECTION];
}

function Delete({
  name,
  title,
  remove,
}: {
  name: string;
  title: string;
  remove: { mutate: () => void; reset: () => void; isPending: boolean; error: Error | null };
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div>
      <Button type="button" kind="danger" onClick={() => setConfirming(true)}>
        Obriši {name}
      </Button>
      {confirming && (
        <ConfirmDialog
          title={title}
          confirm={`Obriši ${name}`}
          busy={remove.isPending}
          error={remove.error ? errorText(remove.error) : undefined}
          onConfirm={() => remove.mutate()}
          onClose={() => {
            remove.reset();
            setConfirming(false);
          }}
        >
          Samo za pogrešan unos. Oprema koja je bila zadužena ne može da se obriše.
        </ConfirmDialog>
      )}
    </div>
  );
}

export function ReturnDevicePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const link = `/oprema/uredjaji/${id}`;
  const device = useDevice(id);
  const save = useMutation({
    mutationFn: (values: FormValues) =>
      unwrap(
        returnDevice({ path: { device_id: id }, body: toBody(RETURN_FORM, values) as ReturnIn }),
      ),
    onSuccess: async () => {
      await navigate(link);
      await queryClient.invalidateQueries();
    },
  });
  return (
    <Page title="Povraćaj opreme" back={{ to: link, label: 'Nazad' }} narrow>
      <QueryView query={device}>
        {({ assignment }) =>
          assignment ? (
            <RecordForm
              form={RETURN_FORM}
              initial={toValues(RETURN_FORM, { status: 'IN_STOCK' })}
              submitLabel="Sačuvaj povraćaj"
              cancelTo={link}
              busy={save.isPending}
              error={save.error}
              onSubmit={(values) => save.mutate(values)}
            >
              <Notice kind="warning">
                {assignment.pet_name} više neće biti na mapi. Istorija kretanja ostaje sačuvana.
              </Notice>
            </RecordForm>
          ) : (
            <Notice kind="error">Ovaj uređaj nije zadužen.</Notice>
          )
        }
      </QueryView>
    </Page>
  );
}

// --- handing out -----------------------------------------------------------

/** Opened from a pet (`?ljubimac=`) or from a device (`?uredjaj=`). */
export function AssignPage() {
  const [params] = useSearchParams();
  const petId = params.get('ljubimac');
  const deviceId = params.get('uredjaj') ?? '';
  if (petId) return <AssignForm key={petId} petId={petId} deviceId={deviceId} />;
  return (
    <Page title="Ko dobija uređaj?" back={{ to: `/oprema/uredjaji/${deviceId}`, label: 'Nazad' }}>
      <RecordList
        queryKey="pets"
        load={(query) => unwrap(listPets({ query }))}
        searchLabel="Ime, vlasnik, telefon ili broj čipa"
        icon={PawPrint}
        empty="Još nema ljubimaca."
        rowLink={({ id }) => `/oprema/zaduzenje?ljubimac=${id}&uredjaj=${deviceId}`}
        columns={PET_COLUMNS}
      />
    </Page>
  );
}

function AssignForm({ petId, deviceId }: { petId: string; deviceId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const back = `/ljubimci/${petId}`;
  const pet = useQuery({
    queryKey: ['pets', petId],
    queryFn: () => unwrap(getPetDetails({ path: { pet_id: petId } })),
  });
  const stock = useQuery({
    queryKey: ['devices', 'stock'],
    queryFn: async () => {
      const query = { status: 'IN_STOCK', limit: 200 } as const;
      const [devices, collars] = await Promise.all([
        unwrap(listDevices({ query })),
        unwrap(listCollars({ query })),
      ]);
      return { devices: devices.items, collars: collars.items };
    },
    // Somebody else may have just handed one out.
    staleTime: 0,
    gcTime: 0,
  });
  const save = useMutation({
    mutationFn: ({ device_id = '', ...values }: FormValues) => {
      const { device_id: _, ...body } = toBody(assignForm([], []), { ...values, device_id });
      return unwrap(
        assignDevice({
          path: { device_id },
          body: { ...body, pet_id: petId } as AssignIn,
        }),
      );
    },
    onSuccess: async () => {
      await navigate(back);
      await queryClient.invalidateQueries();
    },
  });
  const [missing, setMissing] = useState(false);
  return (
    <Page
      title={`Zaduženje${pet.data ? `: ${pet.data.name}` : ''}`}
      back={{ to: back, label: pet.data?.name ?? 'Nazad' }}
      narrow
    >
      <QueryView query={stock}>
        {({ devices, collars }) => {
          const form = assignForm(devices, collars);
          const chosen = devices.some(({ id }) => id === deviceId) ? deviceId : '';
          return (
            <>
              {devices.length === 0 && (
                <Notice kind="warning">
                  Nijedan uređaj nije na stanju. Dodajte nov ili upišite povraćaj.
                </Notice>
              )}
              {missing && <Notice kind="error">Izaberite uređaj.</Notice>}
              <RecordForm
                form={form}
                initial={{ ...toValues(form, null), device_id: chosen }}
                submitLabel="Zaduži i počni praćenje"
                cancelTo={back}
                busy={save.isPending}
                error={save.error}
                onSubmit={(values) => {
                  setMissing(!values.device_id);
                  if (values.device_id) save.mutate(values);
                }}
              />
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}

function assignForm(devices: DeviceOut[], collars: CollarOut[]): FormSection[] {
  return [
    {
      title: 'Oprema',
      fields: [
        {
          key: 'device_id',
          label: 'Uređaj',
          kind: 'select',
          required: true,
          options: devices.map(({ id, imei, model }) => ({
            value: id,
            label: `${imei}, ${model}`,
          })),
        },
        {
          key: 'collar_id',
          label: 'Ogrlica',
          hint: 'Samo ako se vodi posebno.',
          kind: 'select',
          options: collars.map(({ id, inventory_code, type }) => ({
            value: id,
            label: `${inventory_code}, ${COLLAR_TYPE[type]}`,
          })),
        },
        { key: 'condition_out', label: 'Stanje pri zaduženju', kind: 'multiline' },
        { key: 'deposit_note', label: 'Napomena o depozitu', kind: 'multiline' },
      ],
    },
  ];
}

// --- collars ---------------------------------------------------------------

export function CollarPage() {
  const { id = '' } = useParams();
  const isNew = id === 'nova';
  const collar = useQuery({
    queryKey: ['collars', id],
    queryFn: () => unwrap(getCollar({ path: { collar_id: id } })),
    enabled: !isNew,
  });
  if (isNew) {
    return (
      <Page title="Nova ogrlica" back={COLLARS} narrow>
        <CollarForm collar={null} />
      </Page>
    );
  }
  return (
    <QueryView query={collar}>
      {(data) => (
        <Page title={`Ogrlica ${data.inventory_code}`} back={COLLARS} narrow>
          <CollarView collar={data} />
        </Page>
      )}
    </QueryView>
  );
}

function CollarView({ collar }: { collar: CollarOut }) {
  if (useIsAdmin()) return <CollarForm collar={collar} />;
  return (
    <Card title="Podaci">
      <Details
        rows={[
          ['Stanje', <StatusBadge key="status" status={collar.status} />],
          ['Vrsta', COLLAR_TYPE[collar.type]],
          ['Veličina', collar.size],
          ['Težina sa uređajem', collar.total_weight_g && `${collar.total_weight_g} g`],
        ]}
      />
    </Card>
  );
}

function CollarForm({ collar }: { collar: CollarOut | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const form = collar ? withStatus(COLLAR_FORM, collar.status) : COLLAR_FORM;
  const initial = toValues(form, collar);
  const done = async () => {
    await navigate(COLLARS.to);
    await queryClient.invalidateQueries({ queryKey: ['collars'] });
  };
  const save = useMutation({
    mutationFn: (values: FormValues) =>
      collar
        ? unwrap(
            updateCollar({ path: { collar_id: collar.id }, body: toPatch(form, initial, values) }),
          )
        : unwrap(createCollar({ body: toBody(form, values) as CollarIn })),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => unwrap(deleteCollar({ path: { collar_id: collar?.id ?? '' } })),
    onSuccess: done,
  });
  return (
    <>
      {collar?.status === 'ASSIGNED' && (
        <p>
          <StatusBadge status="ASSIGNED" />
        </p>
      )}
      <RecordForm
        form={form}
        initial={initial}
        submitLabel="Sačuvaj ogrlicu"
        cancelTo={COLLARS.to}
        busy={save.isPending}
        error={save.error}
        onSubmit={(values) => save.mutate(values)}
      />
      {collar && collar.status !== 'ASSIGNED' && (
        <Delete
          name="ogrlicu"
          title={`Obrisati ogrlicu ${collar.inventory_code}?`}
          remove={remove}
        />
      )}
    </>
  );
}

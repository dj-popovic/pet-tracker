import {
  createShift,
  deleteShift,
  errorText,
  listShifts,
  listUsers,
  unwrap,
  updateShift,
  type DutyOut,
  type ShiftIn,
  type ShiftOut,
} from '@pet-tracker/api-client';
import {
  DUTY_LEVEL,
  formatDateTime,
  isOnDuty,
  shiftBody,
  shiftForm,
  shiftText,
  shiftValues,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMe } from '../auth';
import { PhoneLink } from '../components/Details';
import { DataTable, type Column } from '../components/List';
import { Page, QueryView } from '../components/Page';
import { RecordForm } from '../components/RecordForm';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  EmptyState,
  Notice,
} from '../components/ui';
import { useLive } from '../live';

const LIST = { to: '/dezurstva', label: 'Dežurstva' };

function useShifts() {
  return useQuery({
    queryKey: ['shifts'],
    queryFn: () => unwrap(listShifts()),
    refetchInterval: 60_000,
  });
}

/** An admin sees and changes everything. An operator sees their own shifts. */
export function DutyPage() {
  const shifts = useShifts();
  const isAdmin = useMe().data?.role === 'ADMIN';
  return (
    <Page
      title={isAdmin ? 'Dežurstva' : 'Moje dežurstvo'}
      actions={
        isAdmin && (
          <ButtonLink to="/dezurstva/novo">
            <Plus aria-hidden className="size-5" /> Dodaj dežurstvo
          </ButtonLink>
        )
      }
    >
      <QueryView query={shifts}>{(data) => <Shifts data={data} isAdmin={isAdmin} />}</QueryView>
    </Page>
  );
}

const name = ({ user }: ShiftOut) => `${user.first_name} ${user.last_name}`;

function Shifts({ data: { shifts, gaps }, isAdmin }: { data: DutyOut; isAdmin: boolean }) {
  const { now } = useLive();
  const current = shifts.filter((shift) => isOnDuty(shift, now));
  const columns: Column<ShiftOut>[] = [
    { title: 'Vreme', cell: shiftText },
    { title: 'Ko dežura', cell: name },
    { title: 'Telefon', cell: ({ user }) => user.phone },
    { title: 'Vrsta', cell: ({ level }) => DUTY_LEVEL[level] },
    {
      title: 'Stanje',
      cell: (shift) => (isOnDuty(shift, now) ? <Badge tone="success">U toku</Badge> : 'Zakazano'),
    },
  ];
  return (
    <>
      <Card title={isAdmin ? 'Sada dežura' : 'Sada'}>
        {current.length === 0 ? (
          <Notice kind={isAdmin ? 'error' : 'warning'}>
            {isAdmin
              ? 'Trenutno niko ne dežura. Alarmi stižu administratoru.'
              : 'Trenutno niste dežurni.'}
          </Notice>
        ) : (
          <ul className="flex flex-col gap-2">
            {current.map((shift) => (
              <li key={shift.id}>
                <span className="font-medium">{name(shift)}</span>,{' '}
                {DUTY_LEVEL[shift.level].toLowerCase()} dežurstvo,{' '}
                {shift.user.phone && <PhoneLink phone={shift.user.phone} />}, do{' '}
                {formatDateTime(shift.ends_at)}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {gaps.length > 0 && (
        <Notice kind="warning">
          <p className="font-medium">U narednih 7 dana ima vremena bez dežurnog:</p>
          <ul>
            {gaps.map((gap) => (
              <li key={gap.starts_at}>
                <Link
                  className="underline"
                  to={`/dezurstva/novo?od=${encodeURIComponent(gap.starts_at)}`}
                >
                  {formatDateTime(gap.starts_at)} – {formatDateTime(gap.ends_at)}
                </Link>
              </li>
            ))}
          </ul>
          <p>Tada alarmi stižu administratoru.</p>
        </Notice>
      )}
      {shifts.length === 0 ? (
        <Card>
          <EmptyState icon={CalendarClock}>Nema zakazanih dežurstava.</EmptyState>
        </Card>
      ) : (
        <DataTable
          columns={columns}
          items={shifts}
          rowLink={isAdmin ? ({ id }) => `/dezurstva/${id}` : undefined}
        />
      )}
    </>
  );
}

export function NewShiftPage() {
  const [params] = useSearchParams();
  const [from] = useState(() => params.get('od') ?? new Date().toISOString());
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: async (body: () => ShiftIn) => unwrap(createShift({ body: body() })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['shifts'] });
      await navigate('/dezurstva');
    },
  });
  return (
    <Page title="Novo dežurstvo" back={LIST} narrow>
      <ShiftForm shift={null} from={from} save={create} />
    </Page>
  );
}

export function ShiftPage() {
  const { id = '' } = useParams();
  const shifts = useShifts();
  return (
    <Page title="Dežurstvo" back={LIST} narrow>
      <QueryView query={shifts}>
        {(data) => {
          const shift = data.shifts.find((row) => row.id === id);
          return shift ? (
            <EditShift shift={shift} />
          ) : (
            <p>Ovo dežurstvo je završeno ili obrisano.</p>
          );
        }}
      </QueryView>
    </Page>
  );
}

function EditShift({ shift }: { shift: ShiftOut }) {
  const [isAsking, setIsAsking] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const path = { shift_id: shift.id };
  const onSuccess = async () => {
    await navigate('/dezurstva');
    await queryClient.invalidateQueries({ queryKey: ['shifts'] });
  };
  const save = useMutation({
    mutationFn: async (body: () => ShiftIn) => unwrap(updateShift({ path, body: body() })),
    onSuccess,
  });
  const remove = useMutation({ mutationFn: () => unwrap(deleteShift({ path })), onSuccess });
  return (
    <>
      <ShiftForm shift={shift} from={shift.starts_at} save={save} />
      <div className="flex flex-col items-start gap-3">
        <Button type="button" kind="danger" onClick={() => setIsAsking(true)}>
          Obriši dežurstvo
        </Button>
        {remove.isError && <Notice kind="error">{errorText(remove.error)}</Notice>}
      </div>
      {isAsking && (
        <ConfirmDialog
          title="Obrisati dežurstvo?"
          confirm="Obriši"
          onConfirm={() => remove.mutate()}
          onClose={() => setIsAsking(false)}
        >
          <p>
            {shift.user.first_name} {shift.user.last_name}, {shiftText(shift)}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

function ShiftForm({
  shift,
  from,
  save,
}: {
  shift: ShiftOut | null;
  from: string;
  save: { mutate: (body: () => ShiftIn) => void; isPending: boolean; error: unknown };
}) {
  const users = useQuery({
    queryKey: ['users', 'staff'],
    queryFn: () => unwrap(listUsers({ query: { limit: 200 } })),
  });
  return (
    <QueryView query={users}>
      {({ items }) => (
        <RecordForm
          form={shiftForm(items.filter(({ role, is_active }) => role !== 'OWNER' && is_active))}
          initial={shiftValues(shift, from)}
          submitLabel="Sačuvaj dežurstvo"
          cancelTo="/dezurstva"
          busy={save.isPending}
          error={save.error}
          // Inside the mutation, so that a wrong time is shown like an answer of the server.
          onSubmit={(values) => save.mutate(() => shiftBody(values))}
        />
      )}
    </QueryView>
  );
}

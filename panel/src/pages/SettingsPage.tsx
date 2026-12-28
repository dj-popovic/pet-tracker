import {
  getSystemStatus,
  listSettings,
  unwrap,
  updateSettings,
  type SettingOut,
  type StatusOut,
} from '@pet-tracker/api-client';
import {
  formatDateTime,
  settingsForm,
  settingsRecord,
  toPatch,
  toValues,
  type FormValues,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Page, QueryView } from '../components/Page';
import { RecordForm } from '../components/RecordForm';
import { Badge, Card, Notice } from '../components/ui';

const KEY = ['settings'];

export function SettingsPage() {
  const settings = useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(listSettings()),
    // The form starts from it, so it must not change under somebody's hands.
    refetchOnWindowFocus: false,
  });
  return (
    <Page title="Podešavanja" narrow>
      <SystemStatus />
      <QueryView query={settings}>{(data) => <SettingsForm settings={data} />}</QueryView>
    </Page>
  );
}

function SettingsForm({ settings }: { settings: SettingOut[] }) {
  const queryClient = useQueryClient();
  const form = settingsForm(settings);
  const initial = toValues(form, settingsRecord(settings));
  const save = useMutation({
    mutationFn: (values: FormValues) =>
      unwrap(updateSettings({ body: toPatch(form, initial, values) })),
    onSuccess: (saved) => queryClient.setQueryData(KEY, saved),
  });
  return (
    <>
      <RecordForm
        // After saving it starts from what the server has.
        key={JSON.stringify(initial)}
        form={form}
        initial={initial}
        submitLabel="Sačuvaj podešavanja"
        busy={save.isPending}
        error={save.error}
        onSubmit={(values) => save.mutate(values)}
      />
      {save.isSuccess && <Notice kind="success">Podešavanja su sačuvana.</Notice>}
    </>
  );
}

function SystemStatus() {
  const status = useQuery({
    queryKey: ['system'],
    queryFn: () => unwrap(getSystemStatus()),
    refetchInterval: 30_000,
  });
  return (
    <Card title="Stanje sistema">
      <QueryView query={status}>{(data) => <Parts status={data} />}</QueryView>
    </Card>
  );
}

const at = (time: string | null) => (time ? formatDateTime(time) : 'nikada');

function Parts({ status }: { status: StatusOut }) {
  const parts = [
    {
      name: 'Praćenje perimetra i alarmi',
      ok: status.worker_ok,
      text: status.worker_ok ? 'Radi' : `Ne radi. Poslednji put: ${at(status.worker_at)}`,
    },
    {
      name: 'Prijem lokacija sa ogrlica',
      ok: status.traccar_ok,
      text: status.traccar_ok ? 'Radi' : 'Ne odgovara',
    },
    {
      name: 'Rezervna kopija',
      ok: status.backup_ok,
      text: status.backup_at
        ? `${status.backup_ok ? 'Poslednja' : 'Kasni. Poslednja'}: ${at(status.backup_at)}`
        : 'Nije uključena',
    },
    {
      name: 'Brisanje starih podataka',
      ok: status.clean_up_at !== null,
      text: status.clean_up_at ? `Poslednje: ${at(status.clean_up_at)}` : 'Još nije rađeno',
    },
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[16rem_1fr]">
      {parts.map(({ name, ok, text }) => (
        <div key={name} className="contents">
          <dt className="text-text-muted">{name}</dt>
          <dd className="mb-2 sm:mb-0">
            <Badge tone={ok ? 'success' : 'warning'}>{text}</Badge>
          </dd>
        </div>
      ))}
    </dl>
  );
}

import {
  addAlarmNote,
  errorText,
  getAlarm,
  listAlarms,
  resolveAlarm,
  unwrap,
  type AlarmDetailOut,
  type AlarmOut,
  type AlarmResolution,
} from '@pet-tracker/api-client';
import {
  ACKNOWLEDGED_VIA,
  ALARM_EVENT,
  ALARM_RESOLUTION,
  ALARM_TYPE,
  distanceM,
  formatDateTime,
  formatDuration,
  perimeterAreas,
  petMarkers,
  resolutions,
} from '@pet-tracker/domain';
import type { MapMarker } from '@pet-tracker/web-map';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import {
  AcknowledgeButton,
  AlarmBadge,
  AlarmText,
  HelpNeeded,
  OpenAlarm,
  useAlarmChanges,
} from '../components/Alarms';
import { Details, PhoneLink } from '../components/Details';
import { DataTable, type Column } from '../components/List';
import { MapView, useStable } from '../components/MapView';
import { Messages } from '../components/Messages';
import { Page, QueryView } from '../components/Page';
import { PauseActions } from '../components/PauseActions';
import { TrackingBadge } from '../components/Tracking';
import { Button, ButtonLink, Card, EmptyState, Notice, Select, TextArea } from '../components/ui';
import { useLive } from '../live';

const PAGE = 50;

export function AlarmsPage() {
  const { now, refetchInterval } = useAlarmChanges();
  const [shown, setShown] = useState(PAGE);
  const open = useQuery({
    queryKey: ['alarms', 'open'],
    queryFn: () => unwrap(listAlarms({ query: { status: ['OPEN', 'ACKNOWLEDGED'], limit: 200 } })),
    refetchInterval,
  });
  const closed = useQuery({
    queryKey: ['alarms', 'closed', shown],
    queryFn: () => unwrap(listAlarms({ query: { status: ['RESOLVED'], limit: shown } })),
    placeholderData: keepPreviousData,
    refetchInterval,
  });
  return (
    <Page title="Alarmi">
      <section aria-labelledby="otvoreni" className="flex flex-col gap-4">
        <h2 id="otvoreni" className="text-lg font-semibold">
          Otvoreni{open.data ? ` (${open.data.total})` : ''}
        </h2>
        <QueryView query={open}>
          {({ items }) =>
            items.length > 0 ? (
              items.map((alarm) => <OpenAlarm key={alarm.id} alarm={alarm} now={now} />)
            ) : (
              <Card>
                <EmptyState icon={ShieldCheck}>Trenutno nema otvorenih alarma.</EmptyState>
              </Card>
            )
          }
        </QueryView>
      </section>
      <section aria-labelledby="zatvoreni" className="flex flex-col gap-4">
        <h2 id="zatvoreni" className="text-lg font-semibold">
          Zatvoreni
        </h2>
        <QueryView query={closed}>
          {({ items, total }) => (
            <>
              {total === 0 ? (
                <p className="text-text-muted">Još nema zatvorenih alarma.</p>
              ) : (
                <DataTable
                  columns={CLOSED_COLUMNS}
                  items={items}
                  rowLink={({ id }) => `/alarmi/${id}`}
                />
              )}
              {total > items.length && items.length < 200 && (
                <div>
                  <Button
                    type="button"
                    kind="secondary"
                    busy={closed.isFetching}
                    onClick={() => setShown(Math.min(200, shown + PAGE))}
                  >
                    Prikaži starije
                  </Button>
                </div>
              )}
            </>
          )}
        </QueryView>
      </section>
    </Page>
  );
}

const CLOSED_COLUMNS: Column<AlarmOut>[] = [
  { title: 'Ljubimac', cell: ({ pet_name }) => pet_name },
  { title: 'Alarm', cell: ({ type }) => ALARM_TYPE[type] },
  { title: 'Otvoren', cell: ({ opened_at }) => formatDateTime(opened_at) },
  {
    title: 'Trajao',
    cell: ({ opened_at, resolved_at }) =>
      resolved_at && formatDuration(opened_at, Date.parse(resolved_at)),
  },
  { title: 'Razlog', cell: ({ resolution }) => resolution && ALARM_RESOLUTION[resolution] },
  { title: 'Zatvorio', cell: ({ resolved_by }) => resolved_by ?? 'Sistem' },
];

export function AlarmPage() {
  const { id = '' } = useParams();
  useAlarmChanges();
  const alarm = useQuery({
    queryKey: ['alarms', id],
    queryFn: () => unwrap(getAlarm({ path: { alarm_id: id } })),
    // Messages and answers to calls are not in the live data.
    refetchInterval: ({ state }) => (state.data?.status === 'RESOLVED' ? false : 5000),
  });
  const title = alarm.data ? `${alarm.data.pet_name}: ${ALARM_TYPE[alarm.data.type]}` : 'Alarm';
  return (
    <Page title={title} back={{ to: '/alarmi', label: 'Alarmi' }}>
      <QueryView query={alarm}>{(data) => <Alarm alarm={data} />}</QueryView>
    </Page>
  );
}

const NAMES_APART_M = 150;

function Alarm({ alarm }: { alarm: AlarmDetailOut }) {
  const { pets, now } = useLive();
  const pet = pets?.find(({ pet_id }) => pet_id === alarm.pet_id);
  const isOpen = alarm.status !== 'RESOLVED';
  const perimeter = pet?.perimeter;
  // Such an alarm ends only together with the pause.
  const isWaiting = alarm.type === 'WALK_OVERDUE' && perimeter?.state === 'PAUSED';
  const markers: MapMarker[] = pet && isOpen ? petMarkers(pet, now, true) : [];
  if (alarm.position) {
    const { lat, lon, time } = alarm.position;
    const label = `Mesto alarma, ${formatDateTime(time)}`;
    // Next to the pet the two names would cover each other.
    const isApart = markers.every((marker) => distanceM(marker, { lat, lon }) > NAMES_APART_M);
    const name = isApart ? 'Mesto alarma' : undefined;
    markers.unshift({ id: 'alarm', kind: 'PIN', lat, lon, label, name });
  }
  const { center, points = [] } = perimeter ?? {};
  const focus = [...markers, ...points, ...(center ? [center] : [])];
  const content = useStable({ markers, areas: pet ? perimeterAreas(pet) : [] });

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-6">
        <Card>
          <div className="flex flex-col gap-4">
            <p className="flex flex-wrap items-center gap-x-4">
              <AlarmBadge alarm={alarm} />
              <span className="font-medium tabular-nums">
                {isOpen ? 'Traje' : 'Trajao'}{' '}
                {formatDuration(
                  alarm.opened_at,
                  isOpen ? now : Date.parse(alarm.resolved_at ?? ''),
                )}
              </span>
            </p>
            <AlarmText alarm={alarm} />
            <HelpNeeded alarm={alarm} />
            {isOpen && (
              <div className="flex flex-wrap gap-3">
                <AcknowledgeButton alarm={alarm} />
              </div>
            )}
            {markers.length > 0 && (
              <MapView
                label={`Mapa: ${alarm.pet_name}`}
                className="border-border h-96 rounded-lg border"
                content={content}
                focus={focus}
                focusKey={String(focus.length)}
              />
            )}
          </div>
        </Card>
        <Messages alarm={alarm} />
        <Card title="Tok događaja">
          <Timeline alarm={alarm} />
          <NoteForm alarm={alarm} />
        </Card>
      </div>
      <div className="flex flex-col gap-6">
        <Card title="Ljubimac i vlasnik">
          <div className="flex flex-col gap-4">
            {pet && <TrackingBadge pet={pet} now={now} />}
            <Details
              stacked
              rows={[
                ['Vlasnik', alarm.owner_name],
                ['Telefon', <PhoneLink key="phone" phone={alarm.owner_phone} />],
                ['Lokacija alarma', alarm.position && formatDateTime(alarm.position.time)],
                [
                  'Preuzeto',
                  alarm.acknowledged_at &&
                    `${alarm.acknowledged_by ?? ''}, ${formatDateTime(alarm.acknowledged_at)}${
                      alarm.acknowledged_via ? ` (${ACKNOWLEDGED_VIA[alarm.acknowledged_via]})` : ''
                    }`,
                ],
                ['Razlog zatvaranja', alarm.resolution && ALARM_RESOLUTION[alarm.resolution]],
                ['Napomena', alarm.resolution_note],
              ]}
            />
            <div className="flex flex-wrap gap-3">
              {pet && (
                <ButtonLink kind="secondary" to={`/?ljubimac=${alarm.pet_id}`}>
                  Prikaži na mapi
                </ButtonLink>
              )}
              <ButtonLink kind="secondary" to={`/ljubimci/${alarm.pet_id}`}>
                Otvori ljubimca
              </ButtonLink>
            </div>
          </div>
        </Card>
        {isOpen && alarm.type === 'PET_REPORTED_LOST' && (
          <Card title="Potraga">
            <div className="flex flex-col gap-4">
              <p>Slike, opis, trag i kontakti za potragu, i izveštaj za policiju.</p>
              <ButtonLink to={`/ljubimci/${alarm.pet_id}/nestanak`}>Otvori potragu</ButtonLink>
            </div>
          </Card>
        )}
        {isOpen && perimeter && alarm.type !== 'PET_REPORTED_LOST' && (
          <Card title="Ljubimac je sa vlasnikom">
            <PauseActions petId={alarm.pet_id} perimeter={perimeter} />
          </Card>
        )}
        {isOpen && !isWaiting && <ResolveForm alarm={alarm} />}
      </div>
    </div>
  );
}

function Timeline({ alarm: { events } }: { alarm: AlarmDetailOut }) {
  return (
    <ol className="border-border ml-1.5 flex flex-col gap-4 border-l-2">
      {events.map((event) => (
        <li key={event.id} className="relative pl-6">
          <span
            aria-hidden
            className="bg-primary border-surface absolute top-1.5 -left-[7px] size-3 rounded-full"
          />
          <p className="font-medium">{ALARM_EVENT[event.type]}</p>
          {event.note && <p className="break-words whitespace-pre-line">{event.note}</p>}
          <p className="text-text-muted text-sm">
            {formatDateTime(event.at)}, {event.actor ?? 'sistem'}
          </p>
        </li>
      ))}
    </ol>
  );
}

function NoteForm({ alarm }: { alarm: AlarmDetailOut }) {
  const [note, setNote] = useState('');
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: () => unwrap(addAlarmNote({ path: { alarm_id: alarm.id }, body: { note } })),
    onSuccess: (data) => {
      queryClient.setQueryData(['alarms', alarm.id], data);
      setNote('');
    },
  });
  return (
    <form
      className="border-border mt-6 flex flex-col gap-3 border-t pt-6"
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
    >
      <TextArea
        label="Nova beleška"
        value={note}
        maxLength={2000}
        error={add.isError ? errorText(add.error) : undefined}
        onChange={(event) => setNote(event.target.value)}
      />
      <div>
        <Button kind="secondary" busy={add.isPending} disabled={add.isPending || !note.trim()}>
          Sačuvaj belešku
        </Button>
      </div>
    </form>
  );
}

function ResolveForm({ alarm }: { alarm: AlarmDetailOut }) {
  const [resolution, setResolution] = useState<AlarmResolution | ''>('');
  const [note, setNote] = useState('');
  const [isMissing, setIsMissing] = useState(false);
  const queryClient = useQueryClient();
  const resolve = useMutation({
    mutationFn: (reason: AlarmResolution) =>
      unwrap(
        resolveAlarm({
          path: { alarm_id: alarm.id },
          body: { resolution: reason, note: note.trim() || null },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['alarms'] }),
  });
  return (
    <Card title="Zatvaranje alarma">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          setIsMissing(!resolution);
          if (resolution) resolve.mutate(resolution);
        }}
      >
        <Select
          label="Razlog"
          value={resolution}
          error={isMissing && !resolution ? 'Izaberite razlog.' : undefined}
          onChange={(event) => setResolution(event.target.value as AlarmResolution | '')}
        >
          <option value="">Izaberite</option>
          {resolutions(alarm.type).map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        {resolution === 'FALSE_ALARM' && (
          <p className="text-text-muted text-sm">
            Provera kreće od početka: ako su i sledeće dve lokacije napolju, otvara se nov alarm.
          </p>
        )}
        <TextArea
          label="Napomena"
          value={note}
          maxLength={2000}
          onChange={(event) => setNote(event.target.value)}
        />
        {resolve.isError && <Notice kind="error">{errorText(resolve.error)}</Notice>}
        <Button busy={resolve.isPending}>Zatvori alarm</Button>
      </form>
    </Card>
  );
}

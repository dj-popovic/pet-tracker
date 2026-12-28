import {
  acknowledgeAlarm,
  errorText,
  listAlarms,
  unwrap,
  type AlarmBrief,
  type AlarmOut,
} from '@pet-tracker/api-client';
import {
  ALARM_RESOLUTION,
  ALARM_SEVERITY,
  ALARM_STATUS,
  ALARM_TYPE,
  formatDateTime,
  formatDuration,
  formatMeters,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useLive } from '../live';
import { PhoneLink } from './Details';
import { QueryView } from './Page';
import { PetPicture } from './PetPicture';
import { Badge, Button, ButtonLink, Card, Notice, type Tone } from './ui';

/** Alarms of pets without a collar are not in the live data, so they are also asked for. */
const REFRESH_MS = 30_000;

/** Loads the alarms again as soon as the live data shows a change. */
export function useAlarmChanges() {
  const queryClient = useQueryClient();
  const { pets, now } = useLive();
  const changes = JSON.stringify((pets ?? []).flatMap(({ alarms }) => alarms));
  const seen = useRef(changes);
  useEffect(() => {
    if (seen.current === changes) return;
    seen.current = changes;
    void queryClient.invalidateQueries({ queryKey: ['alarms'] });
  }, [changes, queryClient]);
  return { now, refetchInterval: REFRESH_MS };
}

const TONE: Record<AlarmBrief['status'], Tone> = {
  OPEN: 'danger',
  ACKNOWLEDGED: 'warning',
  RESOLVED: 'success',
};

export function AlarmBadge({ alarm }: { alarm: AlarmBrief }) {
  return <Badge tone={TONE[alarm.status]}>{ALARM_STATUS[alarm.status]}</Badge>;
}

/** One sentence about what is known. */
export function alarmText(alarm: AlarmOut): string {
  const severity = `Ozbiljnost: ${ALARM_SEVERITY[alarm.severity]}.`;
  if (alarm.type === 'WALK_OVERDUE') {
    return `${severity} Vreme pauze je isteklo, a vlasnik nije odgovorio na podsetnik. Pozovite ga.`;
  }
  if (alarm.type !== 'PERIMETER_EXIT') return severity;
  const distance =
    alarm.distance_m === null
      ? ''
      : ` Pri otvaranju je bio ${formatMeters(alarm.distance_m)} od perimetra.`;
  const doubt = alarm.confirmed
    ? ''
    : ' Izlazak nije potvrđen: javila se samo jedna lokacija napolju, a zatim nijedna.';
  const back = alarm.returned_at
    ? ` Vratio se u perimetar ${formatDateTime(alarm.returned_at)}.`
    : '';
  return `${severity}${distance}${doubt}${back}`;
}

export function AcknowledgeButton({ alarm }: { alarm: AlarmOut }) {
  const queryClient = useQueryClient();
  const acknowledge = useMutation({
    mutationFn: () => unwrap(acknowledgeAlarm({ path: { alarm_id: alarm.id } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['alarms'] }),
  });
  if (alarm.status !== 'OPEN') return null;
  return (
    <>
      <Button type="button" busy={acknowledge.isPending} onClick={() => acknowledge.mutate()}>
        Preuzmi alarm
      </Button>
      {acknowledge.isError && <Notice kind="error">{errorText(acknowledge.error)}</Notice>}
    </>
  );
}

/** An alarm that somebody has to take care of. */
export function OpenAlarm({ alarm, now }: { alarm: AlarmOut; now: number }) {
  return (
    <article
      aria-label={`${ALARM_TYPE[alarm.type]}: ${alarm.pet_name}`}
      className={`bg-surface flex flex-wrap items-center gap-x-5 gap-y-4 rounded-2xl border-2 p-5 ${
        alarm.status === 'OPEN' ? 'border-danger' : 'border-border'
      }`}
    >
      <PetPicture url={alarm.photo?.thumb_url} large />
      <div className="min-w-64 flex-1">
        <h3 className="text-lg font-semibold">
          {alarm.pet_name}: {ALARM_TYPE[alarm.type].toLowerCase()}
        </h3>
        <p className="flex flex-wrap items-center gap-x-4">
          <AlarmBadge alarm={alarm} />
          <span className="font-medium tabular-nums">
            Traje {formatDuration(alarm.opened_at, now)}
          </span>
        </p>
        <p className="text-text-muted">{alarmText(alarm)}</p>
        <p>
          {alarm.owner_name}, <PhoneLink phone={alarm.owner_phone} />
          {alarm.acknowledged_by && (
            <span className="text-text-muted"> Preuzeo nalog: {alarm.acknowledged_by}</span>
          )}
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <AcknowledgeButton alarm={alarm} />
        <ButtonLink kind="secondary" to={`/alarmi/${alarm.id}`}>
          Otvori alarm
        </ButtonLink>
      </div>
    </article>
  );
}

/** For the live map, next to the data of one pet. */
export function OpenAlarms({ alarms }: { alarms: AlarmBrief[] }) {
  return alarms.map((alarm) => (
    <Notice key={alarm.id} kind="error">
      <p className="font-medium">{ALARM_TYPE[alarm.type]}</p>
      <p>
        {ALARM_STATUS[alarm.status]}, od {formatDateTime(alarm.opened_at)}
      </p>
      <Link to={`/alarmi/${alarm.id}`} className="underline">
        Otvori alarm
      </Link>
    </Notice>
  ));
}

const SHOWN = 5;

export function PetAlarms({ petId }: { petId: string }) {
  const { refetchInterval } = useAlarmChanges();
  const alarms = useQuery({
    queryKey: ['alarms', 'of', petId],
    queryFn: () => unwrap(listAlarms({ query: { pet_id: petId, limit: SHOWN } })),
    refetchInterval,
  });
  return (
    <Card title="Alarmi">
      <QueryView query={alarms}>
        {({ items, total }) => (
          <>
            {total === 0 && <p className="text-text-muted">Još nije bilo alarma.</p>}
            <ul className="flex flex-col gap-3">
              {items.map((alarm) => (
                <li key={alarm.id}>
                  <Link to={`/alarmi/${alarm.id}`} className="text-primary font-medium underline">
                    {ALARM_TYPE[alarm.type]}
                  </Link>
                  <p className="text-text-muted text-sm">
                    {formatDateTime(alarm.opened_at)},{' '}
                    {alarm.resolution
                      ? ALARM_RESOLUTION[alarm.resolution].toLowerCase()
                      : ALARM_STATUS[alarm.status].toLowerCase()}
                  </p>
                </li>
              ))}
            </ul>
            {total > SHOWN && (
              <p className="mt-3">
                Prikazano je poslednjih {SHOWN} od {total}.
              </p>
            )}
          </>
        )}
      </QueryView>
    </Card>
  );
}

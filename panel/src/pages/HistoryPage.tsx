import {
  getPerimeter,
  getPetDetails,
  listPositions,
  unwrap,
  type HistoryOut,
  type PerimeterOut,
  type PositionOut,
} from '@pet-tracker/api-client';
import {
  addDays,
  dayBounds,
  exactPoints,
  perimeterAreas,
  formatDate,
  formatDateTime,
  localToday,
  parseDate,
  plural,
  trackParts,
} from '@pet-tracker/domain';
import type { MapMarker } from '@pet-tracker/web-map';
import { useQuery } from '@tanstack/react-query';
import { MapPinOff, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useMe } from '../auth';
import { MapView } from '../components/MapView';
import { Page, QueryView } from '../components/Page';
import { Button, ButtonLink, EmptyState, Field, Notice, Select } from '../components/ui';

/** The period is in the address, as two dates: `?od=2026-05-30&do=2026-05-31`. */
export function HistoryPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const today = localToday();
  const from = params.get('od') ?? today;
  const to = params.get('do') ?? today;
  const setPeriod = (od: string, until: string) => setParams({ od, do: until }, { replace: true });

  const pet = useQuery({
    queryKey: ['pets', id],
    queryFn: () => unwrap(getPetDetails({ path: { pet_id: id } })),
  });
  const perimeter = useQuery({
    queryKey: ['perimeter', id],
    queryFn: () => unwrap(getPerimeter({ path: { pet_id: id } })),
  });
  const history = useQuery({
    queryKey: ['history', id, from, to],
    queryFn: () =>
      unwrap(
        listPositions({
          path: { pet_id: id },
          query: { from: dayBounds(from).from, to: dayBounds(to).to },
        }),
      ),
    // Every look at the history is recorded, so it is not repeated behind the user's back.
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const periods = [
    { label: 'Danas', from: today, to: today },
    { label: 'Juče', from: addDays(today, -1), to: addDays(today, -1) },
    { label: 'Poslednjih 7 dana', from: addDays(today, -6), to: today },
  ];
  return (
    <Page
      title={`Istorija kretanja${pet.data ? `: ${pet.data.name}` : ''}`}
      back={{ to: `/ljubimci/${id}`, label: pet.data?.name ?? 'Nazad' }}
      actions={
        me.data?.role === 'ADMIN' && (
          <ButtonLink kind="secondary" to={`/audit-log?vrsta=kretanje&ljubimac=${id}`}>
            Ko je gledao kretanje
          </ButtonLink>
        )
      }
    >
      <div className="flex flex-wrap items-end gap-3">
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">Period</legend>
          {periods.map((period) => {
            const active = period.from === from && period.to === to;
            return (
              <Button
                key={period.label}
                type="button"
                kind={active ? 'primary' : 'secondary'}
                aria-pressed={active}
                onClick={() => setPeriod(period.from, period.to)}
              >
                {period.label}
              </Button>
            );
          })}
        </fieldset>
        <DateRange key={`${from}${to}`} from={from} to={to} onChange={setPeriod} />
      </div>
      <QueryView query={history}>
        {(data) => (
          <Track key={`${id}${from}${to}`} history={data} perimeter={perimeter.data ?? null} />
        )}
      </QueryView>
    </Page>
  );
}

function DateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const [texts, setTexts] = useState({ from: formatDate(from), to: formatDate(to) });
  const [error, setError] = useState<string>();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const start = parseDate(texts.from);
        const end = parseDate(texts.to);
        if (!start || !end) return setError('Unesite oba datuma, na primer 31.05.2026.');
        if (end < start) return setError('Drugi datum mora da bude posle prvog.');
        if (addDays(start, 30) < end) return setError('Izaberite najviše 31 dan.');
        onChange(start, end);
      }}
    >
      {(['from', 'to'] as const).map((key) => (
        <div key={key} className="w-36">
          <Field
            label={key === 'from' ? 'Od' : 'Do'}
            autoComplete="off"
            value={texts[key]}
            onChange={(event) => setTexts({ ...texts, [key]: event.target.value })}
          />
        </div>
      ))}
      <Button kind="secondary">Prikaži</Button>
      {error && <Notice kind="error">{error}</Notice>}
    </form>
  );
}

const SPEEDS = [1, 4, 16];
/** Shows this many points in a second at the lowest speed. */
const STEPS_PER_SECOND = 4;

function Track({
  history,
  perimeter,
}: {
  history: HistoryOut;
  /** The one that is valid now. */
  perimeter: PerimeterOut | null;
}) {
  const points = useMemo(() => exactPoints(history.points), [history]);
  const track = useMemo(() => trackParts(points), [points]);
  const [index, setIndex] = useState(points.length - 1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () =>
        setIndex((old) => {
          if (old + 1 >= points.length) {
            setPlaying(false);
            return old;
          }
          return old + 1;
        }),
      1000 / (STEPS_PER_SECOND * speed),
    );
    return () => clearInterval(timer);
  }, [playing, speed, points.length]);

  const point = points[index];
  const markers = useMemo<MapMarker[]>(
    () =>
      point
        ? [
            {
              id: 'point',
              kind: 'FRESH',
              lat: point.lat,
              lon: point.lon,
              label: `Ljubimac u ${formatDateTime(point.time)}`,
              selected: true,
            },
          ]
        : [],
    [point],
  );
  const content = useMemo(
    () => ({ markers, track, areas: perimeterAreas({ perimeter }) }),
    [markers, track, perimeter],
  );
  const rough = history.points.length - points.length;

  if (!point) {
    return (
      <div className="bg-surface border-border rounded-2xl border">
        <EmptyState icon={MapPinOff}>
          {rough > 0
            ? 'U ovom periodu postoje samo približne lokacije, pa trag ne može da se nacrta.'
            : 'U ovom periodu nema lokacija. Izaberite drugi period.'}
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <MapView
        label="Trag kretanja"
        className="border-border h-[32rem] rounded-2xl border"
        content={content}
        focus={points}
        focusKey="track"
      />
      <div className="bg-surface border-border flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border p-4">
        <Button
          type="button"
          onClick={() => {
            if (!playing && index + 1 >= points.length) setIndex(0);
            setPlaying(!playing);
          }}
        >
          {playing ? (
            <Pause aria-hidden className="size-5" />
          ) : (
            <Play aria-hidden className="size-5" />
          )}
          {playing ? 'Zaustavi' : 'Pusti kretanje'}
        </Button>
        <input
          type="range"
          aria-label="Trenutak"
          aria-valuetext={describe(point)}
          min={0}
          max={points.length - 1}
          value={index}
          onChange={(event) => {
            setPlaying(false);
            setIndex(Number(event.target.value));
          }}
          className="accent-primary h-11 min-w-48 flex-1"
        />
        <p className="min-w-64 font-medium tabular-nums">{describe(point)}</p>
        <div className="w-28">
          <Select
            label="Brzina"
            value={speed}
            onChange={(event) => setSpeed(Number(event.target.value))}
          >
            {SPEEDS.map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </Select>
        </div>
      </div>
      <p className="text-text-muted">
        {plural(points.length, 'lokacija', 'lokacije', 'lokacija')}, od{' '}
        {formatDateTime(points[0]?.time ?? '')} do {formatDateTime(points.at(-1)?.time ?? '')}
        {track.length > 1 && '. Gde je linija prekinuta, ogrlica se nije javljala'}
        {rough > 0 &&
          `. Van traga: ${plural(rough, 'približna lokacija', 'približne lokacije', 'približnih lokacija')}`}
        {history.total > history.points.length &&
          `. Period je dug, pa je prikazan deo od ukupno ${history.total}`}
        .
      </p>
    </div>
  );
}

function describe({ time, speed_kmh }: PositionOut): string {
  const speed = speed_kmh === null ? '' : `, ${String(speed_kmh).replace('.', ',')} km/h`;
  return formatDateTime(time) + speed;
}

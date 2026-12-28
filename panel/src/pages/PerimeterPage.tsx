import {
  errorText,
  fieldErrors,
  getPerimeter,
  getPetDetails,
  listPositions,
  setPerimeter,
  unwrap,
  type PerimeterOut,
  type PetOut,
} from '@pet-tracker/api-client';
import {
  addDays,
  clickMap,
  dayBounds,
  drawingOf,
  exactPoints,
  handles,
  isSmall,
  localToday,
  MIN_RADIUS_M,
  missing,
  moveHandle,
  parsePoint,
  plural,
  radiusOf,
  removeCorner,
  SAFE_RADIUS_M,
  toPerimeter,
  trackParts,
  type Drawing,
} from '@pet-tracker/domain';
import { NOVI_SAD, type LatLon, type MapArea, type MapMarker } from '@pet-tracker/web-map';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { MapView, useStable } from '../components/MapView';
import { QueryView } from '../components/Page';
import { Button, ButtonLink, Field, Notice } from '../components/ui';

export function PerimeterPage() {
  const { id = '' } = useParams();
  const pet = useQuery({
    queryKey: ['pets', id],
    queryFn: () => unwrap(getPetDetails({ path: { pet_id: id } })),
  });
  const perimeter = useQuery({
    queryKey: ['perimeter', id],
    queryFn: () => unwrap(getPerimeter({ path: { pet_id: id } })),
    // The drawing starts from the last version, and then does not change under the hand.
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  return (
    <QueryView query={pet}>
      {(data) => (
        <QueryView query={perimeter}>
          {(current) => (
            <Editor key={`${id}${current?.id ?? ''}`} pet={data} perimeter={current ?? null} />
          )}
        </QueryView>
      )}
    </QueryView>
  );
}

const coordinates = ({ lat, lon }: LatLon) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;

function Editor({ pet, perimeter }: { pet: PetOut; perimeter: PerimeterOut | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [drawing, setDrawing] = useState<Drawing>(() => drawingOf(perimeter));
  const [past, setPast] = useState<Drawing[]>([]);
  // Shown while a corner is dragged. One drag is one step for undoing.
  const [preview, setPreview] = useState<Drawing | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState(perimeter?.name ?? 'Kod kuće');
  const [buffer, setBuffer] = useState(
    perimeter ? String(perimeter.buffer_m).replace('.', ',') : '',
  );
  const [centerText, setCenterText] = useState<string | null>(null);
  const [showTrack, setShowTrack] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);

  const change = (next: Drawing) => {
    if (next === drawing) return;
    setPast([...past, drawing]);
    setDrawing(next);
    setProblem(null);
    setCenterText(null);
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setDrawing(last);
    setSelected(null);
    setCenterText(null);
  };

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        setPerimeter({
          path: { pet_id: pet.id },
          body: toPerimeter(drawing, { name, buffer }),
        }),
      ),
    onSuccess: async (saved) => {
      queryClient.setQueryData(['perimeter', pet.id], saved);
      await navigate(`/ljubimci/${pet.id}`);
    },
  });
  const errors = fieldErrors(save.error);

  const today = localToday();
  const from = addDays(today, -6);
  const history = useQuery({
    queryKey: ['history', pet.id, from, today],
    queryFn: () =>
      unwrap(
        listPositions({
          path: { pet_id: pet.id },
          query: { from: dayBounds(from).from, to: dayBounds(today).to },
        }),
      ),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const track = useMemo(
    () => (history.data ? trackParts(exactPoints(history.data.points)) : []),
    [history.data],
  );

  const isCircle = drawing.shape === 'CIRCLE';
  const visible = preview ?? drawing;
  const home = pet.residence_location;
  const markers: MapMarker[] = handles(drawing).map((handle) => ({
    ...handle,
    draggable: true,
    selected: handle.id === selected,
  }));
  if (home) markers.unshift({ ...home, id: 'home', kind: 'HOME', label: 'Mesto boravka' });
  const content = useStable({
    markers,
    areas: areasOf(visible),
    track: showTrack ? track.map((part) => part.map(({ lat, lon }) => ({ lat, lon }))) : [],
  });
  // Only at the start: a map that moves during drawing would be in the way.
  const start = handles(drawing);
  const focus: LatLon[] =
    start.length > 0
      ? [...start, ...(isCircle && drawing.center ? around(drawing.center, radiusOf(drawing)) : [])]
      : [home ?? NOVI_SAD];

  return (
    <div className="grid h-full min-h-[40rem] grid-cols-[24rem_minmax(0,1fr)]">
      <form
        noValidate
        className="border-border flex min-h-0 flex-col border-r"
        onSubmit={(event) => {
          event.preventDefault();
          const what = missing(drawing);
          setProblem(what);
          if (!what) save.mutate();
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
          <header className="flex flex-col gap-2">
            <Link
              to={`/ljubimci/${pet.id}`}
              className="text-primary flex w-fit items-center gap-1.5 font-medium"
            >
              <ArrowLeft aria-hidden className="size-4" />
              {pet.name}
            </Link>
            <h1 className="text-2xl font-semibold">Perimetar</h1>
            <p className="text-text-muted">
              {pet.residence_address
                ? `Mesto boravka: ${pet.residence_address}.`
                : 'Adresa boravka nije upisana.'}
              {!home && ' Nije označena na mapi.'}
            </p>
          </header>

          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="mb-1.5 font-medium">Oblik</legend>
            {(['CIRCLE', 'POLYGON'] as const).map((shape) => (
              <Button
                key={shape}
                type="button"
                kind={drawing.shape === shape ? 'primary' : 'secondary'}
                aria-pressed={drawing.shape === shape}
                onClick={() => {
                  setSelected(null);
                  if (drawing.shape !== shape) change({ ...drawing, shape });
                }}
              >
                {shape === 'CIRCLE' ? 'Krug' : 'Poligon'}
              </Button>
            ))}
          </fieldset>

          {isCircle ? (
            <>
              <p className="text-text-muted">
                Kliknite na mapu gde je centar. Tačke na krugu mogu da se prevlače.
              </p>
              <Field
                label="Centar"
                autoComplete="off"
                hint="Koordinate, na primer 45.2571, 19.8479."
                error={errors.center}
                value={centerText ?? (visible.center ? coordinates(visible.center) : '')}
                onChange={(event) => {
                  const place = parsePoint(event.target.value);
                  if (place) change({ ...drawing, center: place });
                  setCenterText(event.target.value);
                }}
              />
              <Field
                label="Poluprečnik (m)"
                inputMode="decimal"
                autoComplete="off"
                hint={`Najmanje ${MIN_RADIUS_M} m.`}
                error={errors.radius_m}
                warning={isSmall(visible) ? SMALL : undefined}
                value={visible.radius}
                onChange={(event) => change({ ...drawing, radius: event.target.value })}
              />
            </>
          ) : (
            <PolygonTools
              drawing={drawing}
              selected={selected}
              error={errors.points}
              onClose={() => change({ ...drawing, isClosed: true })}
              onRemove={(corner) => {
                change(removeCorner(drawing, corner));
                setSelected(null);
              }}
            />
          )}

          <div className="flex flex-wrap gap-3">
            <Button type="button" kind="secondary" disabled={past.length === 0} onClick={undo}>
              <Undo2 aria-hidden className="size-5" /> Poništi
            </Button>
            <Button
              type="button"
              kind="secondary"
              onClick={() => {
                setSelected(null);
                change({ ...drawing, center: null, points: [], isClosed: false });
              }}
            >
              <RotateCcw aria-hidden className="size-5" /> Nacrtaj ispočetka
            </Button>
          </div>

          <Field
            label="Naziv"
            autoComplete="off"
            error={errors.name}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Field
            label="Tolerancija (m)"
            inputMode="decimal"
            autoComplete="off"
            hint="GPS ponekad greši. Lokacija do ovoliko metara preko ivice se ne računa kao izlazak. Prazno znači uobičajeno, 15 m."
            error={errors.buffer_m}
            value={buffer}
            onChange={(event) => setBuffer(event.target.value)}
          />

          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              checked={showTrack}
              onChange={(event) => setShowTrack(event.target.checked)}
              className="accent-primary size-5"
            />
            Prikaži kretanje u poslednjih 7 dana
          </label>
          {history.isError && (
            <Notice kind="warning">Kretanje nije učitano. {errorText(history.error)}</Notice>
          )}
          {history.isSuccess && track.length === 0 && (
            <p className="text-text-muted">U poslednjih 7 dana nema lokacija.</p>
          )}
        </div>
        <div className="border-border bg-surface flex flex-col gap-3 border-t p-5">
          {(problem ?? save.error) !== null && (
            <Notice kind="error">{problem ?? errorText(save.error)}</Notice>
          )}
          <div className="flex gap-3">
            <Button busy={save.isPending}>Sačuvaj perimetar</Button>
            <ButtonLink kind="secondary" to={`/ljubimci/${pet.id}`}>
              Odustani
            </ButtonLink>
          </div>
        </div>
      </form>
      <MapView
        label={`Crtanje perimetra: ${pet.name}`}
        content={content}
        focus={focus}
        focusKey="start"
        onSelect={(id) => {
          if (id === 'home' || isCircle) return;
          if (id.startsWith('middle')) {
            const middle = markers.find((marker) => marker.id === id);
            if (!middle) return;
            const next = moveHandle(drawing, id, { lat: middle.lat, lon: middle.lon });
            change(next.drawing);
            setSelected(next.id);
          } else if (!drawing.isClosed && id === 'corner-0' && drawing.points.length >= 3) {
            change({ ...drawing, isClosed: true });
          } else if (drawing.isClosed) {
            setSelected(selected === id ? null : id);
          }
        }}
        onClick={(place) => change(clickMap(drawing, place, selected))}
        onDrag={(id, place, ended) => {
          const next = moveHandle(drawing, id, place);
          if (!ended) return setPreview(next.drawing);
          setPreview(null);
          change(next.drawing);
        }}
      />
    </div>
  );
}

const SMALL = `Perimetar manji od ${SAFE_RADIUS_M} m u poluprečniku često daje lažne alarme, jer GPS greši i do 15 m.`;

function PolygonTools({
  drawing,
  selected,
  error,
  onClose,
  onRemove,
}: {
  drawing: Drawing;
  selected: string | null;
  error?: string;
  onClose: () => void;
  onRemove: (corner: string) => void;
}) {
  const { points, isClosed } = drawing;
  return (
    <div className="flex flex-col gap-3">
      {isClosed ? (
        <p className="text-text-muted">
          Prevucite tačku da je pomerite, ili je kliknite, pa kliknite na novo mesto. Manja tačka na
          sredini ivice dodaje novu.
        </p>
      ) : (
        <p className="text-text-muted">
          Kliknite na mapu za svaku tačku, redom oko prostora. Klik na prvu tačku zatvara oblik.
        </p>
      )}
      <p role="status" className="font-medium">
        {plural(points.length, 'tačka', 'tačke', 'tačaka')}
        {selected && `, izabrana je tačka ${Number(selected.split('-')[1]) + 1}`}
      </p>
      {isSmall(drawing) && <Notice kind="warning">{SMALL}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        {!isClosed && (
          <Button type="button" kind="secondary" disabled={points.length < 3} onClick={onClose}>
            Zatvori oblik
          </Button>
        )}
        {selected && points.length > 3 && (
          <Button type="button" kind="danger" onClick={() => onRemove(selected)}>
            <Trash2 aria-hidden className="size-5" /> Obriši tačku
          </Button>
        )}
      </div>
    </div>
  );
}

function areasOf(drawing: Drawing): MapArea[] {
  if (drawing.shape === 'CIRCLE') {
    const radiusM = radiusOf(drawing);
    return drawing.center && radiusM ? [{ center: drawing.center, radiusM }] : [];
  }
  if (drawing.points.length < 2) return [];
  return [{ points: drawing.points, isOpen: !drawing.isClosed }];
}

/** The box around a circle, so that the whole circle is visible. */
function around({ lat, lon }: LatLon, radius: number | null): LatLon[] {
  const north = (radius ?? 0) / 111_320;
  const east = north / Math.cos((lat * Math.PI) / 180);
  return [
    { lat: lat - north, lon: lon - east },
    { lat: lat + north, lon: lon + east },
  ];
}

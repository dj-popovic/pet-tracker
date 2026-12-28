import { errorText, type LivePetOut } from '@pet-tracker/api-client';
import {
  matchesPet,
  perimeterAreas,
  petMarkers,
  TRACKING,
  trackingState,
  type LiveState,
  type TrackingState,
} from '@pet-tracker/domain';
import { NOVI_SAD, type MapMarker } from '@pet-tracker/web-map';
import { ArrowLeft, Maximize, PawPrint, Search } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { PhoneLink } from '../components/Details';
import { MapView, useStable } from '../components/MapView';
import { PetPicture } from '../components/PetPicture';
import { OpenAlarms } from '../components/Alarms';
import { LocateButton, TrackingBadge, TrackingDetails } from '../components/Tracking';
import { Button, ButtonLink, EmptyState, Loading, Notice } from '../components/ui';
import { liveFeed, useLive } from '../live';

const STATES = Object.keys(TRACKING) as TrackingState[];

export function LiveMapPage() {
  const live = useLive();
  const { pets, now } = live;
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [state, setState] = useState<TrackingState | null>(null);
  // Changes when the user asks for all the pets. Null: the map stays where it is.
  const [overview, setOverview] = useState<number | null>(0);
  const selectedId = params.get('ljubimac');
  const select = (id: string | null) => setParams(id ? { ljubimac: id } : {}, { replace: true });

  const known = useMemo(
    () => (pets ?? []).map((pet) => ({ pet, state: trackingState(pet, now) })),
    [pets, now],
  );
  const found = known.filter(({ pet }) => matchesPet(pet, search));
  const shown = found.filter((item) => !state || item.state === state);
  const selected = known.find(({ pet }) => pet.pet_id === selectedId)?.pet;
  const onMap =
    selected && !shown.some(({ pet }) => pet === selected) ? [...shown, { pet: selected }] : shown;
  const markers: MapMarker[] = onMap.flatMap(({ pet }) =>
    petMarkers(pet, now, pet.pet_id === selectedId),
  );
  if (selected?.residence) {
    markers.push({ ...selected.residence, id: 'home', kind: 'HOME', label: 'Mesto boravka' });
  }
  const focus = selected
    ? markers.filter(({ id }) => id.startsWith(selected.pet_id))
    : overview === null
      ? []
      : pets?.length === 0
        ? [NOVI_SAD]
        : markers;
  // A pet whose first place just came is looked up then.
  const focusKey = `${selected?.pet_id ?? overview}-${focus.length > 0}`;

  return (
    <div className="grid h-full min-h-[36rem] grid-cols-[22rem_minmax(0,1fr)]">
      <div className="border-border flex min-h-0 flex-col border-r">
        <div className="flex flex-col gap-4 p-5 pb-4">
          <h1 className="text-2xl font-semibold">Mapa uživo</h1>
          <div className="relative">
            <Search
              aria-hidden
              className="text-text-muted pointer-events-none absolute top-3 left-3 size-5"
            />
            <input
              type="search"
              aria-label="Ime, vlasnik, telefon, IMEI ili broj čipa"
              placeholder="Ime, vlasnik, telefon, IMEI, čip"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="border-control-border bg-surface placeholder:text-text-muted h-11 w-full rounded-lg border pr-3 pl-10"
            />
          </div>
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">Prikaži po stanju</legend>
            <Chip active={state === null} onClick={() => setState(null)}>
              Svi ({found.length})
            </Chip>
            {STATES.map((key) => {
              const count = found.filter((item) => item.state === key).length;
              return (
                (count > 0 || state === key) && (
                  <Chip key={key} active={state === key} onClick={() => setState(key)}>
                    {TRACKING[key]} ({count})
                  </Chip>
                )
              );
            })}
          </fieldset>
        </div>
        <div className="border-border min-h-0 flex-1 overflow-y-auto border-t">
          {selected ? (
            <Selected
              pet={selected}
              now={now}
              onClose={() => {
                setOverview(null);
                select(null);
              }}
            />
          ) : (
            <PetList live={live} now={now} shown={shown} onSelect={select} />
          )}
        </div>
      </div>
      <MapView
        label="Mapa sa ljubimcima"
        content={useStable({
          markers,
          areas: selected ? perimeterAreas(selected) : [],
          cluster: true,
        })}
        focus={focus}
        focusKey={focusKey}
        onSelect={(id) => {
          const pet = known.find((item) => id.startsWith(item.pet.pet_id))?.pet;
          if (pet) select(pet.pet_id);
        }}
      >
        {pets && !live.connected && (
          <div className="absolute inset-x-0 top-4 mx-auto w-fit max-w-md">
            <Notice kind="warning">
              Veza uživo je prekinuta. Lokacije se osvežavaju na 10 sekundi.
            </Notice>
          </div>
        )}
        <div className="absolute right-4 bottom-8">
          <Button
            type="button"
            kind="secondary"
            onClick={() => {
              select(null);
              setOverview((overview ?? 0) + 1);
            }}
          >
            <Maximize aria-hidden className="size-5" /> Prikaži sve
          </Button>
        </div>
      </MapView>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="border-control-border bg-surface aria-pressed:bg-primary aria-pressed:text-on-primary aria-pressed:border-primary min-h-11 rounded-full border px-3.5 font-medium"
    >
      {children}
    </button>
  );
}

function PetList({
  live: { pets, error },
  now,
  shown,
  onSelect,
}: {
  live: LiveState;
  now: number;
  shown: { pet: LivePetOut; state: TrackingState }[];
  onSelect: (id: string) => void;
}) {
  if (!pets) {
    if (!error) return <Loading />;
    return (
      <div className="flex flex-col gap-4 p-5">
        <Notice kind="error">{errorText(error)}</Notice>
        <Button type="button" onClick={() => void liveFeed.refresh()}>
          Pokušaj ponovo
        </Button>
      </div>
    );
  }
  if (pets.length === 0) {
    return (
      <EmptyState icon={PawPrint}>
        Nijedan ljubimac trenutno ne nosi uređaj. Zaduženje se upisuje na strani ljubimca.
      </EmptyState>
    );
  }
  if (shown.length === 0) {
    return <EmptyState icon={Search}>Nijedan ljubimac ne odgovara pretrazi i filteru.</EmptyState>;
  }
  return (
    <ul>
      {shown.map(({ pet }) => (
        <li key={pet.pet_id} className="border-border border-b">
          <button
            type="button"
            onClick={() => onSelect(pet.pet_id)}
            className="hover:bg-surface flex w-full items-center gap-3 px-5 py-3 text-left"
          >
            <PetPicture url={pet.photo?.thumb_url} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{pet.name}</span>
              <span className="text-text-muted block truncate text-sm">{pet.owner_name}</span>
            </span>
            <span className="text-sm">
              <TrackingBadge pet={pet} now={now} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Selected({ pet, now, onClose }: { pet: LivePetOut; now: number; onClose: () => void }) {
  return (
    <div className="flex flex-col gap-4 p-5">
      <div>
        <Button type="button" kind="secondary" onClick={onClose}>
          <ArrowLeft aria-hidden className="size-5" /> Lista ljubimaca
        </Button>
      </div>
      <div className="flex items-center gap-3">
        <PetPicture url={pet.photo?.thumb_url} large />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">{pet.name}</h2>
          <TrackingBadge pet={pet} now={now} />
        </div>
      </div>
      <OpenAlarms alarms={pet.alarms} />
      <TrackingDetails pet={pet} now={now} />
      <p>
        {pet.owner_name}, <PhoneLink phone={pet.owner_phone} />
      </p>
      <div className="flex flex-wrap gap-3">
        {pet.status === 'LOST' && (
          <ButtonLink to={`/ljubimci/${pet.pet_id}/nestanak`}>Otvori potragu</ButtonLink>
        )}
        <ButtonLink
          kind={pet.status === 'LOST' ? 'secondary' : 'primary'}
          to={`/ljubimci/${pet.pet_id}`}
        >
          Otvori ljubimca
        </ButtonLink>
        <ButtonLink kind="secondary" to={`/ljubimci/${pet.pet_id}/istorija`}>
          Istorija kretanja
        </ButtonLink>
        <LocateButton key={pet.pet_id} pet={pet} />
      </div>
    </div>
  );
}

import {
  closeLostReport,
  errorText,
  exportLostReport,
  getLostReport,
  listPositions,
  reportLost,
  unwrap,
  type LivePetOut,
  type LostReportOut,
  type PetOut,
  type PositionOut,
} from '@pet-tracker/api-client';
import {
  CLOSE_FORM,
  CLOSE_VALUES,
  closeBody,
  describePet,
  exactPoints,
  formatDateTime,
  LOST_FORM,
  LOST_KIND,
  lostBody,
  lostValues,
  perimeterAreas,
  petMarkers,
  PHOTO_KIND,
  searchFrom,
  trackParts,
  type FormValues,
} from '@pet-tracker/domain';
import type { MapMarker } from '@pet-tracker/web-map';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FileDown } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Details, PhoneLink } from '../components/Details';
import { MapView, useStable } from '../components/MapView';
import { Page, QueryView } from '../components/Page';
import { useRefreshPet } from '../components/PauseActions';
import { RecordForm } from '../components/RecordForm';
import { LocateButton, TrackingBadge, TrackingDetails } from '../components/Tracking';
import { Button, ButtonLink, Card, ConfirmDialog, Notice } from '../components/ui';
import { useLive } from '../live';
import { usePet } from './PetsPages';

/** The form for a report, and after it everything needed in the search. */
export function LostPage() {
  const { id = '' } = useParams();
  const pet = usePet(id);
  const { pets } = useLive();
  const live = pets?.find(({ pet_id }) => pet_id === id);
  const report = useQuery({
    // The owner may report it, or close it, while this page is open.
    queryKey: ['lost', id, live?.status],
    queryFn: () => unwrap(getLostReport({ path: { pet_id: id } })),
  });
  return (
    <QueryView query={pet}>
      {(data) => (
        <QueryView query={report}>
          {(open) =>
            open ? <Search pet={data} live={live} report={open} /> : <NewReport pet={data} />
          }
        </QueryView>
      )}
    </QueryView>
  );
}

function NewReport({ pet }: { pet: PetOut }) {
  const { now } = useLive();
  const refresh = useRefreshPet();
  const [asked, setAsked] = useState<FormValues | null>(null);
  const report = useMutation({
    mutationFn: async (values: FormValues) => {
      try {
        const body = lostBody(values, now);
        await unwrap(reportLost({ path: { pet_id: pet.id }, body }));
      } finally {
        setAsked(null);
      }
      await refresh();
    },
  });
  const back = `/ljubimci/${pet.id}`;
  return (
    <Page title={`Prijava nestanka: ${pet.name}`} back={{ to: back, label: pet.name }} narrow>
      <RecordForm
        form={LOST_FORM}
        initial={lostValues(now)}
        submitLabel="Prijavi nestanak"
        cancelTo={back}
        busy={report.isPending}
        error={report.error}
        onSubmit={setAsked}
      />
      {asked && (
        <ConfirmDialog
          title={`Prijaviti nestanak: ${pet.name}?`}
          confirm="Prijavi nestanak"
          busy={report.isPending}
          onConfirm={() => report.mutate(asked)}
          onClose={() => setAsked(null)}
        >
          Otvara se kritičan alarm, a pauza perimetra se prekida.
        </ConfirmDialog>
      )}
    </Page>
  );
}

function Search({
  pet,
  live,
  report,
}: {
  pet: PetOut;
  live: LivePetOut | undefined;
  report: LostReportOut;
}) {
  const navigate = useNavigate();
  const refresh = useRefreshPet();
  const { owner, vet_clinic: clinic } = pet;
  const close = useMutation({
    mutationFn: async (values: FormValues) => {
      await unwrap(closeLostReport({ path: { pet_id: pet.id }, body: closeBody(values) }));
      await navigate(`/ljubimci/${pet.id}`);
      await refresh();
    },
  });
  return (
    <Page
      title={`Potraga: ${pet.name}`}
      back={{ to: `/ljubimci/${pet.id}`, label: pet.name }}
      actions={<ExportButton pet={pet} />}
    >
      {pet.is_aggressive && (
        <Notice kind="error">
          <span className="font-medium">Može da ujede.</span>
        </Notice>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Way pet={pet} live={live} report={report} />
          {pet.photos.length > 0 && (
            <Card title="Slike">
              <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {pet.photos.map(({ id, url, kind }) => (
                  <li key={id}>
                    <a href={url} target="_blank" rel="noreferrer">
                      <img
                        src={url}
                        alt={`${pet.name}: ${kind ? PHOTO_KIND[kind].toLowerCase() : 'slika'}`}
                        className="aspect-square w-full rounded-lg object-cover"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {describePet(pet).map(({ title, rows }) => (
            <Card key={title} title={title}>
              <Details rows={rows.map(({ label, value }) => [label, value])} />
            </Card>
          ))}
        </div>
        <div className="flex flex-col gap-6">
          <Card title="Prijava">
            <Details
              stacked
              rows={[
                ['Šta se desilo', LOST_KIND[report.kind]],
                ['Prijavljeno', `${formatDateTime(report.reported_at)}, ${report.reported_by}`],
                ['Poslednji put viđen', report.last_seen_at && formatDateTime(report.last_seen_at)],
                ['Gde i kako', report.last_seen_note],
              ]}
            />
          </Card>
          <Card title="Kontakti">
            <Details
              stacked
              rows={[
                ['Broj mikročipa', pet.microchip_number ?? 'Nema mikročip'],
                ['Vlasnik', `${owner.first_name} ${owner.last_name}`],
                ['Telefon vlasnika', <PhoneLink key="owner" phone={owner.phone} />],
                ['Veterinarska stanica', clinic?.name],
                [
                  'Telefon stanice',
                  clinic?.phone && <PhoneLink key="clinic" phone={clinic.phone} />,
                ],
              ]}
            />
          </Card>
          <RecordForm
            form={CLOSE_FORM}
            initial={CLOSE_VALUES}
            submitLabel="Zatvori prijavu"
            busy={close.isPending}
            error={close.error}
            onSubmit={(values) => close.mutate(values)}
          />
        </div>
      </div>
    </Page>
  );
}

/** Where the pet has been, which grows as new places arrive. */
function Way({
  pet,
  live,
  report,
}: {
  pet: PetOut;
  live: LivePetOut | undefined;
  report: LostReportOut;
}) {
  const { now } = useLive();
  const [from] = useState(() => searchFrom(report, now));
  const history = useQuery({
    queryKey: ['history', pet.id, 'search', from],
    queryFn: () =>
      unwrap(
        listPositions({
          path: { pet_id: pet.id },
          query: { from, to: new Date(now).toISOString() },
        }),
      ),
    // Every look at the history is recorded. What comes later arrives live.
    staleTime: Infinity,
  });
  const [added, setAdded] = useState<PositionOut[]>([]);
  const position = live?.position;
  if (position && added.at(-1)?.time !== position.time) setAdded([...added, position]);

  const known = exactPoints(history.data?.points ?? []);
  const end = Date.parse(known.at(-1)?.time ?? '') || 0;
  const points = [...known, ...added.filter(({ time }) => Date.parse(time) > end)];
  const markers: MapMarker[] = live ? petMarkers(live, now, true) : [];
  if (live?.residence) {
    markers.unshift({ ...live.residence, id: 'home', kind: 'HOME', label: 'Mesto boravka' });
  }
  const content = useStable({
    markers,
    areas: live ? perimeterAreas(live) : [],
    track: trackParts(points).map((part) => part.map(({ lat, lon }) => ({ lat, lon }))),
  });
  const focus = points.length > 0 ? points : markers;
  return (
    <Card title="Trag">
      <div className="flex flex-col gap-4">
        {live ? (
          <>
            <TrackingBadge pet={live} now={now} />
            <TrackingDetails pet={live} now={now} />
          </>
        ) : (
          <p className="text-text-muted">Ljubimac trenutno ne nosi ogrlicu.</p>
        )}
        {history.isError && <Notice kind="error">{errorText(history.error)}</Notice>}
        {focus.length > 0 && (
          <>
            <MapView
              label={`Trag: ${pet.name}`}
              className="border-border h-[28rem] rounded-lg border"
              content={content}
              focus={focus}
              focusKey={String(history.isSuccess)}
            />
            <p className="text-text-muted text-sm">Kretanje od {formatDateTime(from)} do sada.</p>
          </>
        )}
        <div className="flex flex-wrap gap-3">
          {live && <LocateButton pet={live} />}
          <ButtonLink kind="secondary" to={`/ljubimci/${pet.id}/istorija`}>
            Istorija kretanja
          </ButtonLink>
        </div>
      </div>
    </Card>
  );
}

function ExportButton({ pet }: { pet: PetOut }) {
  const save = useMutation({
    mutationFn: async () => {
      const file = await unwrap(
        exportLostReport({ path: { pet_id: pet.id }, parseAs: 'blob', cache: 'no-store' }),
      );
      const url = URL.createObjectURL(file as Blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Izveštaj ${pet.name}.pdf`;
      link.click();
      // Later, because the browser reads it only after the click.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  });
  return (
    <>
      <Button type="button" busy={save.isPending} onClick={() => save.mutate()}>
        <FileDown aria-hidden className="size-5" /> Izvezi izveštaj
      </Button>
      {save.isError && <Notice kind="error">{errorText(save.error)}</Notice>}
    </>
  );
}

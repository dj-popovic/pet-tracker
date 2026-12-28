import {
  createContract,
  getPerimeter,
  listContracts,
  listDevices,
  unwrap,
  updateContract,
  type ContractIn,
  type ContractOut,
  type PetOut,
} from '@pet-tracker/api-client';
import {
  COLLAR_TYPE,
  CONTRACT_FORM,
  CONTRACT_STATUS,
  formatDate,
  formatDateTime,
  formatMeters,
  localToday,
  plural,
  toBody,
  toPatch,
  toValues,
  type FormValues,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useMe } from '../auth';
import { useLive } from '../live';
import { Details } from './Details';
import { Page, QueryView } from './Page';
import { PauseActions } from './PauseActions';
import { RecordForm } from './RecordForm';
import { LocateButton, TrackingBadge, TrackingDetails } from './Tracking';
import { Badge, ButtonLink, Card, Notice } from './ui';

export function PetLocation({ petId }: { petId: string }) {
  const { pets, now } = useLive();
  const pet = pets?.find((item) => item.pet_id === petId);
  return (
    <Card title="Lokacija">
      <div className="flex flex-col gap-4">
        {pet && (
          <>
            <TrackingBadge pet={pet} now={now} />
            <TrackingDetails pet={pet} now={now} />
          </>
        )}
        {pets && !pet && <p className="text-text-muted">Praćenje nije uključeno.</p>}
        <div className="flex flex-wrap gap-3">
          {pet && (
            <ButtonLink kind="secondary" to={`/?ljubimac=${petId}`}>
              Prikaži na mapi
            </ButtonLink>
          )}
          <ButtonLink kind="secondary" to={`/ljubimci/${petId}/istorija`}>
            Istorija kretanja
          </ButtonLink>
          {pet && <LocateButton pet={pet} />}
        </div>
      </div>
    </Card>
  );
}

/** Whether it guards, the size, and a warning when there is none: such a pet has no alarms. */
export function PetPerimeter({ petId }: { petId: string }) {
  const perimeter = useQuery({
    queryKey: ['perimeter', petId],
    queryFn: () => unwrap(getPerimeter({ path: { pet_id: petId } })),
  });
  const live = useLive().pets?.find((item) => item.pet_id === petId);
  const link = `/ljubimci/${petId}/perimetar`;
  return (
    <Card title="Perimetar">
      <QueryView query={perimeter}>
        {(loaded) => {
          // The live data knows first that the owner has started a walk.
          const data = live ? live.perimeter : loaded;
          return data ? (
            <div className="flex flex-col gap-4">
              {live?.status !== 'LOST' && <PauseActions petId={petId} perimeter={data} />}
              <Details
                stacked
                rows={[
                  ['Naziv', data.name],
                  [
                    'Oblik',
                    data.radius_m
                      ? `Krug, poluprečnik ${formatMeters(data.radius_m)}`
                      : `Poligon, ${plural(data.points.length, 'tačka', 'tačke', 'tačaka')}`,
                  ],
                  ['Tolerancija', formatMeters(data.buffer_m)],
                  ['Nacrtan', formatDateTime(data.created_at)],
                ]}
              />
              <ButtonLink kind="secondary" to={link}>
                Izmeni perimetar
              </ButtonLink>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <Notice kind="warning">
                Perimetar nije nacrtan, pa nema alarma kada ljubimac izađe
                {live ? ', iako već nosi ogrlicu' : ''}.
              </Notice>
              <ButtonLink to={link}>Nacrtaj perimetar</ButtonLink>
            </div>
          );
        }}
      </QueryView>
    </Card>
  );
}

export function PetCollar({ pet }: { pet: PetOut }) {
  const isAdmin = useMe().data?.role === 'ADMIN';
  const devices = useQuery({
    queryKey: ['devices', 'of', pet.id],
    queryFn: () => unwrap(listDevices({ query: { pet_id: pet.id } })),
  });
  return (
    <Card title="Ogrlica">
      <QueryView query={devices}>
        {({ items: [device] }) =>
          device?.assignment ? (
            <div className="flex flex-col gap-4">
              <Details
                stacked
                rows={[
                  ['Uređaj', `${device.model}, IMEI ${device.imei}`],
                  [
                    'Ogrlica',
                    device.assignment.collar &&
                      `${device.assignment.collar.inventory_code}, ${COLLAR_TYPE[device.assignment.collar.type]}`,
                  ],
                  ['Zadužena', formatDateTime(device.assignment.assigned_at)],
                ]}
              />
              <ButtonLink kind="secondary" to={`/oprema/uredjaji/${device.id}`}>
                {isAdmin ? 'Uređaj i povraćaj' : 'Otvori uređaj'}
              </ButtonLink>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-text-muted">Ljubimac trenutno ne nosi uređaj.</p>
              {isAdmin ? (
                <ButtonLink to={`/oprema/zaduzenje?ljubimac=${pet.id}`}>Zaduži ogrlicu</ButtonLink>
              ) : (
                <p className="text-text-muted">Zaduženje upisuje administrator.</p>
              )}
            </div>
          )
        }
      </QueryView>
    </Card>
  );
}

const TONE = { ACTIVE: 'success', SUSPENDED: 'warning', ENDED: 'neutral' } as const;

function useContracts(petId: string) {
  return useQuery({
    queryKey: ['contracts', petId],
    queryFn: () => unwrap(listContracts({ path: { pet_id: petId } })),
  });
}

export function PetContracts({ petId }: { petId: string }) {
  const contracts = useContracts(petId);
  return (
    <Card title="Ugovor">
      <QueryView query={contracts}>
        {({ items }) => (
          <div className="flex flex-col gap-4">
            {items.map((contract) => (
              <div key={contract.id} className="flex flex-col gap-1">
                <Badge tone={TONE[contract.status]}>{CONTRACT_STATUS[contract.status]}</Badge>
                <p>
                  {formatDate(contract.starts_on)}{' '}
                  {contract.ends_on ? `– ${formatDate(contract.ends_on)}` : '(bez roka)'}
                </p>
                <p className="text-text-muted text-sm">
                  {contract.terms_accepted_at
                    ? `Uslovi prihvaćeni ${formatDateTime(contract.terms_accepted_at)}`
                    : 'Vlasnik još nije prihvatio uslove. Prihvata ih uz pozivnicu.'}
                </p>
                <ButtonLink
                  kind="secondary"
                  to={`/ljubimci/${petId}/ugovori/${contract.id}`}
                  aria-label={`Izmeni ugovor od ${formatDate(contract.starts_on)}`}
                >
                  Izmeni ugovor
                </ButtonLink>
              </div>
            ))}
            {items.every(({ status }) => status === 'ENDED') && (
              <>
                {items.length === 0 && <p className="text-text-muted">Još nema ugovora.</p>}
                <ButtonLink kind="secondary" to={`/ljubimci/${petId}/ugovori/novi`}>
                  <Plus aria-hidden className="size-5" /> Dodaj ugovor
                </ButtonLink>
              </>
            )}
          </div>
        )}
      </QueryView>
    </Card>
  );
}

export function ContractPage() {
  const { id = '', contractId = '' } = useParams();
  const contracts = useContracts(id);
  const isNew = contractId === 'novi';
  return (
    <Page
      title={isNew ? 'Novi ugovor' : 'Izmena ugovora'}
      back={{ to: `/ljubimci/${id}`, label: 'Nazad' }}
      narrow
    >
      {isNew ? (
        <ContractForm petId={id} contract={null} />
      ) : (
        <QueryView query={contracts}>
          {({ items }) => {
            const contract = items.find((item) => item.id === contractId);
            return contract ? (
              <ContractForm petId={id} contract={contract} />
            ) : (
              <Notice kind="error">Ovaj ugovor više ne postoji.</Notice>
            );
          }}
        </QueryView>
      )}
    </Page>
  );
}

function ContractForm({ petId, contract }: { petId: string; contract: ContractOut | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const initial = toValues(
    CONTRACT_FORM,
    contract ?? { status: 'ACTIVE', starts_on: localToday() },
  );
  const save = useMutation({
    mutationFn: (values: FormValues) =>
      contract
        ? unwrap(
            updateContract({
              path: { pet_id: petId, contract_id: contract.id },
              body: toPatch(CONTRACT_FORM, initial, values),
            }),
          )
        : unwrap(
            createContract({
              path: { pet_id: petId },
              body: toBody(CONTRACT_FORM, values) as ContractIn,
            }),
          ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contracts', petId] });
      await navigate(`/ljubimci/${petId}`);
    },
  });
  return (
    <RecordForm
      form={CONTRACT_FORM}
      initial={initial}
      submitLabel="Sačuvaj ugovor"
      cancelTo={`/ljubimci/${petId}`}
      busy={save.isPending}
      error={save.error}
      onSubmit={(values) => save.mutate(values)}
    />
  );
}

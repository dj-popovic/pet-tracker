import {
  closeDataRequest,
  downloadDataExport,
  erasePersonalData,
  errorText,
  listDataRequests,
  unwrap,
  type DataRequestDetailsOut,
} from '@pet-tracker/api-client';
import {
  addDays,
  DATA_REQUEST_DAYS,
  DATA_REQUEST_KIND,
  DATA_REQUEST_STATUS,
  formatDate,
  formatDateTime,
  localToday,
  plural,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, FolderCheck } from 'lucide-react';
import { useState } from 'react';
import { saveFile } from '../save';
import { Details } from './Details';
import { QueryView } from './Page';
import { Badge, Button, ButtonLink, Card, ConfirmDialog, EmptyState, Notice } from './ui';

const KEY = ['data-requests'];

/** What owners asked about their personal data. The law gives a month for the answer. */
export function DataRequests() {
  const open = useQuery({
    queryKey: [...KEY, 'open'],
    queryFn: () => unwrap(listDataRequests({ query: { limit: 200 } })),
  });
  const closed = useQuery({
    queryKey: [...KEY, 'closed'],
    queryFn: () => unwrap(listDataRequests({ query: { closed: true, limit: 20 } })),
  });
  return (
    <>
      <QueryView query={open}>
        {({ items }) =>
          items.length === 0 ? (
            <Card>
              <EmptyState icon={FolderCheck}>
                Nema otvorenih zahteva za izvoz ili brisanje podataka.
              </EmptyState>
            </Card>
          ) : (
            items.map((request) => <Request key={request.id} request={request} />)
          )
        }
      </QueryView>
      <QueryView query={closed}>
        {({ items }) =>
          items.length > 0 && (
            <Card title="Poslednji zatvoreni">
              <ul className="flex flex-col gap-3">
                {items.map(({ id, kind, status, user, closed_at, closed_by }) => (
                  <li key={id}>
                    <p>
                      <span className="font-medium">{DATA_REQUEST_KIND[kind]}</span>
                      {': '}
                      {user ? `${user.first_name} ${user.last_name}` : 'obrisan vlasnik'}
                    </p>
                    <p className="text-text-muted text-sm">
                      {DATA_REQUEST_STATUS[status]} {closed_at && formatDateTime(closed_at)}
                      {closed_by && `, ${closed_by.first_name} ${closed_by.last_name}`}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )
        }
      </QueryView>
    </>
  );
}

function Request({ request }: { request: DataRequestDetailsOut }) {
  const { id, kind, user, owner_id: ownerId, pets, pets_with_device: worn } = request;
  const [isErasing, setIsErasing] = useState(false);
  const queryClient = useQueryClient();
  const path = { request_id: id };
  // After a deletion nothing of that owner may stay on the screen either.
  const onSuccess = () => queryClient.invalidateQueries();
  const download = useMutation({
    mutationFn: async () => {
      const file = await unwrap(downloadDataExport({ path, parseAs: 'blob', cache: 'no-store' }));
      saveFile(file as Blob, `Podaci ${user?.first_name} ${user?.last_name}.zip`);
    },
  });
  const close = useMutation({
    mutationFn: (status: 'DONE' | 'CANCELLED') =>
      unwrap(closeDataRequest({ path, body: { status } })),
    onSuccess,
  });
  const erase = useMutation({ mutationFn: () => unwrap(erasePersonalData({ path })), onSuccess });
  if (!user) return null;

  const name = `${user.first_name} ${user.last_name}`;
  const deadline = addDays(localToday(new Date(request.created_at)), DATA_REQUEST_DAYS);
  const isLate = deadline < localToday();
  const error = download.error ?? close.error;
  return (
    <Card title={`${DATA_REQUEST_KIND[kind]}: ${name}`}>
      <Details
        rows={[
          ['Zatraženo', formatDateTime(request.created_at)],
          [
            'Rok za odgovor',
            <Badge key="deadline" tone={isLate ? 'danger' : 'neutral'}>
              {isLate ? `Istekao ${formatDate(deadline)}` : formatDate(deadline)}
            </Badge>,
          ],
          ['Email', user.email],
          ['Telefon', user.phone],
          ['Ljubimci', pets.join(', ') || 'Nema ih'],
          ['Sačuvano kretanje', plural(request.position_count, 'lokacija', 'lokacije', 'lokacija')],
        ]}
      />
      <div className="my-4 flex flex-col gap-3">
        {kind === 'EXPORT' ? (
          <p>
            Preuzmite podatke i pošaljite ih vlasniku na email iz naloga, pa zatvorite zahtev. Ne
            ostavljajte kopiju na računaru.
          </p>
        ) : worn.length > 0 ? (
          <Notice kind="warning">
            {worn.join(', ')} još nosi ogrlicu. Brisanje je moguće tek kada se upiše njen povraćaj.
          </Notice>
        ) : (
          <p>Pre brisanja proverite pozivom da zahtev zaista dolazi od vlasnika.</p>
        )}
        {error && <Notice kind="error">{errorText(error)}</Notice>}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          kind={kind === 'EXPORT' ? 'primary' : 'secondary'}
          busy={download.isPending}
          onClick={() => download.mutate()}
        >
          <FileDown aria-hidden className="size-5" /> Preuzmi podatke
        </Button>
        {kind === 'EXPORT' ? (
          <Button
            type="button"
            kind="secondary"
            busy={close.isPending}
            onClick={() => close.mutate('DONE')}
          >
            Podaci su poslati
          </Button>
        ) : (
          <Button
            type="button"
            kind="danger"
            disabled={worn.length > 0}
            onClick={() => setIsErasing(true)}
          >
            Obriši podatke
          </Button>
        )}
        <Button
          type="button"
          kind="secondary"
          busy={close.isPending}
          onClick={() => close.mutate('CANCELLED')}
        >
          Vlasnik je odustao
        </Button>
        {ownerId && (
          <ButtonLink kind="secondary" to={`/vlasnici/${ownerId}`}>
            Otvori vlasnika
          </ButtonLink>
        )}
      </div>
      {isErasing && (
        <ConfirmDialog
          title={`Obrisati sve podatke: ${name}?`}
          confirm="Obriši zauvek"
          busy={erase.isPending}
          error={erase.isError ? errorText(erase.error) : undefined}
          onConfirm={() => erase.mutate()}
          onClose={() => setIsErasing(false)}
        >
          Brišu se nalog, ljubimci{pets.length > 0 && ` (${pets.join(', ')})`}, slike, kretanje,
          perimetri, alarmi, ugovori i prijave nestanka. Ovo ne može da se vrati.
        </ConfirmDialog>
      )}
    </Card>
  );
}

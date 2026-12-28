import {
  createUser,
  errorText,
  getUser,
  listUsers,
  resetUserTotp,
  unwrap,
  updateUser,
  type StaffIn,
  type UserDetailsOut,
} from '@pet-tracker/api-client';
import { ROLE, STAFF_FORM, toBody, toPatch, toValues, type FormValues } from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, UserCog } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMe } from '../auth';
import { AccountBadge, InvitationPanel } from '../components/Invitation';
import { RecordList } from '../components/List';
import { Page, QueryView } from '../components/Page';
import { RecordForm } from '../components/RecordForm';
import { Badge, Button, ButtonLink, Card, ConfirmDialog, Notice } from '../components/ui';

const LIST = { to: '/korisnici', label: 'Korisnici' };

export function UsersPage() {
  return (
    <Page
      title="Korisnici"
      actions={
        <ButtonLink to="/korisnici/novi">
          <Plus aria-hidden className="size-5" /> Dodaj zaposlenog
        </ButtonLink>
      }
    >
      <RecordList
        queryKey="users"
        load={(query) => unwrap(listUsers({ query }))}
        searchLabel="Ime, email ili telefon"
        icon={UserCog}
        empty="Nema korisnika."
        rowLink={({ id }) => `/korisnici/${id}`}
        columns={[
          { title: 'Ime i prezime', cell: (u) => `${u.first_name} ${u.last_name}` },
          { title: 'Uloga', cell: (u) => ROLE[u.role] },
          { title: 'Email', cell: (u) => u.email },
          { title: 'Telefon', cell: (u) => u.phone },
          { title: 'Nalog', cell: (u) => <AccountBadge {...u} /> },
        ]}
      />
    </Page>
  );
}

export function NewUserPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (values: FormValues) =>
      unwrap(createUser({ body: toBody(STAFF_FORM, values) as StaffIn })),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      await navigate(`/korisnici/${id}`);
    },
  });
  return (
    <Page title="Novi zaposleni" back={LIST} narrow>
      <RecordForm
        form={STAFF_FORM}
        initial={toValues(STAFF_FORM, null)}
        submitLabel="Sačuvaj korisnika"
        cancelTo="/korisnici"
        busy={create.isPending}
        error={create.error}
        onSubmit={(values) => create.mutate(values)}
      />
    </Page>
  );
}

export function UserPage() {
  const { id = '' } = useParams();
  const user = useQuery({
    queryKey: ['users', id],
    queryFn: () => unwrap(getUser({ path: { user_id: id } })),
  });
  return <QueryView query={user}>{(data) => <UserDetails key={data.id} user={data} />}</QueryView>;
}

function UserDetails({ user }: { user: UserDetailsOut }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const initial = toValues(STAFF_FORM, user);
  const options = {
    mutationFn: (body: object) => unwrap(updateUser({ path: { user_id: user.id }, body })),
    onSuccess: () => queryClient.invalidateQueries(),
  };
  const save = useMutation(options);
  const activate = useMutation(options);
  return (
    <Page title={`${user.first_name} ${user.last_name}`} back={LIST} narrow>
      <Card title="Nalog">
        <div className="flex flex-col items-start gap-4">
          <p>{ROLE[user.role]}</p>
          <InvitationPanel user={{ ...user, user_id: user.id }} />
          {activate.isError && <Notice kind="error">{errorText(activate.error)}</Notice>}
          {user.id !== me.data?.id && (
            <Button
              type="button"
              kind={user.is_active ? 'danger' : 'secondary'}
              busy={activate.isPending}
              onClick={() => activate.mutate({ is_active: !user.is_active })}
            >
              {user.is_active ? 'Deaktiviraj nalog' : 'Aktiviraj nalog'}
            </Button>
          )}
          {user.is_active && user.id !== me.data?.id && (
            <p className="text-text-muted text-sm">
              Deaktiviran korisnik se odmah odjavljuje sa svih uređaja. Podaci ostaju sačuvani.
            </p>
          )}
        </div>
      </Card>
      {user.role !== 'OWNER' && <TotpCard user={user} isMe={user.id === me.data?.id} />}
      {user.role === 'OWNER' ? (
        <Card>
          <p className="mb-4">Kontakt podaci vlasnika menjaju se na strani Vlasnici.</p>
          <ButtonLink kind="secondary" to={`/vlasnici?q=${encodeURIComponent(user.email)}`}>
            Pronađi vlasnika
          </ButtonLink>
        </Card>
      ) : (
        <>
          {save.isSuccess && <Notice kind="success">Izmene su sačuvane.</Notice>}
          <RecordForm
            form={STAFF_FORM}
            initial={initial}
            submitLabel="Sačuvaj izmene"
            cancelTo="/korisnici"
            busy={save.isPending}
            error={save.error}
            onSubmit={(values) => save.mutate(toPatch(STAFF_FORM, initial, values))}
          />
        </>
      )}
    </Page>
  );
}

function TotpCard({ user, isMe }: { user: UserDetailsOut; isMe: boolean }) {
  const [isAsking, setIsAsking] = useState(false);
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => unwrap(resetUserTotp({ path: { user_id: user.id } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setIsAsking(false);
    },
  });
  return (
    <Card title="Dvostruka prijava">
      <div className="flex flex-col items-start gap-4">
        <Badge tone={user.totp_enabled ? 'success' : 'warning'}>
          {user.totp_enabled ? 'Uključena' : 'Nije uključena'}
        </Badge>
        {remove.isSuccess && (
          <Notice kind="success">Dvostruka prijava je poništena. Korisnik je odjavljen.</Notice>
        )}
        {isMe ? (
          <ButtonLink kind="secondary" to="/nalog">
            Otvori moj nalog
          </ButtonLink>
        ) : (
          user.totp_enabled && (
            <>
              <p className="text-text-muted">
                Ako korisnik izgubi telefon sa kodovima, poništite je. Pre toga proverite pozivom da
                zahtev zaista dolazi od te osobe.
              </p>
              <Button type="button" kind="danger" onClick={() => setIsAsking(true)}>
                Poništi dvostruku prijavu
              </Button>
            </>
          )
        )}
      </div>
      {isAsking && (
        <ConfirmDialog
          title="Poništiti dvostruku prijavu?"
          confirm="Poništi"
          busy={remove.isPending}
          error={remove.isError ? errorText(remove.error) : undefined}
          onConfirm={() => remove.mutate()}
          onClose={() => setIsAsking(false)}
        >
          {user.first_name} {user.last_name} se odmah odjavljuje sa svih uređaja, a posle prijave
          ponovo podešava kodove.
        </ConfirmDialog>
      )}
    </Card>
  );
}

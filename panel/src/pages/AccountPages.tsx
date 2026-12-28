import { errorText } from '@pet-tracker/api-client';
import { ROLE } from '@pet-tracker/domain';
import { useLogout, useMe } from '../auth';
import { AuthCard } from '../components/AuthCard';
import { Details } from '../components/Details';
import { Page, QueryView } from '../components/Page';
import { TotpSetup } from '../components/TotpSetup';
import { Badge, Button, Card, Notice } from '../components/ui';

export function AccountPage() {
  return (
    <Page title="Moj nalog" narrow>
      <QueryView query={useMe()}>
        {(me) =>
          me && (
            <>
              <Card title="Podaci">
                <Details
                  rows={[
                    ['Ime i prezime', `${me.first_name} ${me.last_name}`],
                    ['Uloga', ROLE[me.role]],
                    ['Email', me.email],
                    ['Telefon', me.phone],
                  ]}
                />
                <p className="text-text-muted mt-4 text-sm">Podatke menja administrator.</p>
              </Card>
              <Card title="Dvostruka prijava">
                {me.totp_enabled ? (
                  <div className="flex flex-col items-start gap-3">
                    <Badge tone="success">Uključena</Badge>
                    <p>
                      Pri prijavi na panel i u aplikaciju unosite i kod sa telefona. Kada menjate
                      telefon, zamolite drugog administratora da je poništi, pa je podesite ponovo.
                    </p>
                  </div>
                ) : (
                  <div className="max-w-sm">
                    <TotpSetup />
                  </div>
                )}
              </Card>
            </>
          )
        }
      </QueryView>
    </Page>
  );
}

/** Shown instead of everything else until the second step is on. The server insists on it. */
export function TotpSetupPage() {
  const logout = useLogout();
  return (
    <AuthCard title="Dvostruka prijava">
      <Notice kind="warning">
        Obavezna je za sve zaposlene. Bez nje panel ne može da se koristi.
      </Notice>
      <TotpSetup />
      {logout.isError && <Notice kind="error">{errorText(logout.error)}</Notice>}
      <Button
        type="button"
        kind="secondary"
        busy={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Odjavi se
      </Button>
    </AuthCard>
  );
}

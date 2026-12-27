import { errorText } from '@pet-tracker/api-client';
import { Link, useLocation } from 'react-router';
import { useLogin } from '../auth';
import { AuthCard } from '../components/AuthCard';
import { Button, Field, Notice } from '../components/ui';

export function LoginPage() {
  const login = useLogin();
  const location = useLocation();
  const passwordChanged = (location.state as { passwordChanged?: boolean } | null)?.passwordChanged;

  return (
    <AuthCard title="Prijava na panel">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          login.mutate({
            email: String(form.get('email')),
            password: String(form.get('password')),
          });
        }}
      >
        {passwordChanged && !login.isError && (
          <Notice kind="success">Lozinka je sačuvana. Prijavite se novom lozinkom.</Notice>
        )}
        {login.isError && <Notice kind="error">{errorText(login.error)}</Notice>}
        <Field label="Email" name="email" type="email" autoComplete="username" required />
        <Field
          label="Lozinka"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <Button busy={login.isPending}>Prijavi se</Button>
      </form>
      <Link to="/zaboravljena-lozinka" className="text-primary text-center underline">
        Zaboravljena lozinka?
      </Link>
      <Link to="/pozivnica" className="text-primary text-center underline">
        Imam pozivnicu
      </Link>
    </AuthCard>
  );
}

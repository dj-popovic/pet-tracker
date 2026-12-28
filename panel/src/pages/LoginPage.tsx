import { ApiError, errorText } from '@pet-tracker/api-client';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useLogin } from '../auth';
import { AuthCard } from '../components/AuthCard';
import { CodeField } from '../components/TotpSetup';
import { Button, Field, Notice } from '../components/ui';

/** The code is asked for only after the right password, and only from those who turned it on. */
export function LoginPage() {
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const location = useLocation();
  const passwordChanged = (location.state as { passwordChanged?: boolean } | null)?.passwordChanged;

  const send = () =>
    login.mutate(
      { email, password, ...(code !== null && { totp_code: code }) },
      {
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'totp_required') setCode('');
        },
      },
    );
  const isAsking = login.error instanceof ApiError && login.error.code === 'totp_required';
  const error = login.isError && !isAsking && (
    <Notice kind="error">{errorText(login.error)}</Notice>
  );

  if (code !== null) {
    return (
      <AuthCard title="Potvrda prijave">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          {error}
          <CodeField value={code} onChange={setCode} />
          <Button busy={login.isPending}>Potvrdi</Button>
          <Button
            type="button"
            kind="secondary"
            onClick={() => {
              setCode(null);
              setPassword('');
              login.reset();
            }}
          >
            Nazad
          </Button>
        </form>
        <p className="text-text-muted text-sm">
          Nemate više taj telefon? Administrator može da vam poništi dvostruku prijavu.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Prijava na panel">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        {passwordChanged && !login.isError && (
          <Notice kind="success">Lozinka je sačuvana. Prijavite se novom lozinkom.</Notice>
        )}
        {error}
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <Field
          label="Lozinka"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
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

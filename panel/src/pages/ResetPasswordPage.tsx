import {
  ApiError,
  errorText,
  forgotPassword,
  resetPassword,
  unwrap,
} from '@pet-tracker/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AuthCard } from '../components/AuthCard';
import { Button, Field, Notice } from '../components/ui';

/** Two steps on one page: ask for a code, then enter it with the new password. */
export function ResetPasswordPage() {
  const [email, setEmail] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  return (
    <AuthCard title="Nova lozinka">
      {codeSent ? (
        <EnterCode email={email} onAskAgain={() => setCodeSent(false)} />
      ) : (
        <AskForCode email={email} onChange={setEmail} onSent={() => setCodeSent(true)} />
      )}
      <Link to="/prijava" className="text-primary text-center underline">
        Nazad na prijavu
      </Link>
    </AuthCard>
  );
}

type AskProps = { email: string; onChange: (email: string) => void; onSent: () => void };

function AskForCode({ email, onChange, onSent }: AskProps) {
  const send = useMutation({
    mutationFn: () => unwrap(forgotPassword({ body: { email } })),
    onSuccess: onSent,
  });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate();
      }}
    >
      {send.isError && <Notice kind="error">{errorText(send.error)}</Notice>}
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        hint="Na ovu adresu šaljemo kod za novu lozinku."
        value={email}
        onChange={(event) => onChange(event.target.value)}
        required
      />
      <Button busy={send.isPending}>Pošalji kod</Button>
    </form>
  );
}

function EnterCode({ email, onAskAgain }: { email: string; onAskAgain: () => void }) {
  const navigate = useNavigate();
  const change = useMutation({
    mutationFn: (body: { code: string; new_password: string }) =>
      unwrap(resetPassword({ body: { email, ...body } })),
    onSuccess: () => navigate('/prijava', { state: { passwordChanged: true } }),
  });
  const badCode = change.error instanceof ApiError && 'code' in change.error.fields;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        change.mutate({
          code: String(form.get('code')),
          new_password: String(form.get('new-password')),
        });
      }}
    >
      {change.isError ? (
        <Notice kind="error">{errorText(change.error)}</Notice>
      ) : (
        <p role="status">
          Ako nalog <strong className="break-all">{email}</strong> postoji, kod je poslat. Važi 30
          minuta.
        </p>
      )}
      <Field
        label="Kod iz poruke"
        name="code"
        autoComplete="one-time-code"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="XXXX-XXXX"
        error={badCode ? 'Kod ima 8 znakova.' : undefined}
        required
      />
      <Field
        label="Nova lozinka"
        name="new-password"
        type="password"
        autoComplete="new-password"
        minLength={10}
        maxLength={128}
        hint="Najmanje 10 znakova."
        required
      />
      <Button busy={change.isPending}>Sačuvaj lozinku</Button>
      <button type="button" onClick={onAskAgain} className="text-primary min-h-11 underline">
        Pošalji novi kod
      </button>
    </form>
  );
}

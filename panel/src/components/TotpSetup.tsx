import {
  ApiError,
  beginTotp,
  confirmTotp,
  errorText,
  fieldErrors,
  unwrap,
} from '@pet-tracker/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ME_KEY } from '../api';
import { Button, Field, Notice } from './ui';

export function CodeField({
  value,
  onChange,
}: {
  value: string;
  onChange: (code: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  // It takes the place of what was typed in before, so the keyboard continues here.
  useEffect(() => input.current?.focus(), []);
  return (
    <Field
      ref={input}
      label="Kod"
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      hint="Šest cifara iz aplikacije za prijavu na vašem telefonu."
      value={value}
      onChange={(event) => onChange(event.target.value)}
      required
    />
  );
}

/** Turns on the second step: the password, then the QR code and the first code from the phone. */
export function TotpSetup() {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const begin = useMutation({
    mutationFn: () => unwrap(beginTotp({ body: { password } })),
    onSuccess: () => setPassword(''),
  });
  const confirm = useMutation({
    mutationFn: () => unwrap(confirmTotp({ body: { code } })),
    onSuccess: (me) => queryClient.setQueryData(ME_KEY, me),
    // Somebody started again in another window, so this picture is worth nothing.
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'totp_not_started') begin.reset();
    },
  });

  if (!begin.data) {
    return (
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          begin.mutate();
        }}
      >
        <p>
          Uz lozinku ćete unositi i kod sa svog telefona. Pre početka instalirajte aplikaciju za
          kodove, na primer Google Authenticator ili Microsoft Authenticator.
        </p>
        {begin.isError && <Notice kind="error">{errorText(begin.error)}</Notice>}
        <Field
          label="Vaša lozinka"
          name="password"
          type="password"
          autoComplete="current-password"
          error={fieldErrors(begin.error).password}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <Button busy={begin.isPending}>Nastavi</Button>
      </form>
    );
  }
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        confirm.mutate();
      }}
    >
      <p>Skenirajte sliku aplikacijom za kodove, pa unesite kod koji pokaže.</p>
      {/* White in the dark theme too: phones do not read a dark QR code. */}
      <img
        src={begin.data.qr_code}
        alt="QR kod za aplikaciju za kodove"
        className="border-border mx-auto size-52 rounded-lg border bg-white p-2"
      />
      <p className="text-text-muted text-sm">
        Ne možete da skenirate? Unesite ovaj ključ ručno:{' '}
        <code className="text-text font-semibold break-all">
          {begin.data.secret.match(/.{1,4}/g)?.join(' ')}
        </code>
      </p>
      {confirm.isError && <Notice kind="error">{errorText(confirm.error)}</Notice>}
      <CodeField value={code} onChange={setCode} />
      <Button busy={confirm.isPending}>Uključi dvostruku prijavu</Button>
    </form>
  );
}

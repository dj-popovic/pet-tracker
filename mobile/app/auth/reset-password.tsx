import { errorText, forgotPassword, resetPassword, unwrap } from '@pet-tracker/api-client';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { KeyRound } from 'lucide-react-native';
import { useState } from 'react';
import { Button, Field, FormScreen, Notice, Txt } from '@/ui/components';

/** Two steps on one screen: ask for a code, then enter it with the new password. */
export default function ResetPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const send = useMutation({
    mutationFn: () => unwrap(forgotPassword({ body: { email: email.trim() } })),
  });
  const change = useMutation({
    mutationFn: () =>
      unwrap(resetPassword({ body: { email: email.trim(), code, new_password: password } })),
    onSuccess: () => router.dismissTo('/auth/login?passwordChanged=1'),
  });
  const error = change.error ?? send.error;

  return (
    <FormScreen icon={KeyRound} title="Nova lozinka">
      {error && <Notice kind="error">{errorText(error)}</Notice>}
      {send.isSuccess ? (
        <>
          <Txt>Ako nalog {email.trim()} postoji, kod je poslat. Važi 30 minuta.</Txt>
          <Field
            label="Kod iz poruke"
            value={code}
            onChangeText={setCode}
            autoCapitalize="characters"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            placeholder="XXXX-XXXX"
          />
          <Field
            label="Nova lozinka"
            hint="Najmanje 10 znakova."
            password
            value={password}
            onChangeText={setPassword}
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <Button label="Sačuvaj lozinku" busy={change.isPending} onPress={() => change.mutate()} />
          <Button
            kind="link"
            label="Pošalji novi kod"
            onPress={() => {
              change.reset();
              send.reset();
            }}
          />
        </>
      ) : (
        <>
          <Field
            label="Email"
            hint="Na ovu adresu šaljemo kod za novu lozinku."
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="username"
          />
          <Button label="Pošalji kod" busy={send.isPending} onPress={() => send.mutate()} />
        </>
      )}
      <Button kind="link" label="Nazad na prijavu" onPress={() => router.back()} />
    </FormScreen>
  );
}

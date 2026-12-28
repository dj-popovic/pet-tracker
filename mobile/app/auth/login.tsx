import { ApiError, errorText } from '@pet-tracker/api-client';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { PawPrint, ShieldCheck } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import type { TextInput } from 'react-native';
import { session, useSession } from '@/session';
import { Button, Field, FormScreen, Notice } from '@/ui/components';

/** The code is asked for only after the right password, and only from the staff. */
export default function LoginScreen() {
  const router = useRouter();
  const state = useSession();
  const { passwordChanged } = useLocalSearchParams<{ passwordChanged?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<string>();
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const codeInput = useRef<ComponentRef<typeof TextInput>>(null);
  const needsCode = code !== undefined;
  useEffect(() => {
    if (needsCode) codeInput.current?.focus();
  }, [needsCode]);
  const login = useMutation({
    mutationFn: () => session.login(email.trim(), password, code),
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'totp_required') setCode('');
    },
  });
  const expired = state.status === 'signedOut' && state.expired;

  if (needsCode) {
    const isAsking = login.error instanceof ApiError && login.error.code === 'totp_required';
    return (
      <FormScreen icon={ShieldCheck} title="Potvrda prijave">
        {login.isError && !isAsking && <Notice kind="error">{errorText(login.error)}</Notice>}
        <Field
          label="Kod"
          hint="Šest cifara iz aplikacije za prijavu."
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          ref={codeInput}
          onSubmitEditing={() => login.mutate()}
        />
        <Button label="Potvrdi" busy={login.isPending} onPress={() => login.mutate()} />
        <Button
          kind="link"
          label="Nazad"
          onPress={() => {
            setCode(undefined);
            setPassword('');
            login.reset();
          }}
        />
      </FormScreen>
    );
  }
  return (
    <FormScreen icon={PawPrint} title="Prijava">
      {login.isError ? (
        <Notice kind="error">{errorText(login.error)}</Notice>
      ) : passwordChanged ? (
        <Notice kind="success">Lozinka je promenjena. Prijavite se novom lozinkom.</Notice>
      ) : expired ? (
        <Notice kind="error">Prijava je istekla. Prijavite se ponovo.</Notice>
      ) : null}
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="username"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordInput.current?.focus()}
      />
      <Field
        ref={passwordInput}
        label="Lozinka"
        password
        value={password}
        onChangeText={setPassword}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => login.mutate()}
      />
      <Button
        testID="login"
        label="Prijavi se"
        busy={login.isPending}
        onPress={() => login.mutate()}
      />
      <Button
        kind="link"
        label="Zaboravljena lozinka?"
        onPress={() => router.push('/auth/reset-password')}
      />
      <Button kind="link" label="Imam pozivnicu" onPress={() => router.push('/auth/invitation')} />
    </FormScreen>
  );
}

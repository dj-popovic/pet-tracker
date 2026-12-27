import { acceptInvitation, errorText, fieldErrors, unwrap } from '@pet-tracker/api-client';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { MailOpen, Square, SquareCheck } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { session } from '@/session';
import { Button, Field, FormScreen, Notice, Txt } from '@/ui/components';
import { space, useColors } from '@/ui/theme';

/** First opening of the app: the email and the code from the invitation, and a new password. */
export default function InvitationScreen() {
  const router = useRouter();
  const colors = useColors();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [reminded, setReminded] = useState(false);
  const accept = useMutation({
    mutationFn: async () => {
      await unwrap(
        acceptInvitation({ body: { email: email.trim(), code, password, accept_terms: true } }),
      );
      // The invitation is used up. If the login fails, the login page takes over.
      await session.login(email.trim(), password).catch(() => {
        router.dismissTo('/auth/login?passwordChanged=1');
      });
    },
  });
  const errors = fieldErrors(accept.error);
  const Box = accepted ? SquareCheck : Square;

  return (
    <FormScreen icon={MailOpen} title="Imam pozivnicu">
      {accept.isError && <Notice kind="error">{errorText(accept.error)}</Notice>}
      {reminded && !accepted && (
        <Notice kind="error">Da biste nastavili, prihvatite uslove korišćenja.</Notice>
      )}
      <Field
        label="Email"
        hint="Adresa na koju je stigla pozivnica."
        error={errors.email}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="username"
      />
      <Field
        label="Kod iz pozivnice"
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
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: accepted }}
        onPress={() => setAccepted(!accepted)}
        style={styles.terms}
      >
        <Box size={28} color={accepted ? colors.primary : colors.textMuted} />
        <Txt style={styles.fill}>Prihvatam uslove korišćenja.</Txt>
      </Pressable>
      <Button
        testID="accept"
        label="Postavi lozinku"
        busy={accept.isPending}
        onPress={() => (accepted ? accept.mutate() : setReminded(true))}
      />
      <Button kind="link" label="Nazad na prijavu" onPress={() => router.back()} />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  terms: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  fill: { flex: 1 },
});

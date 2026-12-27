import { errorText } from '@pet-tracker/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ScrollView, StyleSheet, View } from 'react-native';
import { session, useSession } from '@/session';
import { Button, Notice, Txt } from './components';
import { space, useColors } from './theme';

/** The user's data and logout. The rest of the profile comes in later phases. */
export function AccountScreen() {
  const state = useSession();
  const colors = useColors();
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: () => session.logout(),
    // Nothing of this user may stay for the next one.
    onSuccess: () => queryClient.clear(),
  });
  if (state.status !== 'signedIn') return null;
  const { first_name, last_name, email, phone } = state.user;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.page}
      testID="account"
    >
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Txt variant="title">
          {first_name} {last_name}
        </Txt>
        <Txt>{email}</Txt>
        {phone && <Txt>{phone}</Txt>}
      </View>
      {logout.isError && <Notice kind="error">{errorText(logout.error)}</Notice>}
      <Button
        kind="link"
        label="Odjavi se"
        busy={logout.isPending}
        onPress={() => logout.mutate()}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.md, gap: space.md, width: '100%', maxWidth: 600, alignSelf: 'center' },
  card: { padding: space.md, gap: space.xs, borderWidth: 1, borderRadius: 16 },
});

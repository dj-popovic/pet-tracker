import {
  answerSimulatedCall,
  closeMessage,
  errorText,
  listMyMessages,
  type CallAnswerIn,
  type MessageOut,
} from '@pet-tracker/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'expo-router';
import { BellRing, PhoneIncoming, X } from 'lucide-react-native';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { liveFeed } from '@/live';
import { session } from '@/session';
import { Button, Notice, Txt } from './components';
import { space, useColors } from './theme';

const REFRESH_MS = 3000;

/**
 * Shows what the phone itself will show once push and calls are real: a notification over the
 * app and an incoming call. Nothing here comes from a paid service, and nothing arrives while
 * the app is closed.
 */
export function SimulatedMessages() {
  const path = usePathname();
  const messages = useQuery({
    queryKey: ['messages'],
    queryFn: () => session.request((options) => listMyMessages(options)),
    refetchInterval: REFRESH_MS,
  });
  const call = messages.data?.find(({ channel }) => channel === 'CALL');
  // The screen of an alarm already says what the message about it says.
  const push = messages.data?.find(
    ({ channel, alarm_id }) => channel === 'PUSH' && (!alarm_id || path !== `/alarm/${alarm_id}`),
  );
  if (call) return <IncomingCall key={call.id} call={call} />;
  return push ? <Push key={push.id} message={push} /> : null;
}

function useDone() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['messages'] }),
      queryClient.invalidateQueries({ queryKey: ['alarms'] }),
      liveFeed.refresh(),
    ]);
}

function Push({ message }: { message: MessageOut }) {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Older messages about the same alarm say nothing new.
  const isSame = ({ id, alarm_id, channel }: MessageOut) =>
    id === message.id || (channel === 'PUSH' && alarm_id !== null && alarm_id === message.alarm_id);
  const close = useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(
        ids.map((message_id) =>
          session.request((options) => closeMessage({ ...options, path: { message_id } })),
        ),
      ),
    // Gone at once: it is only a message, and the alarm itself stays on the screen.
    onMutate: () =>
      queryClient.setQueryData<MessageOut[]>(['messages'], (old) =>
        old?.filter((other) => !isSame(other)),
      ),
    onSettled: useDone(),
  });
  const closeAll = () => {
    const shown = queryClient.getQueryData<MessageOut[]>(['messages']) ?? [message];
    close.mutate(shown.filter(isSame).map(({ id }) => id));
  };
  const open = () => {
    closeAll();
    if (message.alarm_id) router.push(`/alarm/${message.alarm_id}`);
  };
  const color = message.is_loud ? colors.danger : colors.primary;
  return (
    <SafeAreaView edges={['top']} pointerEvents="box-none" style={styles.over}>
      <View
        accessibilityRole="alert"
        accessibilityLiveRegion="assertive"
        style={[styles.push, { backgroundColor: colors.surface, borderColor: color }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${message.title}. ${message.body}`}
          onPress={open}
          style={styles.pushText}
        >
          <BellRing size={24} color={color} style={styles.icon} />
          <View style={styles.fill}>
            <Txt variant="note">Simulirano obaveštenje</Txt>
            <Txt variant="label">{message.title}</Txt>
            <Txt>{message.body}</Txt>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zatvori obaveštenje"
          onPress={closeAll}
          style={styles.close}
        >
          <X size={24} color={colors.text} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function IncomingCall({ call }: { call: MessageOut }) {
  const colors = useColors();
  const answer = useMutation({
    mutationFn: (what: CallAnswerIn['answer']) =>
      session.request((options) =>
        answerSimulatedCall({ ...options, path: { call_id: call.id }, body: { answer: what } }),
      ),
    onSettled: useDone(),
  });
  const press = (what: CallAnswerIn['answer']) => () => answer.mutate(what);
  return (
    <Modal visible animationType="fade" onRequestClose={press('NO_ANSWER')}>
      <SafeAreaView style={[styles.call, { backgroundColor: colors.background }]}>
        <View style={styles.callText}>
          <PhoneIncoming size={64} color={colors.primary} />
          <Txt variant="note">Simuliran poziv</Txt>
          <Txt variant="title" style={styles.centered}>
            Pet Tracker vas zove
          </Txt>
          <Txt style={styles.centered}>{`„${call.body}“`}</Txt>
        </View>
        <View style={styles.buttons}>
          {answer.isError && <Notice kind="error">{errorText(answer.error)}</Notice>}
          <Button
            big
            label="Javi se i pritisni 1"
            busy={answer.isPending && answer.variables === 'CONFIRMED'}
            onPress={press('CONFIRMED')}
          />
          <Button
            kind="secondary"
            label="Ne javljam se"
            busy={answer.isPending && answer.variables === 'NO_ANSWER'}
            onPress={press('NO_ANSWER')}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  icon: { flexShrink: 0 },
  centered: { textAlign: 'center' },
  over: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: space.sm,
  },
  push: {
    width: '100%',
    maxWidth: 600,
    flexDirection: 'row',
    borderWidth: 2,
    borderRadius: 16,
    marginTop: space.sm,
  },
  pushText: { flex: 1, flexDirection: 'row', gap: space.sm + 4, padding: space.md },
  close: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  call: { flex: 1, justifyContent: 'space-between', alignItems: 'center', padding: space.lg },
  callText: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: space.md,
    maxWidth: 440,
  },
  buttons: { width: '100%', maxWidth: 440, gap: space.md },
});

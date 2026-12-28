import { errorText, sendTestAlarm, updateMyNotifications } from '@pet-tracker/api-client';
import { formatDateTime } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BellRing } from 'lucide-react-native';
import { useNotifications } from '@/alarms';
import { session } from '@/session';
import { Button, Notice, Txt } from './components';
import { Card, QueryView } from './page';

export const PUSH_OFF =
  'Obaveštenja su isključena. Telefon neće zvoniti na alarm, pa vas odmah zovemo telefonom.';

/** Whether an alarm can reach this user, and a way to try it. */
export function NotificationsCard() {
  const queryClient = useQueryClient();
  const settings = useNotifications();
  const done = (data: object) => queryClient.setQueryData(['notifications'], data);
  const change = useMutation({
    mutationFn: (push_enabled: boolean) =>
      session.request((options) => updateMyNotifications({ ...options, body: { push_enabled } })),
    onSuccess: done,
  });
  const test = useMutation({
    mutationFn: () => session.request((options) => sendTestAlarm(options)),
    onSuccess: async (data) => {
      done(data);
      await queryClient.invalidateQueries({ queryKey: ['messages'] });
    },
  });
  return (
    <Card title="Obaveštenja">
      <QueryView query={settings}>
        {({ push_enabled: isOn, last_test_alarm_at: tried }) => (
          <>
            {isOn ? (
              <Notice kind="success">Obaveštenja su uključena.</Notice>
            ) : (
              <Notice kind="error">{PUSH_OFF}</Notice>
            )}
            {isOn && (
              <Button
                icon={BellRing}
                label="Isprobaj alarm"
                busy={test.isPending}
                onPress={() => test.mutate()}
              />
            )}
            <Txt variant="note">
              {tried ? `Poslednja proba: ${formatDateTime(tried)}` : 'Alarm još nije isproban.'}
            </Txt>
            <Button
              kind="secondary"
              label={isOn ? 'Isključi obaveštenja' : 'Uključi obaveštenja'}
              busy={change.isPending}
              onPress={() => change.mutate(!isOn)}
            />
            <Txt variant="note">
              Probna verzija: alarm se vidi samo dok je aplikacija otvorena. U finalnoj verziji
              zvoni i kada je telefon zaključan.
            </Txt>
          </>
        )}
      </QueryView>
      {(change.isError || test.isError) && (
        <Notice kind="error">{errorText(change.error ?? test.error)}</Notice>
      )}
    </Card>
  );
}

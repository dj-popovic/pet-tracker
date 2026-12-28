import {
  acknowledgeAlarm,
  askForHelp,
  errorText,
  petIsWithMe,
  type AlarmOut,
} from '@pet-tracker/api-client';
import { isAway } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Footprints, HandHelping, House, ShieldCheck } from 'lucide-react-native';
import { liveFeed } from '@/live';
import { session } from '@/session';
import { Button, Notice } from './components';

const CALLS = { acknowledge: acknowledgeAlarm, help: askForHelp, withMe: petIsWithMe };
type Action = keyof typeof CALLS;

function useAction(alarm: AlarmOut) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: Action) =>
      session.request((options) => CALLS[action]({ ...options, path: { alarm_id: alarm.id } })),
    onSuccess: (data) => queryClient.setQueryData(['alarms', alarm.id], data),
    onSettled: () =>
      Promise.all([queryClient.invalidateQueries({ queryKey: ['alarms'] }), liveFeed.refresh()]),
  });
}

/** The operator takes an alarm over with one tap. */
export function TakeOverButton({ alarm }: { alarm: AlarmOut }) {
  const action = useAction(alarm);
  if (alarm.status !== 'OPEN') return null;
  return (
    <>
      <Button
        icon={ShieldCheck}
        label="Preuzmi alarm"
        busy={action.isPending}
        onPress={() => action.mutate('acknowledge')}
      />
      {action.isError && <Notice kind="error">{errorText(action.error)}</Notice>}
    </>
  );
}

/** What the owner can answer. `asked`: the question whether they need help is waiting. */
export function OwnerActions({ alarm, asked }: { alarm: AlarmOut; asked: boolean }) {
  const action = useAction(alarm);
  if (alarm.status === 'RESOLVED') return null;
  const isBusy = (name: Action) => action.isPending && action.variables === name;
  const press = (name: Action) => () => {
    if (!action.isPending) action.mutate(name);
  };
  if (!isAway(alarm.type)) {
    return (
      <>
        {alarm.status === 'OPEN' && (
          <Button
            icon={ShieldCheck}
            label="Vidim"
            busy={action.isPending}
            onPress={press('acknowledge')}
          />
        )}
        {action.isError && <Notice kind="error">{errorText(action.error)}</Notice>}
      </>
    );
  }
  const canAnswer = alarm.status === 'OPEN' || asked;
  return (
    <>
      {asked && (
        <Notice kind="error">
          Treba li vam pomoć? Ako ne odgovorite za 5 minuta, zovemo dežurnog operatera.
        </Notice>
      )}
      {alarm.help_needed_at && (
        <Notice kind="success">Dežurni operater je pozvan da vam pomogne.</Notice>
      )}
      {canAnswer && (
        <Button
          big
          icon={Footprints}
          label={asked ? 'Ne treba, i dalje idem' : 'Vidim, idem po njega'}
          busy={isBusy('acknowledge')}
          onPress={press('acknowledge')}
        />
      )}
      <Button
        kind="secondary"
        icon={House}
        label="Sa mnom je"
        busy={isBusy('withMe')}
        onPress={press('withMe')}
      />
      {!alarm.help_needed_at && (
        <Button
          kind="danger"
          icon={HandHelping}
          label="Treba mi pomoć"
          busy={isBusy('help')}
          onPress={press('help')}
        />
      )}
      {action.isError && <Notice kind="error">{errorText(action.error)}</Notice>}
    </>
  );
}

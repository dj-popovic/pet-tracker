import { ShieldCheck } from 'lucide-react-native';
import { useAlarmChanges, useAlarms } from '@/alarms';
import { TakeOverButton } from '@/ui/AlarmActions';
import { AlarmCard } from '@/ui/AlarmCard';
import { Notice, Txt } from '@/ui/components';
import { Card, EmptyState, Page, QueryView } from '@/ui/page';

export default function AlarmsScreen() {
  const { now } = useAlarmChanges();
  const open = useAlarms(true);
  const closed = useAlarms(false);
  return (
    <Page onRefresh={() => Promise.all([open.refetch(), closed.refetch()])}>
      <QueryView query={open}>
        {({ items }) =>
          items.length > 0 ? (
            items.map((alarm) => (
              <AlarmCard key={alarm.id} alarm={alarm} now={now}>
                {alarm.help_needed_at && (
                  <Notice kind="error">Vlasnik traži pomoć ili ne odgovara.</Notice>
                )}
                <TakeOverButton alarm={alarm} />
              </AlarmCard>
            ))
          ) : (
            <Card>
              <EmptyState icon={ShieldCheck}>Trenutno nema otvorenih alarma.</EmptyState>
            </Card>
          )
        }
      </QueryView>
      {closed.data && closed.data.items.length > 0 && (
        <>
          <Txt variant="heading" accessibilityRole="header">
            Poslednji zatvoreni
          </Txt>
          {closed.data.items.map((alarm) => (
            <AlarmCard key={alarm.id} alarm={alarm} now={now} />
          ))}
        </>
      )}
    </Page>
  );
}

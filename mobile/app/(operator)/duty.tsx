import type { ShiftOut } from '@pet-tracker/api-client';
import { DUTY_LEVEL, formatUntil, isOnDuty, shiftText } from '@pet-tracker/domain';
import { CalendarClock } from 'lucide-react-native';
import { useShifts } from '@/alarms';
import { useLive } from '@/live';
import { useSession } from '@/session';
import { Notice } from '@/ui/components';
import { Card, Detail, EmptyState, Page, QueryView } from '@/ui/page';

export default function DutyScreen() {
  const shifts = useShifts();
  const { now } = useLive();
  const state = useSession();
  // An admin gets everybody's shifts.
  const mine = ({ user }: ShiftOut) => state.status === 'signedIn' && user.id === state.user.id;
  return (
    <Page onRefresh={shifts.refetch}>
      <QueryView query={shifts}>
        {(data) => {
          const own = data.shifts.filter(mine);
          const current = own.find((shift) => isOnDuty(shift, now));
          const next = own.filter((shift) => !isOnDuty(shift, now));
          return (
            <>
              {current ? (
                <Notice kind="success">
                  {`Dežurate do ${formatUntil(current.ends_at, now)}. Alarmi stižu na ovaj telefon.`}
                </Notice>
              ) : (
                <Notice kind="warning">Trenutno niste dežurni.</Notice>
              )}
              <Card title="Sledeća dežurstva">
                {next.length === 0 && (
                  <EmptyState icon={CalendarClock}>
                    Nema zakazanih dežurstava. Raspored pravi administrator.
                  </EmptyState>
                )}
                {next.map((shift) => (
                  <Detail key={shift.id} label={DUTY_LEVEL[shift.level]} value={shiftText(shift)} />
                ))}
              </Card>
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}

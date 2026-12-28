import { getAlarm, getMyNotifications, listAlarms, listShifts } from '@pet-tracker/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLive } from './live';
import { session } from './session';

const REFRESH_MS = 30_000;

/** Loads the alarms again as soon as the live data shows a change. */
export function useAlarmChanges() {
  const queryClient = useQueryClient();
  const { pets, now } = useLive();
  const changes = JSON.stringify((pets ?? []).flatMap(({ alarms }) => alarms));
  const seen = useRef(changes);
  useEffect(() => {
    if (seen.current === changes) return;
    seen.current = changes;
    void queryClient.invalidateQueries({ queryKey: ['alarms'] });
  }, [changes, queryClient]);
  return { now, pets };
}

export function useAlarms(open: boolean) {
  return useQuery({
    queryKey: ['alarms', open],
    queryFn: () =>
      session.request((options) =>
        listAlarms({
          ...options,
          query: open
            ? { status: ['OPEN', 'ACKNOWLEDGED'], limit: 200 }
            : { status: ['RESOLVED'], limit: 20 },
        }),
      ),
    refetchInterval: REFRESH_MS,
  });
}

export function useAlarm(id: string) {
  return useQuery({
    queryKey: ['alarms', id],
    queryFn: () => session.request((options) => getAlarm({ ...options, path: { alarm_id: id } })),
    // The question about help arrives without a change in the live data.
    refetchInterval: 5000,
  });
}

export function useShifts() {
  return useQuery({
    queryKey: ['shifts'],
    queryFn: () => session.request((options) => listShifts(options)),
  });
}

export function useNotifications() {
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => session.request((options) => getMyNotifications(options)),
  });
}

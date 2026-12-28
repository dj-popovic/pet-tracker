import { listAlarms, unwrap } from '@pet-tracker/api-client';
import { ALARM_TYPE, formatDuration } from '@pet-tracker/domain';
import { useQuery } from '@tanstack/react-query';
import { Siren, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { AcknowledgeButton, useAlarmChanges } from './Alarms';

const SHOWN = 3;

function useWaiting() {
  const { now, refetchInterval } = useAlarmChanges();
  const { data } = useQuery({
    queryKey: ['alarms', 'waiting'],
    queryFn: () => unwrap(listAlarms({ query: { status: ['OPEN'], limit: 200 } })),
    refetchInterval,
  });
  // A weak battery does not need to be on every page.
  return { now, alarms: (data?.items ?? []).filter(({ severity }) => severity !== 'MEDIUM') };
}

/** Alarms that nobody has taken over, above every page: all counted, the critical ones shown. */
export function AlarmBar() {
  const { now, alarms } = useWaiting();
  const critical = alarms.filter(({ severity }) => severity === 'CRITICAL');
  // There the same alarms are on the page itself.
  const isAlarmPage = useLocation().pathname.startsWith('/alarmi');
  const sound = useSound(critical.length > 0);
  const Icon = sound.isOn ? Volume2 : VolumeX;
  return (
    <div className="border-border bg-surface flex flex-col gap-3 border-b px-8 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-medium" role="status">
          {alarms.length > 0 ? (
            <>
              <Siren aria-hidden className="text-danger size-5" />
              <Link to="/alarmi" className="text-danger underline">
                Čeka preuzimanje: {alarms.length}
              </Link>
            </>
          ) : (
            <span className="text-text-muted">Nema alarma koji čekaju preuzimanje.</span>
          )}
        </p>
        <button
          type="button"
          aria-pressed={sound.isOn}
          onClick={sound.toggle}
          className={`flex min-h-11 items-center gap-2 rounded-lg border px-4 font-semibold ${
            sound.isOn ? 'border-control-border' : 'border-danger text-danger bg-danger-surface'
          }`}
        >
          <Icon aria-hidden className="size-5" />
          {sound.isOn ? 'Zvuk je uključen' : 'Zvuk je isključen. Uključi zvuk'}
        </button>
      </div>
      {!isAlarmPage && critical.length > 0 && (
        <ul className="flex flex-col gap-2">
          {critical.slice(0, SHOWN).map((alarm) => (
            <li
              key={alarm.id}
              className="bg-danger-surface border-danger flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border-2 px-4 py-2"
            >
              <Link
                to={`/alarmi/${alarm.id}`}
                className="text-danger flex min-h-11 min-w-0 flex-1 items-center font-semibold underline"
              >
                {alarm.pet_name}: {ALARM_TYPE[alarm.type].toLowerCase()}
              </Link>
              {alarm.help_needed_at && <span className="font-medium">Vlasnik traži pomoć</span>}
              <span className="tabular-nums">Traje {formatDuration(alarm.opened_at, now)}</span>
              <AcknowledgeButton alarm={alarm} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const EVERY_MS = 2000;

/** Browsers play a sound only after a click, so it has to be turned on after every opening. */
function useSound(isNeeded: boolean) {
  const [context, setContext] = useState<AudioContext | null>(null);
  useEffect(() => {
    if (!context || !isNeeded) return;
    beep(context);
    const timer = setInterval(() => beep(context), EVERY_MS);
    return () => clearInterval(timer);
  }, [context, isNeeded]);
  useEffect(() => () => void context?.close(), [context]);
  const toggle = () => {
    if (context) {
      setContext(null);
      return;
    }
    const created = new AudioContext();
    // Heard at once, so that it is known to work.
    beep(created);
    setContext(created);
  };
  return { isOn: context !== null, toggle };
}

/** Two tones, without a file. */
function beep(context: AudioContext) {
  [880, 660].forEach((frequency, index) => {
    const start = context.currentTime + index * 0.25;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.4, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.25);
  });
}

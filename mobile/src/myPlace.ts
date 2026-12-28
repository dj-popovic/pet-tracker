import type { LatLon } from '@pet-tracker/web-map/types';
import { Accuracy, requestForegroundPermissionsAsync, watchPositionAsync } from 'expo-location';
import { useEffect, useState } from 'react';

const REFUSED =
  'Pristup lokaciji telefona nije dozvoljen. Možete da ga uključite u podešavanjima telefona.';
const UNKNOWN = 'Lokacija telefona trenutno nije dostupna.';

/**
 * Where this phone is, only while the screen is open and only on this phone: it is never sent
 * to the server.
 */
export function useMyPlace(screenOpen: boolean) {
  const [on, setOn] = useState(false);
  const [place, setPlace] = useState<LatLon | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!on || !screenOpen) return;
    let stopped = false;
    let stop: (() => void) | undefined;
    const fail = (text: string) => {
      if (stopped) return;
      setError(text);
      setOn(false);
    };
    const start = async () => {
      const { granted } = await requestForegroundPermissionsAsync();
      if (!granted) return fail(REFUSED);
      const watching = await watchPositionAsync(
        { accuracy: Accuracy.High, distanceInterval: 5 },
        ({ coords }) => {
          if (!stopped) setPlace({ lat: coords.latitude, lon: coords.longitude });
        },
        () => fail(UNKNOWN),
      );
      if (stopped) watching.remove();
      else stop = () => watching.remove();
    };
    start().catch(() => fail(UNKNOWN));
    return () => {
      stopped = true;
      stop?.();
      setPlace(null);
    };
  }, [on, screenOpen]);

  return {
    on,
    place,
    error,
    toggle: () => {
      setError(null);
      setOn(!on);
    },
  };
}

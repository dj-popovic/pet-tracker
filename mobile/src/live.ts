import { client, getLivePositions } from '@pet-tracker/api-client';
import { LiveFeed } from '@pet-tracker/domain';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { session } from './session';

export const liveFeed = new LiveFeed({
  url: () => `${client.getConfig().baseUrl?.replace(/^http/, 'ws')}/api/ws/live`,
  login: async () => ({ access_token: await session.token() }),
  loginEnded: () => session.tokenRefused(),
  load: () => session.request((options) => getLivePositions(options)),
});

export function useLive() {
  const state = useSyncExternalStore(liveFeed.subscribe, liveFeed.getState);
  return { ...state, now: useNow() + state.offsetMs };
}

/** The current time, often enough for "pre 5 minuta" and for a place that gets old. */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

import { ApiError, getLivePositions, unwrap } from '@pet-tracker/api-client';
import { LiveFeed } from '@pet-tracker/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { CSRF_COOKIE, ME_KEY, readCookie } from './api';

export const liveFeed = new LiveFeed({
  url: () => `${window.location.origin.replace(/^http/, 'ws')}/api/ws/live`,
  // The login itself is in the cookie.
  login: () => Promise.resolve({ csrf_token: readCookie(CSRF_COOKIE) ?? '' }),
  load: () => unwrap(getLivePositions()),
});

export function useLive() {
  const state = useSyncExternalStore(liveFeed.subscribe, liveFeed.getState);
  const queryClient = useQueryClient();
  const ended = state.error instanceof ApiError && state.error.code === 'not_authenticated';
  useEffect(() => {
    if (ended) queryClient.setQueryData(ME_KEY, null);
  }, [ended, queryClient]);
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

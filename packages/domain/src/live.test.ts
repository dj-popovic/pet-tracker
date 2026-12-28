import type { LivePetOut } from '@pet-tracker/api-client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LiveFeed, matchesPet, placeState, POLL_MS, trackingState, trackingText } from './live';
import { petMarkers } from './markers';

const T0 = Date.parse('2026-05-31T10:00:00Z');
const now = (seconds: number) => T0 + seconds * 1000;
const at = (seconds: number) => new Date(now(seconds)).toISOString();

function pet(id: string, lat = 45, extra: Partial<LivePetOut> = {}): LivePetOut {
  return {
    pet_id: id,
    name: id,
    species: 'DOG',
    status: 'ACTIVE',
    microchip_number: '688000000000001',
    photo: null,
    owner_name: 'Đurđa Čolić',
    owner_phone: '+381641234567',
    residence: null,
    device: {
      id: 'd',
      imei: '000000000000001',
      model: 'x',
      collar_type: null,
      battery_percent: 80,
      last_seen_at: at(0),
      offline_at: at(1800),
      can_locate: false,
    },
    position: {
      time: at(0),
      lat,
      lon: 19,
      accuracy_m: 5,
      speed_kmh: 0,
      is_gps_valid: true,
      source: 'GPS',
    },
    stale_at: at(180),
    approximate: null,
    perimeter: null,
    alarms: [],
    ...extra,
  };
}

class FakeSocket {
  static all: FakeSocket[] = [];
  static last = () => FakeSocket.all.at(-1)!;
  sent: string[] = [];
  private listeners: Record<string, (event: object) => void> = {};
  closed = false;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  addEventListener = (type: string, listener: (event: object) => void) =>
    (this.listeners[type] = listener);
  fire = (type: string, event = {}) => this.listeners[type]?.(event);
  send = (text: string) => this.sent.push(text);
  close = () => (this.closed = true);
  say(type: string, body: object = {}) {
    const message = { type, server_time: at(0), pets: [], removed: [], ...body };
    this.fire('message', { data: JSON.stringify(message) });
  }
}

const load = vi.fn();
const loginEnded = vi.fn();
const flush = () => vi.advanceTimersByTimeAsync(0);
const lats = (feed: LiveFeed) => feed.getState().pets?.map(({ position }) => position?.lat);

const login = () => Promise.resolve({ access_token: 'token' });

async function started() {
  const feed = new LiveFeed({ url: () => 'ws://x', login, loginEnded, load });
  const stop = feed.subscribe(() => undefined);
  await flush();
  return { feed, stop };
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  vi.stubGlobal('WebSocket', FakeSocket);
  FakeSocket.all = [];
  load.mockReset().mockResolvedValue({ server_time: at(0), pets: [pet('a')] });
  loginEnded.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('logs in, loads everything and follows the changes', async () => {
  const { feed } = await started();
  const socket = FakeSocket.last();
  socket.fire('open');
  expect(socket.sent).toEqual(['{"access_token":"token"}']);
  socket.say('ready');
  await flush();
  expect(feed.getState()).toMatchObject({ connected: true, error: null });
  socket.say('pets', { pets: [pet('a', 46), pet('b', 47)] });
  expect(lats(feed)).toEqual([46, 47]);
  socket.say('pets', { removed: ['a'] });
  expect(lats(feed)).toEqual([47]);
});

test('a change that arrives during loading is not lost', async () => {
  const { feed } = await started();
  const answers: ((value: unknown) => void)[] = [];
  load.mockReturnValue(new Promise((resolve) => answers.push(resolve)));
  FakeSocket.last().say('ready');
  FakeSocket.last().say('pets', { pets: [pet('a', 48)] });
  answers[0]?.({ server_time: at(0), pets: [pet('a', 45)] });
  await flush();
  expect(lats(feed)).toEqual([48]);
});

test('without a connection it asks every ten seconds and keeps trying to connect', async () => {
  const { feed } = await started();
  FakeSocket.last().say('ready');
  await flush();
  FakeSocket.last().fire('close', { code: 1006 });
  expect(feed.getState().connected).toBe(false);
  load.mockResolvedValue({ server_time: at(0), pets: [pet('a', 49)] });
  await vi.advanceTimersByTimeAsync(POLL_MS);
  expect(lats(feed)).toEqual([49]);
  expect(FakeSocket.all.length).toBeGreaterThan(1);
  FakeSocket.last().say('ready');
  await flush();
  const loads = load.mock.calls.length;
  await vi.advanceTimersByTimeAsync(2 * POLL_MS);
  expect(load.mock.calls.length).toBe(loads);
});

test('a silent connection is replaced', async () => {
  const { feed } = await started();
  const socket = FakeSocket.last();
  socket.say('ready');
  await vi.advanceTimersByTimeAsync(40_000);
  socket.say('ping');
  await vi.advanceTimersByTimeAsync(40_000);
  expect(feed.getState().connected).toBe(true);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(socket.closed).toBe(true);
  expect(FakeSocket.all.length).toBe(2);
});

test('an error keeps the last known positions', async () => {
  const { feed } = await started();
  load.mockRejectedValue(new Error('x'));
  await feed.refresh();
  expect(lats(feed)).toEqual([45]);
  expect(feed.getState().error).toBeTruthy();
});

test('the end of the login is reported, and nothing runs after the last subscriber', async () => {
  const { feed, stop } = await started();
  FakeSocket.last().fire('close', { code: 4401 });
  expect(loginEnded).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1500);
  const sockets = FakeSocket.all.length;
  stop();
  const loads = load.mock.calls.length;
  await vi.advanceTimersByTimeAsync(120_000);
  expect([load.mock.calls.length, FakeSocket.all.length]).toEqual([loads, sockets]);
  expect(FakeSocket.last().closed).toBe(true);
  feed.clear();
  expect(feed.getState().pets).toBeNull();
});

test('an old place is never shown as current', () => {
  expect(trackingState(pet('a'), now(179))).toBe('FRESH');
  expect(trackingState(pet('a'), now(180))).toBe('OLD');
  expect(trackingState(pet('a'), now(1800))).toBe('OFFLINE');
  expect(trackingState(pet('a', 45, { position: null, stale_at: null }), now(0))).toBe('WAITING');
});

test('search by name, owner, phone, IMEI and chip', () => {
  const rex = pet('Žućko');
  for (const text of ['zuc', 'djurdja colic', 'Đurđa', '064 1234567', '688000', '00000001', '']) {
    expect(matchesPet(rex, text), text).toBe(true);
  }
  expect(matchesPet(rex, 'zucko petrovic')).toBe(false);
});

test('the state joins the perimeter and the age of the place', () => {
  const inside = (position_state: 'INSIDE' | 'SUSPECT' | 'OUTSIDE' | 'UNKNOWN', state = 'ARMED') =>
    pet('Reks', 45, {
      perimeter: {
        id: 'p',
        name: 'Kod kuće',
        shape: 'CIRCLE',
        center: { lat: 45, lon: 19 },
        radius_m: 60,
        points: [],
        buffer_m: 15,
        created_at: at(0),
        state: state as 'ARMED' | 'PAUSED',
        position_state,
        pause: state === 'PAUSED' ? { reason: 'WALK', since: at(0), until: at(1800) } : null,
      },
    });
  const [fresh, old, offline] = [now(10), now(200), now(2000)];
  expect(trackingState(pet('a'), fresh)).toBe('FRESH');
  expect(trackingState(inside('UNKNOWN'), fresh)).toBe('FRESH');
  // Nobody may think that a pet is at home because of an old place.
  expect(trackingState(inside('INSIDE'), fresh)).toBe('INSIDE');
  expect(trackingState(inside('INSIDE'), old)).toBe('OLD');
  expect(trackingState(inside('INSIDE'), offline)).toBe('OFFLINE');
  // The loss of the signal must not hide an escape.
  for (const time of [fresh, old, offline]) {
    expect(trackingState(inside('OUTSIDE'), time)).toBe('OUTSIDE');
    expect(trackingState(inside('SUSPECT'), time)).toBe('SUSPECT');
  }

  const walking = inside('OUTSIDE', 'PAUSED');
  expect(trackingState(walking, offline)).toBe('WALK');
  expect(trackingText(walking, fresh)).toBe('U šetnji do 12:30');
  expect(trackingText(walking, now(1800))).toBe('U šetnji, isteklo u 12:30');
  expect(petMarkers(walking, old, true)[0]).toMatchObject({
    kind: 'WALK',
    isOld: true,
    label: 'Reks, U šetnji do 12:30, Stara lokacija',
  });
  // The collar lies at home, which says nothing about the pet.
  const alarm = { type: 'COLLAR_REMOVED' } as LivePetOut['alarms'][number];
  expect(trackingState({ ...inside('INSIDE'), alarms: [alarm] }, fresh)).toBe('REMOVED');
  // While somebody is looking for it, nothing else matters.
  expect(trackingState({ ...walking, status: 'LOST' }, offline)).toBe('LOST');

  expect(placeState(inside('OUTSIDE'), old)).toBe('OLD');
  expect(petMarkers(inside('OUTSIDE'), fresh, true)[0]).toMatchObject({
    kind: 'OUTSIDE',
    isOld: false,
    label: 'Reks, Van perimetra',
  });
  expect(petMarkers(inside('OUTSIDE'), old, true)[0]).toMatchObject({
    kind: 'OUTSIDE',
    isOld: true,
    label: 'Reks, Van perimetra, Stara lokacija',
  });
});

test('a refresh while nobody watches does not get in the way of the next screen', async () => {
  const { feed, stop } = await started();
  stop();
  const answers: ((value: unknown) => void)[] = [];
  load.mockReturnValueOnce(new Promise((resolve) => answers.push(resolve)));
  load.mockResolvedValue({ server_time: at(0), pets: [pet('a', 50)] });
  void feed.refresh();
  // Somebody else logs in, and an old answer must not reach them.
  feed.clear();
  feed.subscribe(() => undefined);
  await flush();
  answers[0]?.({ server_time: at(0), pets: [pet('old')] });
  await flush();
  FakeSocket.last().say('ready');
  await flush();
  FakeSocket.last().say('pets', { pets: [pet('a', 51)] });
  expect(lats(feed)).toEqual([51]);
});

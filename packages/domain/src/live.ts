/** Live positions, the same in the panel and the mobile app. */
import {
  ApiError,
  type LiveOut,
  type LivePetOut,
  type PauseOut,
  type PauseReason,
} from '@pet-tracker/api-client';
import { formatUntil } from './dates';

/** What `/api/ws/live` sends. The same as `LiveMessage` on the server. */
type Message = {
  type: 'ready' | 'pets' | 'reload' | 'ping';
  server_time: string;
  pets: LivePetOut[];
  removed: string[];
};

export type LiveState = {
  /** `null` until the first answer. */
  pets: LivePetOut[] | null;
  /** False: changes arrive only every `POLL_MS`. */
  connected: boolean;
  error: unknown;
  /** Server time minus the time of this device. */
  offsetMs: number;
};

export type LiveOptions = {
  url: () => string;
  /** The first message, with the login. */
  login: () => Promise<object>;
  /** Called when the server ended the connection because of the login. */
  loginEnded?: () => void;
  load: () => Promise<LiveOut>;
};

const LOGIN_ENDED = 4401;
export const POLL_MS = 10_000;
/** The server sends something at least every 20 seconds. */
const SILENCE_MS = 45_000;
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

const EMPTY: LiveState = { pets: null, connected: false, error: null, offsetMs: 0 };

/**
 * Runs while somebody is subscribed.
 *
 * After every connection it loads everything, because whatever changed before is unknown.
 * Without a connection it asks again every ten seconds.
 */
export class LiveFeed {
  private state = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly options: LiveOptions;
  private socket: WebSocket | null = null;
  private running = false;
  private attempt = 0;
  /** Changes on every start and stop, so that late answers can be recognised. */
  private run = 0;
  private loading: Promise<void> | null = null;
  private loadAgain = false;
  /** Messages that arrive during loading are applied after it. */
  private waiting: Message[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;
  private pollTimer: ReturnType<typeof setInterval> | undefined;

  constructor(options: LiveOptions) {
    this.options = options;
  }

  getState = (): LiveState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  };

  /** The app went to the background, or came back. */
  setActive(active: boolean): void {
    if (active && this.listeners.size > 0) this.start();
    if (!active) this.stop();
  }

  /** Load now, without waiting for a change. While nobody watches, the next start loads. */
  refresh = async (): Promise<void> => {
    if (this.running) await this.load();
  };

  /** Nothing of this user may stay for the next one. */
  clear(): void {
    this.stop();
    this.state = EMPTY;
    this.emit();
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.run += 1;
    this.attempt = 0;
    this.pollTimer = setInterval(() => {
      if (!this.state.connected) void this.load();
    }, POLL_MS);
    void this.load();
    void this.connect();
  }

  private stop(): void {
    if (!this.running) return;
    this.running = false;
    this.run += 1;
    clearInterval(this.pollTimer);
    clearTimeout(this.retryTimer);
    clearTimeout(this.silenceTimer);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.loading = null;
    this.loadAgain = false;
    this.waiting = [];
    this.set({ connected: false });
  }

  private async connect(): Promise<void> {
    const run = this.run;
    let login: object;
    try {
      login = await this.options.login();
    } catch {
      if (run === this.run) this.retry();
      return;
    }
    if (run !== this.run) return;
    const socket = new WebSocket(this.options.url());
    this.socket = socket;
    this.watch(socket);
    socket.addEventListener('open', () => socket.send(JSON.stringify(login)));
    socket.addEventListener('message', ({ data }) => {
      if (socket !== this.socket) return;
      this.watch(socket);
      this.receive(JSON.parse(String(data)) as Message);
    });
    // An error is always followed by this.
    socket.addEventListener('close', ({ code }) => {
      if (socket === this.socket) this.lost(code);
    });
  }

  /** A dead connection can look open for minutes. */
  private watch(socket: WebSocket): void {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => {
      if (socket !== this.socket) return;
      socket.close();
      this.lost();
    }, SILENCE_MS);
  }

  private lost(code?: number): void {
    this.socket = null;
    clearTimeout(this.silenceTimer);
    this.set({ connected: false });
    if (code === LOGIN_ENDED) this.options.loginEnded?.();
    void this.load();
    this.retry();
  }

  private retry(): void {
    const wait = RETRY_MS[Math.min(this.attempt, RETRY_MS.length - 1)] ?? 0;
    this.attempt += 1;
    // Spread out, so that all the phones do not come back in the same second.
    this.retryTimer = setTimeout(() => void this.connect(), wait * (0.8 + Math.random() * 0.4));
  }

  private receive(message: Message): void {
    this.setClock(message.server_time);
    if (message.type === 'ready') {
      this.attempt = 0;
      this.set({ connected: true });
      void this.load();
    } else if (message.type === 'reload') {
      void this.load();
    } else if (message.type === 'pets') {
      if (this.loading) this.waiting.push(message);
      else this.apply(message);
    }
  }

  private apply({ pets, removed }: Message): void {
    if (!this.state.pets) return;
    const byId = new Map(this.state.pets.map((pet) => [pet.pet_id, pet]));
    for (const pet of pets) byId.set(pet.pet_id, pet);
    for (const id of removed) byId.delete(id);
    this.set({ pets: sorted([...byId.values()]) });
  }

  private load(): Promise<void> {
    if (this.loading) {
      // What is on its way may be older than the reason for this call.
      this.loadAgain = true;
      return this.loading;
    }
    const run = this.run;
    const loading = this.doLoad(run).finally(() => {
      if (run !== this.run) return;
      this.loading = null;
      const waiting = this.waiting;
      this.waiting = [];
      waiting.forEach((message) => this.apply(message));
      if (this.loadAgain) {
        this.loadAgain = false;
        void this.load();
      }
    });
    this.loading = loading;
    return loading;
  }

  private async doLoad(run: number): Promise<void> {
    try {
      const { pets, server_time } = await this.options.load();
      if (run !== this.run) return;
      this.setClock(server_time);
      this.set({ pets: sorted(pets), error: null });
    } catch (error) {
      if (run !== this.run) return;
      // The last known positions stay. Their age shows how old they are.
      this.set({ error: error instanceof ApiError ? error : new ApiError('unknown') });
    }
  }

  private setClock(serverTime: string): void {
    this.state = { ...this.state, offsetMs: Date.parse(serverTime) - Date.now() };
  }

  private set(change: Partial<LiveState>): void {
    this.state = { ...this.state, ...change };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

const collator = new Intl.Collator('sr-Latn');

function sorted(pets: LivePetOut[]): LivePetOut[] {
  return pets.toSorted(
    (a, b) => collator.compare(a.name, b.name) || a.pet_id.localeCompare(b.pet_id),
  );
}

/**
 * How much is known about the place of a pet at this moment.
 *
 * FRESH: the place is current. OLD: the collar is connected, but the place is old.
 * OFFLINE: the collar does not report. WAITING: it never sent a place.
 */
export type PlaceState = 'FRESH' | 'OLD' | 'OFFLINE' | 'WAITING';

/** `now` is the server's time. */
export function placeState(pet: LivePetOut, now: number): PlaceState {
  const { offline_at } = pet.device;
  if (offline_at && now >= Date.parse(offline_at)) return 'OFFLINE';
  if (!pet.position || !pet.stale_at) return 'WAITING';
  return now >= Date.parse(pet.stale_at) ? 'OLD' : 'FRESH';
}

/** The place and the perimeter together. The most urgent ones are first. */
export type TrackingState =
  'LOST' | 'REMOVED' | 'OUTSIDE' | 'SUSPECT' | 'WALK' | 'INSIDE' | PlaceState;

export const TRACKING: Record<TrackingState, string> = {
  LOST: 'Nestao',
  REMOVED: 'Skinuta ogrlica',
  OUTSIDE: 'Van perimetra',
  SUSPECT: 'Provera lokacije',
  WALK: 'U šetnji',
  INSIDE: 'Kod kuće',
  FRESH: 'Na vezi',
  OLD: 'Stara lokacija',
  OFFLINE: 'Bez veze',
  WAITING: 'Čeka se lokacija',
};

/**
 * An escape stays an escape also when the collar stops reporting. But a pet counts as being at
 * home only while its place is current.
 */
export function trackingState(pet: LivePetOut, now: number): TrackingState {
  const { perimeter } = pet;
  if (pet.status === 'LOST') return 'LOST';
  // The place is of the collar. Nobody knows where the pet is.
  if (pet.alarms.some(({ type }) => type === 'COLLAR_REMOVED')) return 'REMOVED';
  if (perimeter?.state === 'PAUSED') return 'WALK';
  const place = placeState(pet, now);
  if (!perimeter) return place;
  const { position_state } = perimeter;
  if (position_state === 'OUTSIDE' || position_state === 'SUSPECT') return position_state;
  return position_state === 'INSIDE' && place === 'FRESH' ? 'INSIDE' : place;
}

const PAUSED: Record<PauseReason, string> = {
  WALK: TRACKING.WALK,
  TRANSPORT: 'U prevozu',
  VET: 'Kod veterinara',
  OTHER: 'Pauza',
};

/** Whether the time is over and nobody has said that the pet is back. */
export function isOverdue({ until }: PauseOut, now: number): boolean {
  return Date.parse(until) <= now;
}

/** "U šetnji do 18:30" */
export function pauseText(pause: PauseOut, now: number): string {
  const until = formatUntil(pause.until, now);
  return `${PAUSED[pause.reason]}${isOverdue(pause, now) ? ', isteklo u' : ' do'} ${until}`;
}

/** The state of a pet in words. */
export function trackingText(pet: LivePetOut, now: number): string {
  const state = trackingState(pet, now);
  const pause = pet.perimeter?.pause;
  return state === 'WALK' && pause ? pauseText(pause, now) : TRACKING[state];
}

/** Name, owner, phone, IMEI or chip number, however they are typed. */
export function matchesPet(pet: LivePetOut, search: string): boolean {
  const text = simple(
    `${pet.name} ${pet.owner_name} ${pet.device.imei} ${pet.microchip_number ?? ''}`,
  );
  const digits = search.replace(/\D/g, '').replace(/^(00381|381|0)/, '');
  const isPhone = /^[\d\s+/()-]+$/.test(search) && digits.length >= 3;
  if (isPhone && pet.owner_phone.includes(digits)) return true;
  return simple(search)
    .trim()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

function simple(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('đ', 'dj')
    .normalize('NFD')
    .replace(/[\u0300-\u036F]/g, '');
}

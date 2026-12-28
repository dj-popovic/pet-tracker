import { ApiError, type MeOut, type TokensOut } from '@pet-tracker/api-client';
import { beforeEach, expect, test, vi } from 'vitest';
import { Session, type AuthApi, type StoredSession } from './session';

const user: MeOut = {
  id: '1',
  email: 'ana@example.com',
  first_name: 'Ana',
  last_name: 'Petrović',
  phone: null,
  role: 'OWNER',
  is_active: true,
  totp_enabled: false,
  totp_setup_required: false,
};

const reply = (status: number) => new Response(null, { status });
const unauthorized = { error: { code: 'not_authenticated', message: '' }, response: reply(401) };

let stored: StoredSession | null;
let api: { [K in keyof AuthApi]: ReturnType<typeof vi.fn<AuthApi[K]>> };
let session: Session;
let serial: number;

const nextTokens = async (): Promise<TokensOut> => {
  serial += 1;
  return { access_token: `access-${serial}`, refresh_token: `refresh-${serial}` };
};

beforeEach(() => {
  serial = 0;
  stored = { refreshToken: 'refresh-0', user };
  api = {
    login: vi.fn<AuthApi['login']>(async () => ({ user, tokens: await nextTokens() })),
    refresh: vi.fn<AuthApi['refresh']>(nextTokens),
    logout: vi.fn<AuthApi['logout']>(async () => undefined),
  };
  session = new Session(
    {
      read: async () => stored,
      write: async (value) => {
        stored = value;
      },
    },
    api,
  );
});

test('opens without a connection, as the last known user', async () => {
  await session.restore();
  expect(session.getState()).toEqual({ status: 'signedIn', user });
  expect(api.refresh).not.toHaveBeenCalled();
});

test('starts logged out when nothing is stored or it cannot be read', async () => {
  stored = null;
  await session.restore();
  expect(session.getState()).toEqual({ status: 'signedOut', expired: false });
});

test('login stores only the refresh token and the user', async () => {
  stored = null;
  await session.login('ana@example.com', 'lozinka');
  expect(stored).toEqual({ refreshToken: 'refresh-1', user });
  expect(session.getState().status).toBe('signedIn');
});

test('parallel requests share one renewal', async () => {
  await session.restore();
  const call = vi.fn<Parameters<typeof session.request<string>>[0]>(async () => ({
    data: 'ok',
    response: reply(200),
  }));
  const results = await Promise.all([1, 2, 3].map(() => session.request(call)));
  expect(results).toEqual(['ok', 'ok', 'ok']);
  expect(api.refresh).toHaveBeenCalledTimes(1);
  expect(stored?.refreshToken).toBe('refresh-1');
});

test('an expired access token is renewed and the request repeated', async () => {
  await session.login('ana@example.com', 'lozinka');
  const seen: string[] = [];
  const result = await session.request(async ({ headers }) => {
    seen.push(headers.Authorization);
    return seen.length === 1 ? unauthorized : { data: 'ok', response: reply(200) };
  });
  expect(result).toBe('ok');
  expect(seen).toEqual(['Bearer access-1', 'Bearer access-2']);
});

test('losing the connection does not log the user out', async () => {
  await session.restore();
  api.refresh.mockRejectedValue(new ApiError('network'));
  await expect(session.request(async () => ({}))).rejects.toMatchObject({ code: 'network' });
  expect(session.getState().status).toBe('signedIn');
  expect(stored?.refreshToken).toBe('refresh-0');
});

test('a server error does not log the user out either', async () => {
  await session.restore();
  api.refresh.mockRejectedValue(new ApiError('unknown', 502));
  await expect(session.request(async () => ({}))).rejects.toMatchObject({ status: 502 });
  expect(session.getState().status).toBe('signedIn');
});

test('a refused refresh token ends the login and says that it expired', async () => {
  await session.restore();
  api.refresh.mockRejectedValue(new ApiError('invalid_refresh_token', 401));
  await expect(session.request(async () => ({}))).rejects.toMatchObject({ status: 401 });
  expect(session.getState()).toEqual({ status: 'signedOut', expired: true });
  expect(stored).toBeNull();
});

test('logout tells the server first and fails without a connection', async () => {
  await session.restore();
  api.logout.mockRejectedValueOnce(new ApiError('network'));
  await expect(session.logout()).rejects.toMatchObject({ code: 'network' });
  expect(session.getState().status).toBe('signedIn');

  await session.logout();
  expect(api.logout).toHaveBeenLastCalledWith('refresh-0');
  expect(session.getState()).toEqual({ status: 'signedOut', expired: false });
  expect(stored).toBeNull();
});

test('a renewal in progress cannot bring back a login that was ended', async () => {
  await session.restore();
  const request = session.request(async () => ({ data: 1, response: reply(200) }));
  await session.logout();
  await request;
  expect(api.logout).toHaveBeenCalledWith('refresh-1');
  expect(stored).toBeNull();
});

test('the live connection shares the login, and a refused token is replaced once', async () => {
  await session.restore();
  expect(await Promise.all([session.token(), session.token()])).toEqual(['access-1', 'access-1']);
  expect(await session.token()).toBe('access-1');
  session.tokenRefused();
  expect(await session.token()).toBe('access-2');
  expect(api.refresh).toHaveBeenCalledTimes(2);
});

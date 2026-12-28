import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { configureApi, createQueryClient } from './api';
import { App } from './App';

const user = (role: string) => ({
  id: '1',
  email: 'a@example.com',
  first_name: 'Marko',
  last_name: 'Ilić',
  phone: null,
  role,
  is_active: true,
});

type Reply = [status: number, body?: unknown];

const requests: Request[] = [];

function serve(routes: Record<string, () => Reply>) {
  vi.stubGlobal('fetch', async (request: Request) => {
    requests.push(request);
    const [status, body] = routes[new URL(request.url).pathname]?.() ?? [404];
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function open(path = '/') {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeAll(configureApi);
afterEach(() => {
  cleanup();
  requests.length = 0;
  document.cookie = 'pt_csrf=; max-age=0';
  vi.unstubAllGlobals();
});

test('operators do not see the administration menu', async () => {
  serve({ '/api/me': () => [200, user('OPERATOR')] });
  open('/korisnici');
  await screen.findByRole('heading', { name: 'Mapa uživo' });
  expect(screen.queryByText('Administracija')).toBeNull();
});

test('admins see the administration menu', async () => {
  serve({ '/api/me': () => [200, user('ADMIN')] });
  open('/korisnici');
  await screen.findByRole('heading', { name: 'Korisnici' });
});

test('a rejected login shows why', async () => {
  serve({
    '/api/me': () => [401, { code: 'not_authenticated', message: '' }],
    '/api/auth/login': () => [401, { code: 'invalid_credentials', message: '' }],
  });
  open();
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@example.com' } });
  fireEvent.change(screen.getByLabelText('Lozinka'), { target: { value: 'pogresna' } });
  fireEvent.click(screen.getByRole('button', { name: 'Prijavi se' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Pogrešan email ili lozinka.');
});

test('an unreachable server is not shown as a logout', async () => {
  serve({ '/api/me': () => [400, { code: 'unknown', message: '' }] });
  open();
  await screen.findByRole('button', { name: 'Pokušaj ponovo' });
  expect(screen.queryByLabelText('Lozinka')).toBeNull();
});

test('logout sends the CSRF token and returns to the login page', async () => {
  document.cookie = 'pt_csrf=abc123';
  serve({ '/api/me': () => [200, user('ADMIN')], '/api/auth/logout': () => [204] });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Odjavi se' }));
  await screen.findByRole('heading', { name: 'Prijava na panel' });
  const logout = requests.find((r) => r.url.endsWith('/logout'));
  expect(logout?.headers.get('X-CSRF-Token')).toBe('abc123');
});

test('the second step is asked for after the password', async () => {
  let code = 'totp_required';
  serve({
    '/api/me': () => [401, { code: 'not_authenticated', message: '' }],
    '/api/auth/login': () => [401, { code, message: '' }],
  });
  open();
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@example.com' } });
  fireEvent.change(screen.getByLabelText('Lozinka'), { target: { value: 'tajna' } });
  fireEvent.click(screen.getByRole('button', { name: 'Prijavi se' }));
  fireEvent.change(await screen.findByLabelText('Kod'), { target: { value: '123456' } });
  expect(screen.queryByRole('alert')).toBeNull();
  code = 'totp_invalid';
  fireEvent.click(screen.getByRole('button', { name: 'Potvrdi' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Kod nije ispravan');
  expect(await requests.at(-1)?.json()).toMatchObject({ password: 'tajna', totp_code: '123456' });
});

test('nothing else is shown until the second step is set up', async () => {
  serve({ '/api/me': () => [200, { ...user('ADMIN'), totp_setup_required: true }] });
  open('/korisnici');
  await screen.findByRole('heading', { name: 'Dvostruka prijava' });
  expect(screen.queryByText('Administracija')).toBeNull();
});

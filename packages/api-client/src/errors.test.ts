import { expect, test } from 'vitest';
import { ApiError, errorText, unwrap } from './errors';

const reply = (status: number) => new Response(null, { status });

test('returns the data of a successful call', async () => {
  await expect(unwrap(Promise.resolve({ data: 1, response: reply(200) }))).resolves.toBe(1);
});

test('keeps the code, status and fields sent by the server', async () => {
  const error = { code: 'validation_error', message: '', fields: { email: 'missing' } };
  await expect(unwrap(Promise.resolve({ error, response: reply(422) }))).rejects.toMatchObject({
    code: 'validation_error',
    status: 422,
    fields: { email: 'missing' },
  });
});

test('a failed connection is not mistaken for a server answer', async () => {
  await expect(unwrap(Promise.reject(new TypeError('failed')))).rejects.toMatchObject({
    code: 'network',
    status: undefined,
  });
  const noResponse = Promise.resolve({ error: new TypeError('failed') });
  await expect(unwrap(noResponse)).rejects.toMatchObject({ code: 'network' });
});

test('a proxy error page becomes an unknown error with its status', async () => {
  const page = Promise.resolve({ error: '<html>', response: reply(502) });
  await expect(unwrap(page)).rejects.toMatchObject({ code: 'unknown', status: 502 });
});

test('every error has a Serbian text', () => {
  expect(errorText(new ApiError('invalid_credentials'))).toContain('lozinka');
  expect(errorText(new Error('x'))).toContain('greške');
});

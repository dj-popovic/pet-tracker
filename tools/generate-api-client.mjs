// Writes the OpenAPI schema from the backend code and generates the TypeScript client from it.
// Needs uv. Does not need a running server or database.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const schema = execFileSync('uv', ['run', 'python', '-m', 'app.export_openapi'], {
  cwd: `${root}/backend`,
  encoding: 'utf8',
  env: {
    ...process.env,
    DATABASE_URL: 'postgresql+psycopg://unused',
    SECRET_KEY: 'unused-while-exporting-the-schema-0123456789',
    TRACCAR_API_TOKEN: 'unused-while-exporting',
    TRACCAR_FORWARD_TOKEN: 'unused-while-exporting',
  },
});
writeFileSync(`${root}/packages/api-client/openapi.json`, schema);
execFileSync('pnpm', ['--filter', '@pet-tracker/api-client', 'generate'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

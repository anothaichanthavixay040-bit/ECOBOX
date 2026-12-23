import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    env: { DB_SQLITE_FILE: 'ecobox_test.sqlite', NODE_ENV: 'test' }, // isolated from the local dev database
  },
});

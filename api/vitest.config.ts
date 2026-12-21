import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    env: { DB_DATABASE: 'ecobox_test', NODE_ENV: 'test' }, // wins over .env: tests never touch the dev database
  },
});

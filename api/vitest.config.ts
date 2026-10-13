import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // The tests share one database, so files run one at a time.
    fileParallelism: false,
    env: {
      BLUGREEN_ENV: 'local',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://dev:dev@localhost:5432/blugreen_test',
      AUTH_AUDIENCE: 'api://blugreen-test',
      ADMIN_EXTERNAL_IDS: 'oid-admin',
      SEED_EMAIL_TEMPLATE: 'test+{name}@example.com',
    },
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      PORT: '3000',
      DATABASE_URL: 'mysql://pqr:pqr_dev_password@localhost:3306/pqr_test',
      JWT_SECRET: 'test-secret-with-at-least-thirty-two-characters',
      JWT_ISSUER: 'pqr-discol',
      JWT_AUDIENCE: 'pqr-discol-web',
      CORS_ORIGIN: 'http://localhost:5173',
      COOKIE_SECURE: 'false',
      LOG_LEVEL: 'silent',
    },
  },
});

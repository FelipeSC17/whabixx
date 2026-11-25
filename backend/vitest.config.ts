import { defineConfig } from 'vitest/config';

// Banco exclusivo de teste: nunca aponte para o banco de desenvolvimento ou produção.
const TEST_DB = 'postgresql://whabixx:whabixx_dev@127.0.0.1:5544/whabixx_test';

export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DB,
      JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
      APP_ENCRYPTION_KEY: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
    },
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});

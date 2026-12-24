import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Route modules require MEDIA_UPLOAD_PATH at import time; give tests a
    // throwaway path instead of depending on a local .env file.
    env: {
      MEDIA_UPLOAD_PATH: '/tmp/oorum-test-uploads',
    },
  },
});

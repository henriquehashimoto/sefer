import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'apps/*',
      { test: { name: 'deploy', environment: 'node', include: ['deploy/**/*.test.ts'] } },
    ],
  },
});

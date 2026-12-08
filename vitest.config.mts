import { defineConfig } from 'vitest/config';

// Unit tests of the backend libraries (pnpm exec vitest run), with the
// @gitroom/* paths of the TypeScript configuration
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    include: ['libraries/nestjs-libraries/src/**/*.spec.ts'],
  },
});

import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  // extension loads via launchPersistentContext inside the spec; no shared browser here
  workers: 1,
});

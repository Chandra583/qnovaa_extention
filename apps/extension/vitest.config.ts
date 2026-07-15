import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // node env: qrcode.create() and jsqr both run headless — no browser needed.
    // Component/e2e behaviour is covered by Playwright; this runner is for pure-logic units
    // (the QR round-trip that proves a scanned address decodes back to itself).
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});

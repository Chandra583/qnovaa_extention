// Config for `pnpm tokens:verify` ONLY.
//
// 🔒 Deliberately a separate config rather than a flag on the default run. `vitest.config.ts`
// includes only `src/**/*.test.ts`, so the on-chain checks under `scripts/` cannot be swept into
// `pnpm test` by accident — CI must never depend on a public RPC being reachable, and a
// network-flaky check inside the normal suite is one people learn to ignore.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['scripts/**/*.check.ts'],
    // One chain's endpoint being slow should not cascade into the others' timeouts.
    fileParallelism: true,
  },
});

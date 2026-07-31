/**
 * History provider wiring (phases.md 1.5.10).
 *
 * 🔒 The load-bearing test is the FIRST one. Incoming history is ON by default, so a build shipped
 * without `VITE_HISTORY_PROXY_URL` is a real configuration — and it must fail CLOSED. The bug this
 * guards: passing `keyless: true` with no proxy suppressed the core's empty-key guard, sent a
 * keyless request straight to Etherscan, and surfaced "Etherscan rejected that API key" to a user
 * who never entered one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { historyProviderFor } from './history';

const ME = '0x1111111111111111111111111111111111111111';
const KEY = 'ABCDEF1234567890ABCDEF1234567890AB';
const PROXY = 'https://qnovaa-history.example.workers.dev/';

/** A fetch that records calls and would succeed — so a failure can only come from a guard. */
function stubFetch(): { calls: string[] } {
  const calls: string[] = [];
  vi.stubGlobal('fetch', (url: string | URL) => {
    calls.push(String(url));
    return Promise.resolve(
      new Response(JSON.stringify({ status: '1', message: 'OK', result: [] }), { status: 200 }),
    );
  });
  return { calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('historyProviderFor', () => {
  it('🔒 no key and NO proxy: fails closed with no-key and never touches the network', async () => {
    const { calls } = stubFetch();
    vi.stubEnv('VITE_HISTORY_PROXY_URL', '');

    const provider = historyProviderFor(97, '');
    await expect(provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 })).rejects.toThrow(
      expect.objectContaining({ code: 'no-key' }) as Error,
    );
    // The whole point: no request, so no `bad-key` and no "check your API key" notice.
    expect(calls).toHaveLength(0);
  });

  it('no key WITH a proxy: keyless mode, request goes to the proxy carrying no key', async () => {
    const { calls } = stubFetch();
    vi.stubEnv('VITE_HISTORY_PROXY_URL', PROXY);

    const provider = historyProviderFor(97, '');
    await provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 });

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0] ?? '');
    expect(url.origin + url.pathname).toBe(PROXY);
    // 🔒 The client ships a URL, never a key (Decision D / ADR-018).
    expect(url.searchParams.has('apikey')).toBe(false);
  });

  it("a user's own key goes straight to Etherscan, bypassing the proxy entirely", async () => {
    const { calls } = stubFetch();
    vi.stubEnv('VITE_HISTORY_PROXY_URL', PROXY);

    const provider = historyProviderFor(97, KEY);
    await provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 });

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0] ?? '');
    // Their key, their privacy trade — nothing of theirs touches QNovaa's server.
    expect(url.origin).not.toBe(new URL(PROXY).origin);
    expect(url.searchParams.get('apikey')).toBe(KEY);
  });
});

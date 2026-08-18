/**
 * Import-token hardening (phases.md 1.11.2).
 *
 * 🔒 This is the path where a user pastes an address they got from somewhere. Everything the
 * contract says back is attacker-controlled, so each test below names the concrete way a wallet
 * that trusted it would hurt someone.
 */
import { describe, expect, it } from 'vitest';
import { AbiCoder, Interface } from 'ethers';
import { TokenImportError, fetchToken, findSymbolCollision, isContract } from './tokens';
import { ERC20 } from './build';
import type { CallRequest, RpcProvider } from '../rpc/provider';

const coder = AbiCoder.defaultAbiCoder();
const BYTES32 = new Interface([
  'function symbol() view returns (bytes32)',
  'function name() view returns (bytes32)',
]);
const REAL_TOKEN = '0x55d398326f99059fF775485246999027B3197955';
const OTHER_ADDRESS = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';

interface Answers {
  readonly code?: string;
  readonly decimals?: string | Error;
  readonly symbol?: string | Error;
  readonly name?: string | Error;
}

/** Dispatches ERC-20 view calls by 4-byte selector; `Error` values model a reverting method. */
function stub(answers: Answers): RpcProvider {
  const sel = (fn: string): string => ERC20.getFunction(fn)?.selector ?? '';
  const bySelector: Record<string, string | Error | undefined> = {
    [sel('decimals')]: answers.decimals,
    [sel('symbol')]: answers.symbol,
    [sel('name')]: answers.name,
  };
  return {
    chainId: 56,
    getBalance: async () => 0n,
    getTransactionCount: async () => 0,
    getCode: async () => answers.code ?? '0xdeadbeef',
    call: async (r: CallRequest) => {
      const answer = bySelector[(r.data ?? '').slice(0, 10)];
      if (answer instanceof Error) {
        throw answer;
      }
      if (answer === undefined) {
        throw new Error('execution reverted');
      }
      return answer;
    },
    estimateGas: async () => 0n,
    getFeeData: async () => ({ gasPrice: 1n, maxFeePerGas: null, maxPriorityFeePerGas: null }),
    sendRawTransaction: async () => '0x',
    getTransactionReceipt: async () => null,
  };
}

const ok = {
  decimals: coder.encode(['uint8'], [18]),
  symbol: coder.encode(['string'], ['USDT']),
  name: coder.encode(['string'], ['Tether USD']),
};

describe('isContract', () => {
  it('🔒 an address with NO code is not a contract — the EOA trap', async () => {
    // Calling a method on a codeless address SUCCEEDS at the EVM level and returns empty data.
    // Without this check a mistyped recipient address decodes as a token with garbage metadata.
    expect(await isContract(stub({ code: '0x' }), REAL_TOKEN)).toBe(false);
  });

  it('an address with deployed bytecode is a contract', async () => {
    expect(await isContract(stub({ code: '0x60806040' }), REAL_TOKEN)).toBe(true);
  });
});

describe('fetchToken', () => {
  it('reads symbol, name and decimals from the contract', async () => {
    const info = await fetchToken(stub(ok), REAL_TOKEN);
    expect(info).toEqual({
      address: REAL_TOKEN,
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 18,
    });
  });

  it('🔒 refuses an address with no contract rather than inventing a token', async () => {
    await expect(fetchToken(stub({ ...ok, code: '0x' }), REAL_TOKEN)).rejects.toThrow(
      TokenImportError,
    );
    await expect(fetchToken(stub({ ...ok, code: '0x' }), REAL_TOKEN)).rejects.toMatchObject({
      reason: 'not-a-contract',
    });
  });

  it('🔒 refuses when decimals() reverts — it never assumes 18', async () => {
    // Assuming 18 for a 6-decimal token overstates a balance a trillionfold and mis-scales a
    // transfer. There is no safe default, so the only correct move is to refuse.
    await expect(
      fetchToken(stub({ ...ok, decimals: new Error('execution reverted') }), REAL_TOKEN),
    ).rejects.toMatchObject({ reason: 'no-decimals' });
  });

  it('🔒 refuses an out-of-range decimals value', async () => {
    await expect(
      fetchToken(stub({ ...ok, decimals: coder.encode(['uint8'], [99]) }), REAL_TOKEN),
    ).rejects.toMatchObject({ reason: 'bad-decimals' });
  });

  it('imports a token whose name() reverts — the name is cosmetic, decimals are not', async () => {
    // The old implementation put all three reads in one Promise.all, so an unreadable name sank
    // the whole import even though nothing depends on it.
    const info = await fetchToken(stub({ ...ok, name: new Error('execution reverted') }), REAL_TOKEN);
    expect(info.decimals).toBe(18);
    expect(info.symbol).toBe('USDT');
    expect(info.name).toBe('USDT'); // falls back to the symbol rather than failing
  });

  it('decodes a bytes32 symbol (MKR-era tokens)', async () => {
    const info = await fetchToken(
      stub({
        ...ok,
        symbol: BYTES32.encodeFunctionResult('symbol', [
          '0x4d4b520000000000000000000000000000000000000000000000000000000000',
        ]),
        name: BYTES32.encodeFunctionResult('name', [
          '0x4d616b6572000000000000000000000000000000000000000000000000000000',
        ]),
      }),
      REAL_TOKEN,
    );
    // NUL padding stripped — bytes32 is a fixed-width field.
    expect(info.symbol).toBe('MKR');
    expect(info.name).toBe('Maker');
  });

  it('🔒 rejects an unbounded symbol — it is attacker-controlled text', async () => {
    await expect(
      fetchToken(stub({ ...ok, symbol: coder.encode(['string'], ['A'.repeat(500)]) }), REAL_TOKEN),
    ).rejects.toMatchObject({ reason: 'unreadable' });
  });

  it('🔒 rejects a bad address before touching the network', async () => {
    await expect(fetchToken(stub(ok), 'not-an-address')).rejects.toThrow();
  });
});

describe('findSymbolCollision', () => {
  it('🔒 flags a contract wearing a curated token’s symbol at a DIFFERENT address', async () => {
    // The cheapest attack on a wallet: deploy a contract that returns "USDT" and get it into
    // someone's list, where it sits next to their real holdings looking identical.
    const spoof = {
      address: '0x000000000000000000000000000000000000dEaD',
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 18,
    };
    const impersonated = findSymbolCollision(56, spoof);
    expect(impersonated?.address).toBe(REAL_TOKEN);
  });

  it('is case-insensitive — "usdt" is just as convincing at a glance', () => {
    const spoof = {
      address: '0x000000000000000000000000000000000000dEaD',
      symbol: 'usdt',
      name: 'x',
      decimals: 18,
    };
    expect(findSymbolCollision(56, spoof)).not.toBeNull();
  });

  it('does not flag the genuine curated contract against itself', () => {
    const real = { address: REAL_TOKEN, symbol: 'USDT', name: 'Tether USD', decimals: 18 };
    expect(findSymbolCollision(56, real)).toBeNull();
  });

  it('does not flag an unrelated symbol', () => {
    const other = { address: OTHER_ADDRESS, symbol: 'WOOF', name: 'Dog', decimals: 18 };
    expect(findSymbolCollision(56, other)).toBeNull();
  });

  it('🔒 catches the REAL same-chain collision: Polygon has two contracts reporting USDC', () => {
    // Native USDC and bridged USDC.e both return "USDC". Curation distinguishes them by address;
    // symbol alone cannot, which is the whole reason nothing trust-bearing keys on it.
    const bridged = {
      address: '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174',
      symbol: 'USDC',
      name: 'USD Coin (bridged)',
      decimals: 6,
    };
    const clash = findSymbolCollision(137, bridged);
    expect(clash?.address).toBe('0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359');
  });
});

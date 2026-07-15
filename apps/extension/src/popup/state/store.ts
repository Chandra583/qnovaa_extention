/**
 * Popup UI state. PUBLIC DATA ONLY — see rules.md: no seed, key, PRF output, or
 * anything derived-but-secret may ever enter React state or this store. The address,
 * lock state, and worker liveness are public UI signals; the passphrase is NOT stored
 * here (it lives only in a transient component field and is cleared after use).
 */
import { create } from 'zustand';

/** Result of the popup⇄worker round-trip liveness check. */
export type Roundtrip = 'pending' | 'ok' | 'fail';

interface UiState {
  readonly uiReady: boolean;
  readonly workerRoundtrip: Roundtrip;
  readonly locked: boolean;
  readonly address: string | null;
  /** 4-byte account descriptor, hex — PUBLIC (drives the receive scheme badge, task 1.5.2). */
  readonly descriptor: string | null;
  readonly notice: string | null;
  readonly setRoundtrip: (value: Roundtrip) => void;
  readonly setLocked: (value: boolean) => void;
  readonly setAccount: (address: string | null, descriptor: string | null) => void;
  readonly setNotice: (value: string | null) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  uiReady: true,
  workerRoundtrip: 'pending',
  locked: true, // safe default until the worker reports otherwise
  address: null,
  descriptor: null,
  notice: null,
  setRoundtrip: (workerRoundtrip) => set({ workerRoundtrip }),
  setLocked: (locked) => set({ locked }),
  setAccount: (address, descriptor) => set({ address, descriptor }),
  setNotice: (notice) => set({ notice }),
}));

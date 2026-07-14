/**
 * Popup UI state. PUBLIC DATA ONLY — see rules.md: no seed, key, PRF output, or
 * anything derived-but-secret may ever enter React state or this store. Lock
 * state and worker liveness are public UI signals, not secrets.
 */
import { create } from 'zustand';

/** Result of the popup⇄worker round-trip liveness check. */
export type Roundtrip = 'pending' | 'ok' | 'fail';

interface UiState {
  readonly uiReady: boolean;
  readonly workerRoundtrip: Roundtrip;
  readonly locked: boolean;
  readonly setRoundtrip: (value: Roundtrip) => void;
  readonly setLocked: (value: boolean) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  uiReady: true,
  workerRoundtrip: 'pending',
  locked: true, // safe default until the worker reports otherwise
  setRoundtrip: (workerRoundtrip) => set({ workerRoundtrip }),
  setLocked: (locked) => set({ locked }),
}));

/**
 * Popup UI state. PUBLIC DATA ONLY — see rules.md: no seed, key, PRF output, or
 * anything derived-but-secret may ever enter React state or this store.
 */
import { create } from 'zustand';

interface UiState {
  /** True once the popup shell has mounted. */
  readonly uiReady: boolean;
}

export const useUiStore = create<UiState>()(() => ({
  uiReady: true,
}));

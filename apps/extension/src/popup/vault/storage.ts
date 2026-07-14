/**
 * chrome.storage.local implementation of the core StorageAdapter (architecture.md §7).
 * 🔒 Only ciphertext (the VaultEnvelope) and public metadata are ever written here —
 * never plaintext key material (rules.md Prime Directive 2).
 */
import type { StorageAdapter } from '@qnovaa/core';

export class ChromeStorageAdapter implements StorageAdapter {
  async get(key: string): Promise<string | null> {
    const result = await chrome.storage.local.get(key);
    const value = result[key];
    return typeof value === 'string' ? value : null;
  }

  async set(key: string, value: string): Promise<void> {
    await chrome.storage.local.set({ [key]: value });
  }

  async remove(key: string): Promise<void> {
    await chrome.storage.local.remove(key);
  }
}

/**
 * THE VAULT — the only file allowed to hold secrets (rules.md §0.1).
 * Module Web Worker, spawned by the POPUP (ADR-001). All key material, KDF, and
 * signing will live here and NOWHERE else. Protocol handling lands in task 1.1;
 * until then every message is answered with a typed NOT_IMPLEMENTED error.
 */

/** Minimal worker-global surface used by the scaffold; replaced by a dedicated
 * worker tsconfig (lib: webworker) in task 1.1.1. */
interface WorkerScope {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: unknown): void;
}

// cast reason: the app tsconfig loads "dom", which types `self` as Window; a
// dedicated worker tsconfig replaces this in task 1.1.1 — task 1.1.1
const workerScope = self as unknown as WorkerScope;

workerScope.onmessage = (event: MessageEvent) => {
  const data = event.data as { id?: string } | null;
  workerScope.postMessage({
    id: data?.id ?? null,
    error: 'NOT_IMPLEMENTED task 1.1',
  });
};

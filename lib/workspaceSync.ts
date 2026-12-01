import { mergeWorkspaceChanges } from './workspacePacking';

export function workspaceSyncErrorNotice(failure: unknown): string {
  const error = failure && typeof failure === 'object' ? failure as { code?: unknown; message?: unknown } : {};
  const code = typeof error.code === 'string' ? error.code.replace(/^firestore\//, '') : '';
  if (code === 'permission-denied') return 'Firebase access was denied. Using local demo mode; publish firestore.rules in the matching Firebase project to restore cloud sync.';
  if (code === 'unauthenticated') return 'Your sign-in is not ready or has expired. Sign in again and retry.';
  if (code === 'internal' || (typeof error.message === 'string' && /FIRESTORE.*INTERNAL ASSERTION FAILED/.test(error.message))) return 'The connection needs to restart. Reload the page to try again.';
  return 'Could not connect to Firebase. Check your connection and reload the page.';
}

/** Firestore may return map fields in a different order; array order still matters. */
export function workspaceFingerprint(value: unknown): string {
  return JSON.stringify(value, (_key, entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    return Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]]));
  });
}

export type WorkspaceWrite<T> = { version: number; key: string; value: T; observedRevision: number };
export type WorkspaceSync<T> = {
  uid: string;
  observed: T | null;
  observedKey: string | null;
  observedRevision: number;
  applied: T | null;
  scheduledKey: string | null;
  version: number;
  pending: Set<number>;
  ownWrites: Map<string, number>;
};

export function createWorkspaceSync<T>(uid: string): WorkspaceSync<T> {
  return { uid, observed: null, observedKey: null, observedRevision: 0, applied: null, scheduledKey: null, version: 0, pending: new Set(), ownWrites: new Map() };
}

/** Return null for an older echo of our own write while newer local work is pending. */
export function receiveWorkspaceSnapshot<T>(sync: WorkspaceSync<T>, value: T, exists: boolean, latest?: T): T | null {
  const key = workspaceFingerprint(value);
  const latestKey = latest === undefined ? null : workspaceFingerprint(latest);
  const ownVersion = sync.ownWrites.get(key);
  if (sync.pending.size && ownVersion !== undefined && ownVersion < sync.version && latestKey !== key) return null;

  const localChanges = latest !== undefined && sync.observed !== null
    && (latestKey !== sync.observedKey || (sync.pending.size > 0 && latestKey !== sync.scheduledKey));
  const next = localChanges ? mergeWorkspaceChanges(sync.observed as T, latest as T, value) : value;
  const result = latest !== undefined && workspaceFingerprint(next) === latestKey ? latest : next;
  sync.observed = exists ? value : null;
  sync.observedKey = exists ? key : null;
  sync.observedRevision++;
  // A missing document still needs one seed initialization. Remote values alone
  // never count as local edits, including normalization of an older document.
  sync.applied = exists && !localChanges ? result : null;
  if (!sync.pending.size && key !== sync.scheduledKey) sync.scheduledKey = null;
  return result;
}

export function beginWorkspaceWrite<T>(sync: WorkspaceSync<T>, value: T): WorkspaceWrite<T> | null {
  const key = workspaceFingerprint(value);
  if (value === sync.applied || key === sync.scheduledKey || (!sync.pending.size && key === sync.observedKey)) return null;
  sync.applied = null;
  const write = { version: ++sync.version, key, value, observedRevision: sync.observedRevision };
  sync.scheduledKey = key;
  sync.pending.add(write.version);
  sync.ownWrites.set(key, write.version);
  return write;
}

export function finishWorkspaceWrite<T>(sync: WorkspaceSync<T>, write: WorkspaceWrite<T>, success: boolean): void {
  sync.pending.delete(write.version);
  if (write.version === sync.version) {
    if (success && sync.observedRevision === write.observedRevision) {
      sync.observed = write.value;
      sync.observedKey = write.key;
      sync.observedRevision++;
    }
    if (!success) sync.scheduledKey = null;
  }
  if (!sync.pending.size) sync.ownWrites.clear();
}

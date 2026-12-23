import { supabase } from '../lib/supabase';
import type { PinoraState } from '../types/pinora';

const STORAGE_KEY_PREFIX = 'pinora_user_data_v2';

function getStorageKey(accountId?: string | null): string {
  return `${STORAGE_KEY_PREFIX}:${accountId || 'guest'}`;
}

export const EMPTY_STATE: PinoraState = {
  version: 1,
  profile: {
    displayName: 'โปรไฟล์ของฉัน',
  },
  boards: [],
  looseItems: [],
  privateLooseItems: [],
  trashedItems: [],
  trashRetentionDays: 30,
  maxStorageMB: 1024,
  notifications: [],
  updatedAt: 0,
};

export function hasPinoraContent(state: PinoraState): boolean {
  return (
    state.boards.length > 0 ||
    (state.looseItems?.length ?? 0) > 0 ||
    (state.privateLooseItems?.length ?? 0) > 0 ||
    (state.trashedItems?.length ?? 0) > 0 ||
    Boolean(state.privatePasscodeHash) ||
    Boolean(state.privateVaultCrypto)
  );
}

export function hasLocalState(accountId?: string | null): boolean {
  try {
    return Boolean(window.localStorage.getItem(getStorageKey(accountId)));
  } catch {
    return false;
  }
}

function normalizePinoraState(raw: Partial<PinoraState>): PinoraState {
  return {
    version: raw.version ?? 1,
    profile: raw.profile ?? EMPTY_STATE.profile,
    boards: Array.isArray(raw.boards) ? raw.boards : [],
    looseItems: Array.isArray(raw.looseItems) ? raw.looseItems : [],
    privateLooseItems: Array.isArray(raw.privateLooseItems) ? raw.privateLooseItems : [],
    trashedItems: Array.isArray(raw.trashedItems) ? raw.trashedItems : [],
    trashRetentionDays: typeof raw.trashRetentionDays === 'number' ? raw.trashRetentionDays : 30,
    maxStorageMB: raw.maxStorageMB && raw.maxStorageMB >= 1024 ? raw.maxStorageMB : 1024,
    driveCapMB: typeof raw.driveCapMB === 'number' ? raw.driveCapMB : undefined,
    privatePasscodeHash: typeof raw.privatePasscodeHash === 'string' ? raw.privatePasscodeHash : undefined,
    privateVaultCrypto:
      raw.privateVaultCrypto &&
      typeof raw.privateVaultCrypto === 'object' &&
      raw.privateVaultCrypto.version === 1 &&
      typeof raw.privateVaultCrypto.wrappedKeyB64 === 'string' &&
      typeof raw.privateVaultCrypto.recoveryWrappedKeyB64 === 'string'
        ? raw.privateVaultCrypto
        : undefined,
    privateAutoLockMinutes:
      typeof raw.privateAutoLockMinutes === 'number' ? raw.privateAutoLockMinutes : 5,
    notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

export function preserveVaultMetadata(
  target: PinoraState,
  fallback?: PinoraState | null
): PinoraState {
  if (!fallback) return target;
  const needCrypto = !target.privateVaultCrypto && Boolean(fallback.privateVaultCrypto);
  const needPass = !target.privatePasscodeHash && Boolean(fallback.privatePasscodeHash);
  if (!needCrypto && !needPass) return target;
  return {
    ...target,
    privatePasscodeHash: target.privatePasscodeHash ?? fallback.privatePasscodeHash,
    privateVaultCrypto: target.privateVaultCrypto ?? fallback.privateVaultCrypto,
  };
}

export function isAccountStorageKey(key: string | null, accountId?: string | null): boolean {
  return Boolean(key && key === getStorageKey(accountId));
}

export function loadLocalState(accountId?: string | null): PinoraState {
  try {
    const raw = window.localStorage.getItem(getStorageKey(accountId));
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<PinoraState>;
    if (!parsed || !Array.isArray(parsed.boards)) return EMPTY_STATE;
    return normalizePinoraState(parsed);
  } catch {
    return EMPTY_STATE;
  }
}

export function saveLocalState(state: PinoraState, accountId?: string | null): void {
  try {
    let safeState = state;
    if (!safeState.privateVaultCrypto) {
      const existing = loadLocalState(accountId);
      safeState = preserveVaultMetadata(safeState, existing);
    }
    window.localStorage.setItem(getStorageKey(accountId), JSON.stringify(safeState));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function pullCloudState(userId: string): Promise<PinoraState | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('pinora_workspaces')
    .select('data')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data?.data) return null;
  const remote = data.data as Partial<PinoraState>;
  if (!Array.isArray(remote.boards)) return null;

  return normalizePinoraState(remote);
}

export async function pushCloudState(userId: string, state: PinoraState): Promise<boolean> {
  if (!supabase) return false;
  let safeState = state;
  // Never let a stale tab/device without privateVaultCrypto overwrite an existing encryption bundle in Supabase
  if (!safeState.privateVaultCrypto) {
    const existingRemote = await pullCloudState(userId);
    if (existingRemote?.privateVaultCrypto) {
      safeState = preserveVaultMetadata(safeState, existingRemote);
    }
  }
  const { error } = await supabase.from('pinora_workspaces').upsert(
    {
      user_id: userId,
      data: safeState,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  return !error;
}

export function subscribeToCloudState(
  userId: string,
  onRemoteUpdate: (remote: PinoraState) => void
): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel = client
    .channel(`pinora_workspaces:${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'pinora_workspaces',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const record = payload.new as { data?: Partial<PinoraState> } | null | undefined;
        const remote = record?.data;
        if (!remote || !Array.isArray(remote.boards)) return;
        onRemoteUpdate(normalizePinoraState(remote));
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

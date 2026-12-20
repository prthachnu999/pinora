import { PrivateVaultCryptoBundle } from '../types/pinora';

// Magic 8-byte header identifying Pinora AES-256-GCM encrypted vault files (.pvault)
const PVAULT_MAGIC = new Uint8Array([0x50, 0x49, 0x4e, 0x4f, 0x52, 0x41, 0x30, 0x31]); // "PINORA01"
const PVAULT_IV_BYTES = 12;
const PVAULT_PBKDF2_ITERATIONS = 150000;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

let activeVaultKey: CryptoKey | null = null;

export function setActiveVaultKey(key: CryptoKey | null): void {
  activeVaultKey = key;
}

export function clearActiveVaultKey(): void {
  activeVaultKey = null;
}

export function hasActiveVaultKey(): boolean {
  return activeVaultKey !== null;
}

export function getActiveVaultKey(): CryptoKey | null {
  return activeVaultKey;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

function generateRecoveryKeyString(): string {
  const raw = randomBytes(20);
  const chars: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    chars.push(RECOVERY_ALPHABET[raw[i] % RECOVERY_ALPHABET.length]);
  }
  const groups = [
    chars.slice(0, 4).join(''),
    chars.slice(4, 8).join(''),
    chars.slice(8, 12).join(''),
    chars.slice(12, 16).join(''),
    chars.slice(16, 20).join(''),
  ];
  return `PNR-${groups.join('-')}`;
}

export function normalizeRecoveryKey(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}

async function deriveWrappingKey(
  secret: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const encoded = new TextEncoder().encode(secret);
  const baseKey = await crypto.subtle.importKey('raw', toArrayBuffer(encoded), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function wrapMasterKeyBytes(
  rawMasterKey: Uint8Array,
  secret: string,
  iterations: number
): Promise<{ saltB64: string; ivB64: string; wrappedB64: string }> {
  const salt = randomBytes(16);
  const iv = randomBytes(PVAULT_IV_BYTES);
  const wrappingKey = await deriveWrappingKey(secret, salt, iterations);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    wrappingKey,
    toArrayBuffer(rawMasterKey)
  );
  return {
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    wrappedB64: bytesToBase64(new Uint8Array(encrypted)),
  };
}

async function unwrapMasterKeyBytes(
  wrappedB64: string,
  saltB64: string,
  ivB64: string,
  secret: string,
  iterations: number
): Promise<Uint8Array | null> {
  try {
    const salt = base64ToBytes(saltB64);
    const iv = base64ToBytes(ivB64);
    const wrapped = base64ToBytes(wrappedB64);
    const wrappingKey = await deriveWrappingKey(secret, salt, iterations);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      wrappingKey,
      toArrayBuffer(wrapped)
    );
    return new Uint8Array(decrypted);
  } catch {
    return null;
  }
}

async function importRawMasterKey(rawBytes: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawBytes),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

/**
 * Creates a brand-new random 256-bit Master Key and wraps it with both
 * the user's passcode and a generated Recovery Key (PNR-XXXX-...).
 * Also encrypts the Recovery Key string with the Master Key so an unlocked user
 * can view/copy their Recovery Key anytime from Private Vault Settings.
 */
export async function createVaultCryptoBundle(passcode: string): Promise<{
  bundle: PrivateVaultCryptoBundle;
  masterKey: CryptoKey;
  recoveryKey: string;
}> {
  const rawMasterKey = randomBytes(32);
  const masterKey = await importRawMasterKey(rawMasterKey);
  const recoveryKey = generateRecoveryKeyString();

  const passWrap = await wrapMasterKeyBytes(rawMasterKey, passcode, PVAULT_PBKDF2_ITERATIONS);
  const recWrap = await wrapMasterKeyBytes(
    rawMasterKey,
    normalizeRecoveryKey(recoveryKey),
    PVAULT_PBKDF2_ITERATIONS
  );

  // Encrypt the recovery key text using the Master Key itself for safe in-app viewing while unlocked
  const recDisplayIv = randomBytes(PVAULT_IV_BYTES);
  const recDisplayEncrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(recDisplayIv) },
    masterKey,
    toArrayBuffer(new TextEncoder().encode(recoveryKey))
  );

  const bundle: PrivateVaultCryptoBundle = {
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PVAULT_PBKDF2_ITERATIONS,
    saltB64: passWrap.saltB64,
    wrapIvB64: passWrap.ivB64,
    wrappedKeyB64: passWrap.wrappedB64,
    recoverySaltB64: recWrap.saltB64,
    recoveryWrapIvB64: recWrap.ivB64,
    recoveryWrappedKeyB64: recWrap.wrappedB64,
    encryptedRecoveryKeyIvB64: bytesToBase64(recDisplayIv),
    encryptedRecoveryKeyB64: bytesToBase64(new Uint8Array(recDisplayEncrypted)),
  };

  return { bundle, masterKey, recoveryKey };
}

export async function unlockVaultWithPasscode(
  passcode: string,
  bundle: PrivateVaultCryptoBundle
): Promise<CryptoKey | null> {
  const raw = await unwrapMasterKeyBytes(
    bundle.wrappedKeyB64,
    bundle.saltB64,
    bundle.wrapIvB64,
    passcode,
    bundle.iterations || PVAULT_PBKDF2_ITERATIONS
  );
  if (!raw || raw.byteLength !== 32) return null;
  return importRawMasterKey(raw);
}

export async function unlockVaultWithRecoveryKey(
  recoveryKeyInput: string,
  bundle: PrivateVaultCryptoBundle
): Promise<CryptoKey | null> {
  const normalized = normalizeRecoveryKey(recoveryKeyInput);
  if (!normalized) return null;
  const raw = await unwrapMasterKeyBytes(
    bundle.recoveryWrappedKeyB64,
    bundle.recoverySaltB64,
    bundle.recoveryWrapIvB64,
    normalized,
    bundle.iterations || PVAULT_PBKDF2_ITERATIONS
  );
  if (!raw || raw.byteLength !== 32) return null;
  return importRawMasterKey(raw);
}

export async function rewrapVaultBundleWithNewPasscode(
  masterKey: CryptoKey,
  newPasscode: string,
  existingBundle: PrivateVaultCryptoBundle
): Promise<PrivateVaultCryptoBundle> {
  const exported = await crypto.subtle.exportKey('raw', masterKey);
  const rawMasterKey = new Uint8Array(exported);
  const iterations = existingBundle.iterations || PVAULT_PBKDF2_ITERATIONS;
  const passWrap = await wrapMasterKeyBytes(rawMasterKey, newPasscode, iterations);
  return {
    ...existingBundle,
    iterations,
    saltB64: passWrap.saltB64,
    wrapIvB64: passWrap.ivB64,
    wrappedKeyB64: passWrap.wrappedB64,
  };
}

export async function revealRecoveryKeyFromBundle(
  masterKey: CryptoKey,
  bundle: PrivateVaultCryptoBundle
): Promise<string | null> {
  if (!bundle.encryptedRecoveryKeyIvB64 || !bundle.encryptedRecoveryKeyB64) return null;
  try {
    const iv = base64ToBytes(bundle.encryptedRecoveryKeyIvB64);
    const cipher = base64ToBytes(bundle.encryptedRecoveryKeyB64);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      masterKey,
      toArrayBuffer(cipher)
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

export async function isEncryptedVaultBlob(blob: Blob): Promise<boolean> {
  if (blob.size < PVAULT_MAGIC.byteLength + PVAULT_IV_BYTES + 16) return false;
  const headerBuf = await blob.slice(0, PVAULT_MAGIC.byteLength).arrayBuffer();
  const header = new Uint8Array(headerBuf);
  for (let i = 0; i < PVAULT_MAGIC.byteLength; i++) {
    if (header[i] !== PVAULT_MAGIC[i]) return false;
  }
  return true;
}

/**
 * Encrypts a File into Pinora's self-describing .pvault binary format using the active Master Key.
 * Filename is anonymized to vault_<shortId>.pvault so Google Drive reveals neither preview nor original filename.
 */
export async function encryptFileForVault(file: File, keyOverride?: CryptoKey): Promise<File> {
  const key = keyOverride ?? activeVaultKey;
  if (!key) {
    throw new Error('VAULT_LOCKED');
  }

  const metaJson = JSON.stringify({
    name: file.name || 'file',
    mime: file.type || 'application/octet-stream',
  });
  const metaBytes = new TextEncoder().encode(metaJson);
  const rawFileBytes = new Uint8Array(await file.arrayBuffer());

  const payload = new Uint8Array(4 + metaBytes.byteLength + rawFileBytes.byteLength);
  const view = new DataView(payload.buffer);
  view.setUint32(0, metaBytes.byteLength, false);
  payload.set(metaBytes, 4);
  payload.set(rawFileBytes, 4 + metaBytes.byteLength);

  const iv = randomBytes(PVAULT_IV_BYTES);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(payload)
  );
  const cipherBytes = new Uint8Array(cipherBuf);

  const packed = new Uint8Array(
    PVAULT_MAGIC.byteLength + PVAULT_IV_BYTES + cipherBytes.byteLength
  );
  packed.set(PVAULT_MAGIC, 0);
  packed.set(iv, PVAULT_MAGIC.byteLength);
  packed.set(cipherBytes, PVAULT_MAGIC.byteLength + PVAULT_IV_BYTES);

  const shortId = Array.from(randomBytes(6))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return new File([packed], `vault_${shortId}.pvault`, {
    type: 'application/octet-stream',
  });
}

/**
 * Inspects a Blob; if it starts with the PINORA01 magic header, decrypts it with the active Master Key
 * back to its exact original bytes, filename, and MIME type. Plaintext blobs pass through untouched.
 */
export async function decryptVaultBlobIfNeeded(
  blob: Blob,
  keyOverride?: CryptoKey
): Promise<{
  blob: Blob;
  fileName?: string;
  mimeType?: string;
  wasEncrypted: boolean;
}> {
  const encrypted = await isEncryptedVaultBlob(blob);
  if (!encrypted) {
    return { blob, wasEncrypted: false };
  }

  const key = keyOverride ?? activeVaultKey;
  if (!key) {
    throw new Error('VAULT_LOCKED');
  }

  const fullBytes = new Uint8Array(await blob.arrayBuffer());
  const iv = fullBytes.subarray(
    PVAULT_MAGIC.byteLength,
    PVAULT_MAGIC.byteLength + PVAULT_IV_BYTES
  );
  const cipherBytes = fullBytes.subarray(PVAULT_MAGIC.byteLength + PVAULT_IV_BYTES);

  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(cipherBytes)
  );
  const plainBytes = new Uint8Array(plainBuf);
  if (plainBytes.byteLength < 4) {
    throw new Error('VAULT_CORRUPT_PAYLOAD');
  }

  const view = new DataView(plainBytes.buffer, plainBytes.byteOffset, plainBytes.byteLength);
  const metaLen = view.getUint32(0, false);
  if (4 + metaLen > plainBytes.byteLength) {
    throw new Error('VAULT_CORRUPT_META');
  }

  const metaStr = new TextDecoder().decode(plainBytes.subarray(4, 4 + metaLen));
  let meta: { name?: string; mime?: string } = {};
  try {
    meta = JSON.parse(metaStr) as { name?: string; mime?: string };
  } catch {
    meta = {};
  }

  const fileBytes = plainBytes.subarray(4 + metaLen);
  const mimeType = meta.mime || 'application/octet-stream';
  const outBlob = new Blob([toArrayBuffer(fileBytes)], { type: mimeType });
  return {
    blob: outBlob,
    fileName: meta.name,
    mimeType,
    wasEncrypted: true,
  };
}

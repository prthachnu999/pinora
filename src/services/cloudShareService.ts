import { supabase } from '../lib/supabase';
import type { SavedItem } from '../types/pinora';

export type ShareKind = 'item' | 'multi' | 'board';

export interface SharedFileAttachment {
  name: string;
  mimeType: string;
  sizeBytes: number;
  publicUrl: string;
  storagePath: string;
}

export interface SharedItemSnapshot {
  id: string;
  type: SavedItem['type'];
  title: string;
  subtitle?: string;
  content?: string;
  url?: string;
  thumbnail?: string;
  tags?: string[];
  createdAt?: string;
  attachments?: SharedFileAttachment[];
}

export interface CloudShareRecord {
  id: string;
  token: string;
  owner_id: string;
  owner_name: string | null;
  title: string;
  kind: ShareKind;
  payload: SharedItemSnapshot[];
  allow_download: boolean;
  require_login: boolean;
  passcode_hash: string | null;
  expires_at: string | null;
  is_active: boolean;
  blocked_emails: string[];
  view_count: number;
  last_viewed_at: string | null;
  created_at: string;
}

export interface CloudShareViewLog {
  id: string;
  share_id: string;
  viewer_user_id: string | null;
  viewer_email: string | null;
  viewer_name: string | null;
  viewer_avatar: string | null;
  device_info: string | null;
  viewed_at: string;
}

export type AccessShareResponse =
  | { status: 'not_found' }
  | { status: 'revoked'; title?: string }
  | { status: 'expired'; title?: string }
  | { status: 'blocked'; title?: string }
  | { status: 'login_required'; title?: string; owner_name?: string | null }
  | { status: 'passcode_required'; wrong_passcode?: boolean; title?: string; owner_name?: string | null }
  | {
      status: 'ok';
      share: {
        id: string;
        token: string;
        title: string;
        owner_name: string | null;
        kind: ShareKind;
        payload: SharedItemSnapshot[];
        allow_download: boolean;
        expires_at: string | null;
        created_at: string;
      };
    };

const SHARED_FILES_BUCKET = 'pinora-shared-files';
const MAX_SHARED_FILE_BYTES = 45 * 1024 * 1024; // 45 MB per file safety cap

export function buildShareLinkUrl(token: string): string {
  if (typeof window === 'undefined') return `#share=${token}`;
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#share=${encodeURIComponent(token)}`;
}

export function extractShareTokenFromHash(hash: string): string | null {
  const m = hash.match(/#share=([A-Za-z0-9_-]{8,64})/);
  return m ? decodeURIComponent(m[1]) : null;
}

function generateShareToken(length = 18): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export async function hashSharePasscode(raw: string): Promise<string> {
  const clean = raw.trim();
  if (!clean) return '';
  const enc = new TextEncoder().encode(`pinora-share-v1:${clean}`);
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function detectDeviceSummary(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent || '';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Macintosh|Mac OS/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Other';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
        ? 'Safari'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : 'Browser';
  return `${os} • ${browser}`;
}

export function isSchemaMissingError(err: unknown): boolean {
  const msg = String((err as { message?: string; code?: string })?.message || err || '');
  const code = String((err as { code?: string })?.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    /pinora_shares|access_pinora_share|does not exist|Could not find the/i.test(msg)
  );
}

export interface CreateCloudShareParams {
  ownerId: string;
  ownerName: string;
  title: string;
  kind: ShareKind;
  items: SavedItem[];
  allowDownload: boolean;
  requireLogin: boolean;
  passcode?: string;
  expiresInHours?: number | null;
  includeFiles?: boolean;
  extractItemFiles?: (item: SavedItem) => Promise<File[]>;
  onProgress?: (label: string) => void;
}

export async function createCloudShare(
  params: CreateCloudShareParams
): Promise<{ share: CloudShareRecord; shareUrl: string; uploadedFiles: number; skippedLarge: number }> {
  if (!supabase) {
    throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Cloud (Supabase)');
  }

  const token = generateShareToken();
  const snapshots: SharedItemSnapshot[] = [];
  let uploadedFiles = 0;
  let skippedLarge = 0;

  for (let i = 0; i < params.items.length; i++) {
    const it = params.items[i];
    const safeUrl = it.url && /^https?:\/\//i.test(it.url) ? it.url : undefined;
    const safeThumb = it.thumbnail && /^https?:\/\//i.test(it.thumbnail) ? it.thumbnail : undefined;
    const attachments: SharedFileAttachment[] = [];

    if (params.includeFiles && params.extractItemFiles) {
      params.onProgress?.(`กำลังเตรียมไฟล์ (${i + 1}/${params.items.length}): ${it.title}`);
      try {
        const files = await params.extractItemFiles(it);
        for (let fIdx = 0; fIdx < files.length; fIdx++) {
          const file = files[fIdx];
          if (file.size > MAX_SHARED_FILE_BYTES) {
            skippedLarge++;
            continue;
          }
          const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80) || `file_${fIdx}`;
          const storagePath = `${params.ownerId}/${token}/${i}_${fIdx}_${safeName}`;
          const { error: upErr } = await supabase.storage
            .from(SHARED_FILES_BUCKET)
            .upload(storagePath, file, {
              contentType: file.type || 'application/octet-stream',
              upsert: true,
            });
          if (!upErr) {
            const { data: pub } = supabase.storage
              .from(SHARED_FILES_BUCKET)
              .getPublicUrl(storagePath);
            if (pub?.publicUrl) {
              attachments.push({
                name: file.name,
                mimeType: file.type || 'application/octet-stream',
                sizeBytes: file.size,
                publicUrl: pub.publicUrl,
                storagePath,
              });
              uploadedFiles++;
            }
          }
        }
      } catch {
        // Continue creating share even if one file could not be extracted
      }
    }

    snapshots.push({
      id: it.id,
      type: it.type,
      title: it.title,
      subtitle: it.subtitle,
      content: it.content,
      url: safeUrl,
      thumbnail: safeThumb,
      tags: it.tags,
      createdAt: it.createdAt,
      attachments: attachments.length > 0 ? attachments : undefined,
    });
  }

  params.onProgress?.('กำลังสร้างลิงก์แชร์ปลอดภัย...');
  const passcodeHash = params.passcode?.trim()
    ? await hashSharePasscode(params.passcode)
    : null;
  const expiresAt =
    params.expiresInHours && params.expiresInHours > 0
      ? new Date(Date.now() + params.expiresInHours * 3600 * 1000).toISOString()
      : null;

  const { data, error } = await supabase
    .from('pinora_shares')
    .insert({
      token,
      owner_id: params.ownerId,
      owner_name: params.ownerName,
      title: params.title,
      kind: params.kind,
      payload: snapshots,
      allow_download: params.allowDownload,
      require_login: params.requireLogin,
      passcode_hash: passcodeHash,
      expires_at: expiresAt,
      is_active: true,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw error || new Error('ไม่สามารถสร้างลิงก์แชร์ได้');
  }

  return {
    share: data as CloudShareRecord,
    shareUrl: buildShareLinkUrl(token),
    uploadedFiles,
    skippedLarge,
  };
}

export async function listMyCloudShares(ownerId: string): Promise<CloudShareRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('pinora_shares')
    .select('*')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []) as CloudShareRecord[];
}

export async function getShareViewLogs(shareId: string): Promise<CloudShareViewLog[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('pinora_share_views')
    .select('*')
    .eq('share_id', shareId)
    .order('viewed_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data || []) as CloudShareViewLog[];
}

export async function toggleShareActive(shareId: string, isActive: boolean): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('pinora_shares')
    .update({ is_active: isActive })
    .eq('id', shareId);
  if (error) throw error;
}

export async function updateShareBlockedEmails(
  shareId: string,
  blockedEmails: string[]
): Promise<void> {
  if (!supabase) return;
  const unique = Array.from(new Set(blockedEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  const { error } = await supabase
    .from('pinora_shares')
    .update({ blocked_emails: unique })
    .eq('id', shareId);
  if (error) throw error;
}

export async function deleteCloudShare(share: CloudShareRecord): Promise<void> {
  if (!supabase) return;
  // Clean up any uploaded shared files in storage
  const paths: string[] = [];
  for (const item of share.payload || []) {
    for (const att of item.attachments || []) {
      if (att.storagePath) paths.push(att.storagePath);
    }
  }
  if (paths.length > 0) {
    await supabase.storage.from(SHARED_FILES_BUCKET).remove(paths).catch(() => {});
  }
  const { error } = await supabase.from('pinora_shares').delete().eq('id', share.id);
  if (error) throw error;
}

export async function accessCloudShare(
  token: string,
  passcode?: string
): Promise<AccessShareResponse> {
  if (!supabase) return { status: 'not_found' };
  const passcodeHash = passcode?.trim() ? await hashSharePasscode(passcode) : null;
  const { data, error } = await supabase.rpc('access_pinora_share', {
    p_token: token,
    p_passcode_hash: passcodeHash,
    p_device_info: detectDeviceSummary(),
  });
  if (error) throw error;
  return (data || { status: 'not_found' }) as AccessShareResponse;
}

export type ItemType = 'image' | 'video' | 'audio' | 'file' | 'link' | 'note';
export type BoardLayout = 'cover-simple' | 'hero-overlay' | 'collage-2x2' | 'video-feature' | 'checklist-split';
export type NavSection = 'home' | 'boards' | 'starred' | 'shared' | 'archive' | 'trash' | 'private';
export type QuickFilterType = 'all' | 'image' | 'video' | 'audio' | 'file' | 'link' | 'task';

export interface BoardSection {
  id: string;
  name: string;
  driveFolderId?: string;
  createdAt?: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface ExtractedMediaItem {
  url: string;
  kind: 'image' | 'video' | 'audio' | 'file';
  ext?: string;
  thumb?: string;
  title?: string;
  driveFileId?: string;
  localMediaId?: string;
  fileName?: string;
  fileSizeMB?: number;
  mimeType?: string;
  isEncrypted?: boolean;
}

export interface AudioMarker {
  id: string;
  timeSec: number;
  label?: string;
}

export interface SavedItem {
  id: string;
  type: ItemType;
  title: string;
  subtitle?: string;
  url?: string;
  content?: string;
  thumbnail?: string;
  mediaItems?: ExtractedMediaItem[];
  mediaReferer?: string;
  tags?: string[];
  fileSizeMB?: number;
  duration?: string;
  mimeType?: string;
  fileName?: string;
  storagePath?: string;
  driveFileId?: string;
  driveFolderId?: string;
  localMediaId?: string;
  localOnlyReason?: string;
  privateOriginBoardId?: string;
  isEncrypted?: boolean;
  sectionId?: string;
  uploadStatus?: 'uploading' | 'error';
  audioMarkers?: AudioMarker[];
  createdAt: string;
}

export interface Board {
  id: string;
  title: string;
  iconKey: 'gamepad' | 'plane' | 'grad' | 'briefcase' | 'bulb' | 'film' | 'heart' | 'folder';
  color?: string;
  layout: BoardLayout;
  updatedAt: string;
  coverImage?: string;
  items: SavedItem[];
  sections?: BoardSection[];
  checklist: ChecklistItem[];
  isPinned?: boolean;
  isStarred?: boolean;
  isArchived?: boolean;
  isTrashed?: boolean;
  trashedAtMs?: number;
  isShared?: boolean;
  isPrivate?: boolean;
  driveFolderId?: string;
  gridCol?: number;
  gridRow?: number;
  gridColSpan?: 1 | 2;
  gridRowSpan?: 1 | 2;
}

export interface UserProfile {
  displayName: string;
  avatarUrl?: string;
}

export interface PinoraNotification {
  id: string;
  text: string;
  time: string;
  read: boolean;
}

export interface TrashedItem {
  item: SavedItem;
  sourceBoardId: string;
  sourceBoardTitle: string;
  trashedAt: string;
  trashedAtMs?: number;
}

export interface PrivateVaultCryptoBundle {
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  wrapIvB64: string;
  wrappedKeyB64: string;
  recoverySaltB64: string;
  recoveryWrapIvB64: string;
  recoveryWrappedKeyB64: string;
  encryptedRecoveryKeyIvB64?: string;
  encryptedRecoveryKeyB64?: string;
}

export interface PinoraState {
  version: number;
  profile: UserProfile;
  boards: Board[];
  looseItems?: SavedItem[];
  privateLooseItems?: SavedItem[];
  trashedItems?: TrashedItem[];
  trashRetentionDays?: number;
  maxStorageMB: number;
  driveCapMB?: number;
  privatePasscodeHash?: string;
  privateVaultCrypto?: PrivateVaultCryptoBundle;
  privateAutoLockMinutes?: number;
  notifications: PinoraNotification[];
  updatedAt: number;
}

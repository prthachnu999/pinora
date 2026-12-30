import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { User } from '@supabase/supabase-js';
import { VersionChangelogModal, PINORA_VERSION } from './components/VersionChangelogModal';
import { AiSettingsModal } from './components/AiSettingsModal';
import { getGeminiApiKey } from './services/geminiAiService';
import { CloudShareModal, type ShareDraftTarget } from './components/CloudShareModal';
import { SharedLinkViewerModal } from './components/SharedLinkViewerModal';
import { ItemCardActions, ViewModeToggle, BoardHeaderActionsMenu } from './components/ItemCardActions';
import { extractShareTokenFromHash } from './services/cloudShareService';
import { sharePinoraItem, sharePinoraItemsBulk } from './services/webShareService';
import {
  Search,
  Plus,
  Home,
  LayoutGrid,
  Users,
  Archive,
  Trash2,
  CheckCircle2,
  Image as ImageIcon,
  Video,
  Music,
  FileText,
  Folder,
  Link2,
  CheckSquare,
  Bell,
  ChevronDown,
  MoreHorizontal,
  Pin,
  Star,
  Play,
  ChevronRight,
  Bookmark,
  Layers,
  Check,
  X,
  Upload,
  ExternalLink,
  Copy,
  Share2,
  RotateCcw,
  Menu,
  Sparkles,
  Wand2,
  CloudDownload,
  Download,
  FileUp,
  Cloud,
  CloudOff,
  Clock,
  StickyNote,
  Gamepad2,
  Plane,
  GraduationCap,
  Briefcase,
  Lightbulb,
  Film,
  Heart,
  FolderPlus,
  LogOut,
  User as UserIcon,
  Pencil,
  RefreshCw,
  Loader2,
  Maximize2,
  GripVertical,
  Palette,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  KeyRound,
  Send,
  List,
} from 'lucide-react';
import { supabase, isCloudConfigured } from './lib/supabase';
import {
  hasLocalState,
  hasPinoraContent,
  isAccountStorageKey,
  loadLocalState,
  preserveVaultMetadata,
  saveLocalState,
  pullCloudState,
  pushCloudState,
  subscribeToCloudState,
} from './services/storageService';
import {
  appendStudioFilesToItem,
  archiveItemMediaToDrive,
  classifyFile,
  clearAllLocalBlobs,
  deleteLocalBlob,
  extractAudioDuration,
  extractYouTubeId,
  generateImageThumbnail,
  generateVideoPoster,
  getAllItemDriveFileIds,
  getLocalBlob,
  getYouTubeThumbnail,
  isAudioItem,
  isItemArchivedToDrive,
  isShortcutFile,
  parseShortcutBlobToUrl,
  removeBoardDriveFolder,
  removeMediaAssets,
  resolveFreshDriveThumbnail,
  saveLocalBlob,
  syncItemEncryptionForPrivacyScope,
  uploadMediaFile,
} from './services/mediaService';
import {
  clearActiveVaultKey,
  createVaultCryptoBundle,
  getActiveVaultKey,
  hasActiveVaultKey,
  revealRecoveryKeyFromBundle,
  rewrapVaultBundleWithNewPasscode,
  setActiveVaultKey,
  unlockVaultWithPasscode,
  unlockVaultWithRecoveryKey,
} from './services/vaultCryptoService';
import {
  clearDriveRefreshToken,
  clearDriveToken,
  deleteDriveFile,
  fetchDriveFileBlob,
  fetchDriveQuota,
  getDriveToken,
  getOrCreateChildFolder,
  getOrCreatePinoraFolder,
  getOrCreatePinoraSubfolder,
  getOrCreatePinoraVaultFolder,
  inspectGoogleTokenScopes,
  listPinoraDriveFiles,
  LOOSE_DRIVE_FOLDER_NAME,
  moveDriveFileToSubfolder,
  moveDriveFolderScope,
  moveDriveItemToParent,
  refreshDriveTokenFromServer,
  renameDriveFolder,
  saveDriveRefreshToken,
  saveDriveToken,
  setDriveFolderColor,
  uploadFileToGoogleDrive,
  type DriveQuotaInfo,
  type GoogleTokenScopesStatus,
} from './services/googleDriveService';
import {
  detectPlatformFromUrl,
  extractFirstUrl,
  fetchLinkPreview,
  getGoogleFormEmbedUrl,
  getPlatformDisplayName,
  getWebAppDisplayInfo,
  isCloudDownloadableMediaUrl,
  isNonMediaWebAppUrl,
  type LinkPreviewResult,
} from './services/linkPreviewService';
import { downloadItemsBundle, extractFilesFromItems } from './services/zipService';
import {
  bridgePayloadsToFiles,
  getMpsAppUrl,
  sendCrossAppTransfer,
  subscribeCrossAppBridge,
  type MpsTargetModule,
} from './services/crossAppBridge';
import { MediaViewerModal } from './components/MediaViewerModal';
import { PullToRefresh } from './components/PullToRefresh';
import { UpdateBanner } from './components/UpdateBanner';
import { BoardWorkspaceModal, type WorkspaceLayoutMode } from './components/BoardWorkspaceModal';
import {
  FloatingBoardWindows,
  computeFloatingRowMetrics,
  type FloatingSlotIndex,
  type FloatingWindowState,
} from './components/FloatingBoardWindows';
import { CustomSelect, type CustomSelectOption } from './components/CustomSelect';
import { SmartThumb } from './components/SmartThumb';
import { WorkspaceCardPreview } from './components/WorkspaceCardPreview';
import type {
  Board,
  BoardLayout,
  BoardSection,
  ChecklistItem,
  ItemType,
  NavSection,
  PinoraState,
  QuickFilterType,
  SavedItem,
  TrashedItem,
} from './types/pinora';

const LOOSE_BOARD_ID = '__loose__';
const PRIVATE_LOOSE_BOARD_ID = '__private_loose__';

const TRASH_RETENTION_OPTIONS: CustomSelectOption[] = [
  { value: '7', label: 'ลบอัตโนมัติ 7 วัน' },
  { value: '15', label: 'ลบอัตโนมัติ 15 วัน' },
  { value: '30', label: 'ลบอัตโนมัติ 30 วัน', sublabel: 'ค่าเริ่มต้น' },
  { value: '60', label: 'ลบอัตโนมัติ 60 วัน' },
  { value: '0', label: 'ไม่ลบอัตโนมัติ', sublabel: 'เก็บไว้จนกว่าจะลบเอง' },
];

function getTrashRemainingLabel(trashedAtMs?: number, retentionDays: number = 30): string {
  if (retentionDays <= 0) return 'ไม่ลบอัตโนมัติ';
  const baseMs = trashedAtMs ?? Date.now();
  const expireMs = baseMs + retentionDays * 24 * 60 * 60 * 1000;
  const daysLeft = Math.ceil((expireMs - Date.now()) / (24 * 60 * 60 * 1000));
  if (daysLeft <= 0) return 'จะลบอัตโนมัติวันนี้';
  return `ลบอัตโนมัติในอีก ${daysLeft} วัน`;
}

const BOARD_ICON_OPTIONS: CustomSelectOption[] = [
  { value: 'folder', label: 'ทั่วไป' },
  { value: 'briefcase', label: 'โปรเจกต์งาน' },
  { value: 'grad', label: 'เรียนและพัฒนาตัวเอง' },
  { value: 'plane', label: 'ท่องเที่ยว' },
  { value: 'bulb', label: 'ไอเดีย' },
  { value: 'gamepad', label: 'พัฒนาเกม' },
  { value: 'film', label: 'คลังสื่อ' },
  { value: 'heart', label: 'ชีวิตส่วนตัว' },
];

const BOARD_LAYOUT_OPTIONS: CustomSelectOption[] = [
  { value: 'cover-simple', label: 'ภาพปก + รายการที่ต้องทำ' },
  { value: 'collage-2x2', label: 'รวมภาพคอลลาจ 2x2' },
  { value: 'video-feature', label: 'การ์ดวิดีโอเด่น' },
];

const BOARD_COLOR_PALETTE: { hex: string; name: string }[] = [
  { hex: '#AC725E', name: 'น้ำตาลดิน' },
  { hex: '#D06B64', name: 'แดงกุหลาบ' },
  { hex: '#F83A22', name: 'แดงสด' },
  { hex: '#FA573C', name: 'ส้มแดง' },
  { hex: '#FF7537', name: 'ส้มเข้ม' },
  { hex: '#FFAD46', name: 'ส้มทอง' },
  { hex: '#FAD165', name: 'เหลืองอุ่น' },
  { hex: '#FBE983', name: 'เหลืองพาสเทล' },
  { hex: '#B3DC6C', name: 'เขียวมะนาว' },
  { hex: '#7BD148', name: 'เขียวใบไม้' },
  { hex: '#16A765', name: 'เขียวมรกต' },
  { hex: '#42D692', name: 'เขียวมินต์' },
  { hex: '#92E1C0', name: 'เขียวอ่อน' },
  { hex: '#9FE1E7', name: 'ฟ้าไอซ์' },
  { hex: '#9FC6E7', name: 'ฟ้าอ่อน' },
  { hex: '#4986E7', name: 'น้ำเงินสด' },
  { hex: '#9A9CFF', name: 'ม่วงคราม' },
  { hex: '#B99AFF', name: 'ม่วงลาเวนเดอร์' },
  { hex: '#A47AE2', name: 'ม่วงเข้ม' },
  { hex: '#CD74E6', name: 'ม่วงออร์คิด' },
  { hex: '#F691B2', name: 'ชมพูสด' },
  { hex: '#CCA6AC', name: 'ชมพูตุ่น' },
  { hex: '#CABDBF', name: 'เทาอุ่น' },
  { hex: '#C2C2C2', name: 'เทาเงิน' },
];

const DRIVE_CAP_OPTIONS: CustomSelectOption[] = [
  { value: '0', label: 'ไม่จำกัด (ตามพื้นที่จริงของ Google Drive)', sublabel: 'แนะนำ' },
  { value: '5120', label: 'จำกัด 5 GB', sublabel: 'กันพื้นที่ไว้รับอีเมล/รูป' },
  { value: '10240', label: 'จำกัด 10 GB', sublabel: 'เหมาะกับบัญชีฟรี 15 GB' },
  { value: '15360', label: 'จำกัด 15 GB' },
  { value: '51200', label: 'จำกัด 50 GB' },
  { value: '102400', label: 'จำกัด 100 GB' },
  { value: '1048576', label: 'จำกัด 1 TB' },
];

type ThemeId = 'obsidian' | 'midnight' | 'emerald' | 'violet' | 'light';

const THEME_STORAGE_KEY = 'pinora_theme_v1';

const THEME_OPTIONS: {
  id: ThemeId;
  label: string;
  subtitle: string;
  swatchBg: string;
  swatchAccent: string;
}[] = [
  {
    id: 'obsidian',
    label: 'ออบซิเดียน',
    subtitle: 'ดำ-ขาว มินิมอล (ค่าเริ่มต้น)',
    swatchBg: '#07080A',
    swatchAccent: '#E4E4E7',
  },
  {
    id: 'midnight',
    label: 'มิดไนท์บลู',
    subtitle: 'น้ำเงินเข้ม สบายตา',
    swatchBg: '#060B17',
    swatchAccent: '#38BDF8',
  },
  {
    id: 'emerald',
    label: 'เอเมอรัลด์ดาร์ก',
    subtitle: 'เขียวมรกต โฟกัสลึก',
    swatchBg: '#050E0B',
    swatchAccent: '#10B981',
  },
  {
    id: 'violet',
    label: 'ไวโอเลตดาร์ก',
    subtitle: 'ม่วงอวกาศ ครีเอทีฟ',
    swatchBg: '#0B0714',
    swatchAccent: '#A855F7',
  },
  {
    id: 'light',
    label: 'สว่างมินิมอล',
    subtitle: 'โหมดสว่าง อ่านชัดกลางวัน',
    swatchBg: '#F3F5F8',
    swatchAccent: '#18181B',
  },
];

const PRIVATE_AUTOLOCK_OPTIONS: CustomSelectOption[] = [
  { value: '1', label: '1 นาที (เมื่อไม่ใช้งานหรือพับแอป)' },
  { value: '5', label: '5 นาที (แนะนำ)' },
  { value: '15', label: '15 นาที' },
  { value: '30', label: '30 นาที' },
  { value: '0', label: 'ล็อกเมื่อปิดแอป / รีเฟรชเท่านั้น' },
];

async function hashPasscode(raw: string): Promise<string> {
  const text = `pinora:v1:${raw}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback hash for non-secure contexts
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}

// ============================================================================
// GOOGLE BRAND ICON & HELPERS
// ============================================================================

function GoogleIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function renderBoardIcon(iconKey: Board['iconKey']) {
  switch (iconKey) {
    case 'gamepad':
      return <Gamepad2 className="w-4 h-4 text-zinc-200" />;
    case 'plane':
      return <Plane className="w-4 h-4 text-sky-500" />;
    case 'grad':
      return <GraduationCap className="w-4 h-4 text-zinc-200" />;
    case 'briefcase':
      return <Briefcase className="w-4 h-4 text-amber-600" />;
    case 'bulb':
      return <Lightbulb className="w-4 h-4 text-amber-500" />;
    case 'film':
      return <Film className="w-4 h-4 text-zinc-200" />;
    case 'heart':
      return <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />;
    default:
      return <FolderPlus className="w-4 h-4 text-zinc-200" />;
  }
}

function getBoardGradient(iconKey: Board['iconKey']): string {
  switch (iconKey) {
    case 'gamepad':
      return 'from-zinc-900 via-zinc-800 to-slate-700';
    case 'plane':
      return 'from-slate-900 via-zinc-800 to-slate-600';
    case 'grad':
      return 'from-neutral-900 via-zinc-800 to-neutral-600';
    case 'briefcase':
      return 'from-zinc-950 via-slate-800 to-zinc-700';
    case 'bulb':
      return 'from-zinc-900 via-neutral-700 to-zinc-600';
    case 'film':
      return 'from-black via-zinc-800 to-slate-700';
    case 'heart':
      return 'from-zinc-900 via-zinc-800 to-neutral-700';
    default:
      return 'from-zinc-950 via-zinc-800 to-slate-700';
  }
}

function getBoardProgress(board: Board): number {
  if (!board.checklist.length) return 0;
  const doneCount = board.checklist.filter((c) => c.done).length;
  return Math.round((doneCount / board.checklist.length) * 100);
}

function detectItemTypeFromInput(input: string): ItemType {
  const trimmed = input.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    if (/(youtube\.com|youtu\.be|vimeo\.com|\.mp4|\.webm)/i.test(trimmed)) return 'video';
    if (/\.(png|jpe?g|gif|webp|svg)(\?.*)?$/i.test(trimmed)) return 'image';
    if (/\.(pdf|zip|docx?|xlsx?|pptx?|csv|rar)(\?.*)?$/i.test(trimmed)) return 'file';
    return 'link';
  }
  return 'note';
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatStorageMB(mb: number): string {
  if (mb <= 0) return '0 MB';
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  if (gb >= 1024) {
    const tb = gb / 1024;
    return `${Number.isInteger(tb) ? tb : tb.toFixed(2).replace(/\.?0+$/, '')} TB`;
  }
  return `${Number.isInteger(gb) ? gb : gb.toFixed(2).replace(/\.?0+$/, '')} GB`;
}

// ============================================================================
// MAIN APPLICATION
// ============================================================================

export default function App() {
  const [state, setState] = useState<PinoraState>(() => loadLocalState());
  const [authUser, setAuthUser] = useState<User | null>(null);
  const authUserRef = useRef<User | null>(authUser);
  authUserRef.current = authUser;
  const [syncStatus, setSyncStatus] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveQuota, setDriveQuota] = useState<DriveQuotaInfo | null>(null);

  const [nav, setNav] = useState<NavSection>('home');
  const [quickFilter, setQuickFilter] = useState<QuickFilterType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals & Popovers
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [showBoardChecklist, setShowBoardChecklist] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [bulkDownload, setBulkDownload] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    variant?: 'danger' | 'primary';
    icon?: 'trash' | 'download' | 'lock' | 'unlock';
    onConfirm: () => void;
  } | null>(null);
  const [draggingLooseItem, setDraggingLooseItem] = useState<{
    itemId: string;
    sourceBoardId: string;
  } | null>(null);
  const [dockHoverTargetId, setDockHoverTargetId] = useState<string | null>(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceLayout, setWorkspaceLayout] = useState<WorkspaceLayoutMode>('2');
  const [workspacePanes, setWorkspacePanes] = useState<string[]>([
    LOOSE_BOARD_ID,
    LOOSE_BOARD_ID,
    LOOSE_BOARD_ID,
    LOOSE_BOARD_ID,
  ]);
  const [createBoardOpen, setCreateBoardOpen] = useState(false);

  useEffect(() => {
    setShowBoardChecklist(false);
    setSelectMode(false);
    setSelectedItemIds([]);
    setDetailSectionId('all');
    setDetailTagFilter(null);
    setShowAddSectionInput(false);
    setNewSectionName('');
  }, [selectedBoardId]);
  const [universalSaveOpen, setUniversalSaveOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [hasGeminiKey, setHasGeminiKey] = useState<boolean>(() => Boolean(getGeminiApiKey()));
  const [storageModalOpen, setStorageModalOpen] = useState(false);
  const [authInitialized, setAuthInitialized] = useState(!supabase);
  const driveAutoSyncedRef = useRef<string | null>(null);
  const [driveSyncTick, setDriveSyncTick] = useState(0);
  const lastPushedAtRef = useRef<number>(0);
  const [migratingDrive, setMigratingDrive] = useState<{
    active: boolean;
    current: number;
    total: number;
    percent: number;
    label: string;
  } | null>(null);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [googleSyncMenuOpen, setGoogleSyncMenuOpen] = useState(false);
  const [googleScopesStatus, setGoogleScopesStatus] = useState<GoogleTokenScopesStatus | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [openMenuBoardId, setOpenMenuBoardId] = useState<string | null>(null);

  // Private Space (RAM-only unlock state + AES-256-GCM Master Key — auto-locks on app close/refresh or timer)
  const [privateUnlocked, setPrivateUnlocked] = useState(false);
  const [privateModalMode, setPrivateModalMode] = useState<'setup' | 'unlock' | 'recovery' | 'settings' | null>(null);
  const [privatePassInput, setPrivatePassInput] = useState('');
  const [privatePassConfirm, setPrivatePassConfirm] = useState('');
  const [privateCurrentPassInput, setPrivateCurrentPassInput] = useState('');
  const [privateRecoveryKeyInput, setPrivateRecoveryKeyInput] = useState('');
  const [privateRecoveryKeyDisplay, setPrivateRecoveryKeyDisplay] = useState<string | null>(null);
  const [privateRecoveryCopied, setPrivateRecoveryCopied] = useState(false);
  const [privatePassError, setPrivatePassError] = useState<string | null>(null);
  const [showPrivatePass, setShowPrivatePass] = useState(false);
  const [privateAutoLockDraft, setPrivateAutoLockDraft] = useState<number>(5);
  const [newBoardIsPrivate, setNewBoardIsPrivate] = useState(false);
  const [pendingPrivateBoardId, setPendingPrivateBoardId] = useState<string | null>(null);
  const [pendingPrivateBoardIds, setPendingPrivateBoardIds] = useState<string[]>([]);
  const [pendingPrivateItemMove, setPendingPrivateItemMove] = useState<{
    sourceBoardId: string;
    itemIds: string[];
  } | null>(null);
  const logoTapRef = useRef<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });
  const privateLastActiveRef = useRef<number>(Date.now());
  const privateUnlockInPlaceRef = useRef<boolean>(false);

  // Multi-select mode on Home / Boards / Private Space (boards & loose items)
  const [boardSelectMode, setBoardSelectMode] = useState(false);
  const [selectedBoardIds, setSelectedBoardIds] = useState<string[]>([]);
  const [looseSelectMode, setLooseSelectMode] = useState(false);
  const [selectedLooseItemIds, setSelectedLooseItemIds] = useState<string[]>([]);
  const [bulkLooseMoveTarget, setBulkLooseMoveTarget] = useState<string>(LOOSE_BOARD_ID);
  const [bulkBoardItemMoveTarget, setBulkBoardItemMoveTarget] = useState<string>(LOOSE_BOARD_ID);
  const [marqueeBox, setMarqueeBox] = useState<{
    zone: 'boards' | 'loose' | 'detail';
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const lastSelectedBoardIdRef = useRef<string | null>(null);
  const lastSelectedLooseIdRef = useRef<string | null>(null);
  const lastSelectedDetailItemIdRef = useRef<string | null>(null);
  const marqueeJustFinishedRef = useRef<number>(0);

  useEffect(() => {
    setBoardSelectMode(false);
    setSelectedBoardIds([]);
    setLooseSelectMode(false);
    setSelectedLooseItemIds([]);
    lastSelectedBoardIdRef.current = null;
    lastSelectedLooseIdRef.current = null;
  }, [nav, quickFilter, privateUnlocked]);

  // Close all floating popovers/dropdowns when clicking or tapping empty space
  useEffect(() => {
    if (!themeMenuOpen && !googleSyncMenuOpen && !notifOpen && !profileMenuOpen && !openMenuBoardId && !searchFocused) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (target instanceof Element && target.closest('[data-pinora-popover="true"]')) {
        return;
      }
      setThemeMenuOpen(false);
      setGoogleSyncMenuOpen(false);
      setNotifOpen(false);
      setProfileMenuOpen(false);
      setOpenMenuBoardId(null);
      setSearchFocused(false);
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [themeMenuOpen, googleSyncMenuOpen, notifOpen, profileMenuOpen, openMenuBoardId, searchFocused]);
  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY) as ThemeId | null;
    return saved && ['obsidian', 'midnight', 'emerald', 'violet', 'light'].includes(saved)
      ? saved
      : 'obsidian';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [draggingBoardId, setDraggingBoardId] = useState<string | null>(null);
  const [dragOverBoardId, setDragOverBoardId] = useState<string | null>(null);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);
  const boardGridRef = useRef<HTMLElement | null>(null);
  const boardZoneRef = useRef<HTMLDivElement | null>(null);
  const [showFloatingPlusOverlay, setShowFloatingPlusOverlay] = useState(false);
  const [isRepositioningFloating, setIsRepositioningFloating] = useState(false);
  const [pointerBoardDrag, setPointerBoardDrag] = useState<{
    boardId: string;
    startX: number;
    startY: number;
    immediate?: boolean;
  } | null>(null);
  const boardDragJustFinishedRef = useRef<number>(0);
  const [studioPopup, setStudioPopup] = useState<{
    url: string;
    sourceBoardId: string;
    sourceItemId?: string;
    sourceTitle?: string;
    savedCount: number;
    saving?: boolean;
  } | null>(null);
  const [studioPopupDragY, setStudioPopupDragY] = useState(0);
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [itemViewMode, setItemViewMode] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem('pinora_item_view_mode_v1') === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const handleChangeItemViewMode = (mode: 'grid' | 'list') => {
    setItemViewMode(mode);
    try {
      localStorage.setItem('pinora_item_view_mode_v1', mode);
    } catch {
      // ignore
    }
  };
  const [boardCardSize, setBoardCardSize] = useState<'sm' | 'md' | 'lg'>(() => {
    try {
      const saved = localStorage.getItem('pinora_board_card_size_v1');
      return saved === 'sm' || saved === 'lg' ? saved : 'md';
    } catch {
      return 'md';
    }
  });
  const handleChangeBoardCardSize = (size: 'sm' | 'md' | 'lg') => {
    setBoardCardSize(size);
    try {
      localStorage.setItem('pinora_board_card_size_v1', size);
    } catch {
      // ignore
    }
  };
  const [looseCardSize, setLooseCardSize] = useState<'sm' | 'md' | 'lg' | 'list'>(() => {
    try {
      const saved = localStorage.getItem('pinora_loose_card_size_v1');
      return saved === 'sm' || saved === 'lg' || saved === 'list' ? saved : 'md';
    } catch {
      return 'md';
    }
  });
  const handleChangeLooseCardSize = (size: 'sm' | 'md' | 'lg' | 'list') => {
    setLooseCardSize(size);
    try {
      localStorage.setItem('pinora_loose_card_size_v1', size);
    } catch {
      // ignore
    }
  };
  const getLinkCardTint = (item: SavedItem): { box: string; icon: string; badge: string } => {
    const label = `${item.subtitle || ''} ${item.url || ''}`.toLowerCase();
    if (label.includes('forms')) {
      return {
        box: 'bg-violet-500/[0.08] border-violet-400/25 hover:bg-violet-500/[0.14]',
        icon: 'text-violet-300',
        badge: 'text-violet-200/90',
      };
    }
    if (label.includes('sheet') || label.includes('spreadsheet')) {
      return {
        box: 'bg-emerald-500/[0.08] border-emerald-400/25 hover:bg-emerald-500/[0.14]',
        icon: 'text-emerald-300',
        badge: 'text-emerald-200/90',
      };
    }
    if (label.includes('slides') || label.includes('presentation')) {
      return {
        box: 'bg-amber-500/[0.08] border-amber-400/25 hover:bg-amber-500/[0.14]',
        icon: 'text-amber-300',
        badge: 'text-amber-200/90',
      };
    }
    if (label.includes('docs.google.com/document') || label.includes('google docs')) {
      return {
        box: 'bg-sky-500/[0.08] border-sky-400/25 hover:bg-sky-500/[0.14]',
        icon: 'text-sky-300',
        badge: 'text-sky-200/90',
      };
    }
    if (label.includes('drive.google.com') || label.includes('google drive')) {
      return {
        box: 'bg-cyan-500/[0.08] border-cyan-400/25 hover:bg-cyan-500/[0.14]',
        icon: 'text-cyan-300',
        badge: 'text-cyan-200/90',
      };
    }
    return {
      box: 'bg-white/[0.05] border-white/10 hover:bg-white/[0.08]',
      icon: 'text-zinc-300',
      badge: 'text-zinc-400',
    };
  };
  const renderWebAppIcon = (item: SavedItem, compact = false) => {
    const label = `${item.subtitle || ''} ${item.url || ''}`.toLowerCase();
    const cls = compact ? 'w-6 h-6 rounded-md' : 'w-11 h-11 rounded-xl';
    const svgCls = compact ? 'w-4 h-4' : 'w-6 h-6';
    if (label.includes('forms')) {
      return (
        <span className={`${cls} bg-violet-500/90 text-white flex items-center justify-center shadow-sm`}>
          <svg viewBox="0 0 24 24" className={svgCls} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="7" cy="8" r="1" fill="currentColor" stroke="none" />
            <line x1="11" y1="8" x2="17.5" y2="8" />
            <circle cx="7" cy="12" r="1" fill="currentColor" stroke="none" />
            <line x1="11" y1="12" x2="17.5" y2="12" />
            <circle cx="7" cy="16" r="1" fill="currentColor" stroke="none" />
            <line x1="11" y1="16" x2="15" y2="16" />
          </svg>
        </span>
      );
    }
    if (label.includes('sheet') || label.includes('spreadsheet')) {
      return (
        <span className={`${cls} bg-emerald-500/90 text-white flex items-center justify-center shadow-sm`}>
          <svg viewBox="0 0 24 24" className={svgCls} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="5" width="16" height="14" rx="2" />
            <line x1="4" y1="10" x2="20" y2="10" />
            <line x1="10" y1="10" x2="10" y2="19" />
            <line x1="4" y1="14.5" x2="20" y2="14.5" />
          </svg>
        </span>
      );
    }
    if (label.includes('slides') || label.includes('presentation')) {
      return (
        <span className={`${cls} bg-amber-500/90 text-white flex items-center justify-center shadow-sm`}>
          <svg viewBox="0 0 24 24" className={svgCls} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="6" width="16" height="12" rx="2" />
            <rect x="7" y="9" width="10" height="6" rx="1" />
          </svg>
        </span>
      );
    }
    if (label.includes('docs.google.com/document') || label.includes('google docs')) {
      return (
        <span className={`${cls} bg-sky-500/90 text-white flex items-center justify-center shadow-sm`}>
          <svg viewBox="0 0 24 24" className={svgCls} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <line x1="7" y1="8" x2="17" y2="8" />
            <line x1="7" y1="12" x2="17" y2="12" />
            <line x1="7" y1="16" x2="13" y2="16" />
          </svg>
        </span>
      );
    }
    if (label.includes('drive.google.com') || label.includes('google drive')) {
      return (
        <span className={`${cls} bg-cyan-500/90 text-white flex items-center justify-center shadow-sm`}>
          <svg viewBox="0 0 24 24" className={svgCls} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <polygon points="12 4 20 18 4 18" />
          </svg>
        </span>
      );
    }
    return <Link2 className={`${compact ? 'w-4 h-4' : 'w-6 h-6'} text-zinc-300`} />;
  };
  const [cloudShareModal, setCloudShareModal] = useState<{
    open: boolean;
    tab: 'create' | 'manage';
    target: ShareDraftTarget | null;
  }>({ open: false, tab: 'create', target: null });
  const [incomingShareToken, setIncomingShareToken] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractShareTokenFromHash(window.location.hash) : null
  );

  useEffect(() => {
    const syncShareHash = () => {
      const tk = extractShareTokenFromHash(window.location.hash);
      if (tk) setIncomingShareToken(tk);
    };
    window.addEventListener('hashchange', syncShareHash);
    return () => window.removeEventListener('hashchange', syncShareHash);
  }, []);
  const studioPopupTouchStartYRef = useRef<number | null>(null);
  const studioPopupRef = useRef(studioPopup);
  useEffect(() => {
    studioPopupRef.current = studioPopup;
    if (!studioPopup) {
      setStudioPopupDragY(0);
      studioPopupTouchStartYRef.current = null;
    }
  }, [studioPopup]);
  const [floatingWindows, setFloatingWindows] = useState<FloatingWindowState[]>([]);
  const floatingZCounterRef = useRef(1);
  const floatingSavedBoundsRef = useRef<
    Record<
      string,
      {
        slotCol: FloatingSlotIndex;
        slotRow: FloatingSlotIndex;
        width: number;
        height: number;
        viewMode: 'grid' | 'list';
      }
    >
  >({});
  const floatingHydratedKeyRef = useRef<string>('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [editProfileName, setEditProfileName] = useState(state.profile.displayName);

  const [viewerItem, setViewerItem] = useState<SavedItem | null>(null);
  const [viewerPreviewFile, setViewerPreviewFile] = useState<File | null>(null);
  const [viewerList, setViewerList] = useState<SavedItem[]>([]);
  const [modalDragging, setModalDragging] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<
    {
      id: string;
      file: File;
      type: ItemType;
      title: string;
      sizeMB: number;
      thumbnail: string;
      duration?: string;
      convertedUrl?: string;
      status: 'ready' | 'uploading' | 'done' | 'error';
    }[]
  >([]);
  const [uploadProgress, setUploadProgress] = useState<{
    active: boolean;
    current: number;
    total: number;
    percent?: number;
    label: string;
  } | null>(null);

  const [saveTargetBoardId, setSaveTargetBoardId] = useState<string>('');
  const [inlineNewBoardName, setInlineNewBoardName] = useState('');
  const [saveType, setSaveType] = useState<ItemType>('link');
  const [saveTitle, setSaveTitle] = useState('');
  const [saveDescription, setSaveDescription] = useState('');
  const [saveTagsInput, setSaveTagsInput] = useState('');
  const [saveUrlOrContent, setSaveUrlOrContent] = useState('');
  const [saveThumbnail, setSaveThumbnail] = useState<string>('');
  const [saveFileSizeMB, setSaveFileSizeMB] = useState<number | undefined>(undefined);
  const [linkPreview, setLinkPreview] = useState<LinkPreviewResult | null>(null);
  const [linkPreviewLoading, setLinkPreviewLoading] = useState(false);
  const [linkPreviewImgError, setLinkPreviewImgError] = useState(false);
  const [saveMultiMediaMode, setSaveMultiMediaMode] = useState<'bundle' | 'split'>('bundle');
  const [saveArchiveLinkToDrive, setSaveArchiveLinkToDrive] = useState(true);
  const [archivingItemProgress, setArchivingItemProgress] = useState<{
    current: number;
    total: number;
    pct: number;
    phase?: 'downloading' | 'uploading';
  } | null>(null);
  const [driveBgProgress, setDriveBgProgress] = useState<{
    active: boolean;
    itemId: string;
    itemTitle: string;
    isPrivate: boolean;
    itemIndex: number;
    itemTotal: number;
    slideCurrent: number;
    slideTotal: number;
    fileName: string;
    pct: number;
    phase: 'downloading' | 'uploading';
  } | null>(null);
  const autoArchivedItemIdsRef = useRef<Set<string>>(new Set());
  const autoArchiveRunningRef = useRef(false);
  const autoMigratedShortcutIdsRef = useRef<Set<string>>(new Set());
  const cleanedWebAppLinkIdsRef = useRef<Set<string>>(new Set());
  const [archivingIds, setArchivingIds] = useState<string[]>([]);
  const archivingIdsRef = useRef<Set<string>>(new Set());
  const [isSavingUniversal, setIsSavingUniversal] = useState(false);
  const isSavingUniversalRef = useRef(false);
  const linkPreviewReqIdRef = useRef(0);
  const userEditedTitleRef = useRef(false);
  const userEditedDescriptionRef = useRef(false);
  const lastPreviewUrlRef = useRef('');

  const [editingItem, setEditingItem] = useState<{ boardId: string; item: SavedItem } | null>(null);
  const [editItemTitle, setEditItemTitle] = useState('');
  const [editItemTags, setEditItemTags] = useState('');
  const [editItemUrlOrContent, setEditItemUrlOrContent] = useState('');
  const [editItemTargetBoardId, setEditItemTargetBoardId] = useState('');
  const [editItemSectionId, setEditItemSectionId] = useState('');
  const [saveTargetSectionId, setSaveTargetSectionId] = useState('');
  const [bgUploadState, setBgUploadState] = useState<{
    active: boolean;
    total: number;
    done: number;
    pct: number;
    loadedMB: number;
    totalMB: number;
    label: string;
  } | null>(null);

  const [editingBoard, setEditingBoard] = useState<Board | null>(null);
  const [editBoardTitle, setEditBoardTitle] = useState('');
  const [editBoardIcon, setEditBoardIcon] = useState<Board['iconKey']>('folder');
  const [editBoardColor, setEditBoardColor] = useState<string>('');
  const [editBoardLayout, setEditBoardLayout] = useState<BoardLayout>('cover-simple');

  const [newBoardTitle, setNewBoardTitle] = useState('');
  const [newBoardIcon, setNewBoardIcon] = useState<Board['iconKey']>('folder');
  const [newBoardColor, setNewBoardColor] = useState<string>('');
  const [newBoardLayout, setNewBoardLayout] = useState<BoardLayout>('cover-simple');
  const [newBoardTasks, setNewBoardTasks] = useState('');

  const [newTaskInput, setNewTaskInput] = useState('');
  const [detailFilter, setDetailFilter] = useState<'all' | ItemType>('all');
  const [detailSectionId, setDetailSectionId] = useState<string>('all');
  const [detailTagFilter, setDetailTagFilter] = useState<string | null>(null);
  const [showAddSectionInput, setShowAddSectionInput] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const syncTimer = useRef<number | null>(null);
  const isHydratingCloud = useRef(false);
  const hydratedAccountRef = useRef<string | null>(null);
  const stateRef = useRef<PinoraState>(state);
  stateRef.current = state;

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileImportRef = useRef<HTMLInputElement | null>(null);
  const universalFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // --------------------------------------------------------------------------
  // ANDROID / BROWSER BACK BUTTON HANDLER FOR MODALS, DRAWERS & SUB-VIEWS
  // Prevents swiping back on mobile PWA from immediately exiting the app
  // --------------------------------------------------------------------------
  const hasActiveLayer = Boolean(
    confirmDelete ||
      privateModalMode ||
      viewerItem ||
      editingItem ||
      editingBoard ||
      universalSaveOpen ||
      createBoardOpen ||
      storageModalOpen ||
      authModalOpen ||
      profileEditOpen ||
      selectedBoardId ||
      mobileMenuOpen ||
      notifOpen ||
      themeMenuOpen ||
      profileMenuOpen ||
      openMenuBoardId ||
      boardSelectMode ||
      looseSelectMode ||
      nav !== 'home' ||
      quickFilter !== 'all'
  );
  const hasSentinelRef = useRef(false);
  const ignoreNextPopRef = useRef(false);
  const layerStateRef = useRef({
    confirmDelete,
    privateModalMode,
    viewerItem,
    editingItem,
    editingBoard,
    universalSaveOpen,
    uploadActive: Boolean(uploadProgress?.active),
    createBoardOpen,
    storageModalOpen,
    authModalOpen,
    profileEditOpen,
    selectedBoardId,
    mobileMenuOpen,
    notifOpen,
    themeMenuOpen,
    profileMenuOpen,
    openMenuBoardId,
    boardSelectMode,
    looseSelectMode,
    nav,
    quickFilter,
  });
  layerStateRef.current = {
    confirmDelete,
    privateModalMode,
    viewerItem,
    editingItem,
    editingBoard,
    universalSaveOpen,
    uploadActive: Boolean(uploadProgress?.active),
    createBoardOpen,
    storageModalOpen,
    authModalOpen,
    profileEditOpen,
    selectedBoardId,
    mobileMenuOpen,
    notifOpen,
    themeMenuOpen,
    profileMenuOpen,
    openMenuBoardId,
    boardSelectMode,
    looseSelectMode,
    nav,
    quickFilter,
  };

  useEffect(() => {
    if (hasActiveLayer && !hasSentinelRef.current) {
      window.history.pushState({ __pinoraLayer: true }, '');
      hasSentinelRef.current = true;
    } else if (!hasActiveLayer && hasSentinelRef.current) {
      hasSentinelRef.current = false;
      if (window.history.state && (window.history.state as { __pinoraLayer?: boolean }).__pinoraLayer) {
        ignoreNextPopRef.current = true;
        window.history.back();
      }
    }
  }, [hasActiveLayer]);

  useEffect(() => {
    const onPopState = () => {
      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        return;
      }
      const cur = layerStateRef.current;
      let closedLayer: string | null = null;

      if (cur.confirmDelete) {
        setConfirmDelete(null);
        closedLayer = 'confirmDelete';
      } else if (cur.privateModalMode) {
        setPrivateModalMode(null);
        setPrivatePassInput('');
        setPrivatePassConfirm('');
        setPrivateCurrentPassInput('');
        setPrivatePassError(null);
        setShowPrivatePass(false);
        setPendingPrivateBoardId(null);
        closedLayer = 'privateModalMode';
      } else if (cur.viewerItem) {
        setViewerItem(null);
        setViewerPreviewFile(null);
        closedLayer = 'viewerItem';
      } else if (cur.editingItem) {
        setEditingItem(null);
        closedLayer = 'editingItem';
      } else if (cur.editingBoard) {
        setEditingBoard(null);
        closedLayer = 'editingBoard';
      } else if (cur.universalSaveOpen) {
        if (!cur.uploadActive) {
          setUniversalSaveOpen(false);
        }
        closedLayer = 'universalSaveOpen';
      } else if (cur.createBoardOpen) {
        setCreateBoardOpen(false);
        setNewBoardIsPrivate(false);
        closedLayer = 'createBoardOpen';
      } else if (cur.storageModalOpen) {
        setStorageModalOpen(false);
        closedLayer = 'storageModalOpen';
      } else if (cur.authModalOpen) {
        setAuthModalOpen(false);
        closedLayer = 'authModalOpen';
      } else if (cur.profileEditOpen) {
        setProfileEditOpen(false);
        closedLayer = 'profileEditOpen';
      } else if (cur.selectedBoardId) {
        setSelectedBoardId(null);
        closedLayer = 'selectedBoardId';
      } else if (cur.mobileMenuOpen) {
        setMobileMenuOpen(false);
        closedLayer = 'mobileMenuOpen';
      } else if (cur.notifOpen || cur.themeMenuOpen || cur.profileMenuOpen || cur.openMenuBoardId) {
        setNotifOpen(false);
        setThemeMenuOpen(false);
        setGoogleSyncMenuOpen(false);
        setProfileMenuOpen(false);
        setOpenMenuBoardId(null);
        closedLayer = 'menus';
      } else if (cur.boardSelectMode || cur.looseSelectMode) {
        setBoardSelectMode(false);
        setSelectedBoardIds([]);
        setLooseSelectMode(false);
        setSelectedLooseItemIds([]);
        closedLayer = 'selectModes';
      } else if (cur.nav !== 'home' || cur.quickFilter !== 'all') {
        setNav('home');
        setQuickFilter('all');
        closedLayer = 'nav';
      }

      if (!closedLayer) {
        hasSentinelRef.current = false;
        return;
      }

      const willStillHaveLayer = Boolean(
        (closedLayer !== 'confirmDelete' && cur.confirmDelete) ||
          (closedLayer !== 'privateModalMode' && cur.privateModalMode) ||
          (closedLayer !== 'viewerItem' && cur.viewerItem) ||
          (closedLayer !== 'editingItem' && cur.editingItem) ||
          (closedLayer !== 'editingBoard' && cur.editingBoard) ||
          (closedLayer !== 'universalSaveOpen' && cur.universalSaveOpen) ||
          (closedLayer === 'universalSaveOpen' && cur.uploadActive) ||
          (closedLayer !== 'createBoardOpen' && cur.createBoardOpen) ||
          (closedLayer !== 'storageModalOpen' && cur.storageModalOpen) ||
          (closedLayer !== 'authModalOpen' && cur.authModalOpen) ||
          (closedLayer !== 'profileEditOpen' && cur.profileEditOpen) ||
          (closedLayer !== 'selectedBoardId' && cur.selectedBoardId) ||
          (closedLayer !== 'mobileMenuOpen' && cur.mobileMenuOpen) ||
          (closedLayer !== 'menus' &&
            (cur.notifOpen || cur.themeMenuOpen || cur.profileMenuOpen || cur.openMenuBoardId)) ||
          (closedLayer !== 'selectModes' && (cur.boardSelectMode || cur.looseSelectMode)) ||
          (closedLayer !== 'nav' && (cur.nav !== 'home' || cur.quickFilter !== 'all'))
      );

      if (willStillHaveLayer) {
        window.history.pushState({ __pinoraLayer: true }, '');
        hasSentinelRef.current = true;
      } else {
        hasSentinelRef.current = false;
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // --------------------------------------------------------------------------
  // GOOGLE LOGIN & SUPABASE CLOUD SYNC
  // --------------------------------------------------------------------------

  const refreshDriveStatus = useCallback(
    async (userId?: string | null, providerToken?: string | null, providerRefreshToken?: string | null) => {
      if (!userId) {
        setDriveConnected(false);
        setDriveQuota(null);
        return;
      }
      if (providerRefreshToken) {
        void saveDriveRefreshToken(userId, providerRefreshToken);
      }
      if (providerToken) {
        saveDriveToken(userId, providerToken);
      }
      let token = providerToken || getDriveToken(userId);
      if (!token) {
        token = await refreshDriveTokenFromServer(userId);
      }
      setDriveConnected(Boolean(token));
      if (token) {
        let quota = await fetchDriveQuota(token);
        if (!quota && !getDriveToken(userId)) {
          const renewed = await refreshDriveTokenFromServer(userId);
          if (renewed) {
            quota = await fetchDriveQuota(renewed);
          }
        }
        setDriveQuota(quota);
        if (!quota && !getDriveToken(userId)) {
          setDriveConnected(false);
        } else if (quota) {
          setDriveConnected(true);
        }
      } else {
        setDriveQuota(null);
      }
    },
    []
  );

  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      const session = data.session;
      setAuthUser(session?.user ?? null);
      setAuthInitialized(true);
      void refreshDriveStatus(session?.user?.id, session?.provider_token, session?.provider_refresh_token);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session?.user) {
        isHydratingCloud.current = true;
        hydratedAccountRef.current = null;
        setAuthUser(null);
        setState(loadLocalState('guest'));
        window.setTimeout(() => {
          isHydratingCloud.current = false;
        }, 300);
      } else {
        setAuthUser(session.user);
      }
      setAuthInitialized(true);
      void refreshDriveStatus(session?.user?.id, session?.provider_token, session?.provider_refresh_token);
    });

    const handleVisibilityAuth = () => {
      if (!supabase) return;
      if (document.visibilityState === 'visible') {
        void supabase.auth.startAutoRefresh();
      } else {
        void supabase.auth.stopAutoRefresh();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityAuth);

    return () => {
      listener.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityAuth);
    };
  }, [refreshDriveStatus]);

  // Silently renew Google Drive access token before 60-minute expiry
  useEffect(() => {
    if (!authUser?.id) return;
    const timer = window.setInterval(() => {
      void refreshDriveStatus(authUser.id);
    }, 45 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [authUser?.id, refreshDriveStatus]);

  useEffect(() => {
    if (!authUser || !supabase) {
      hydratedAccountRef.current = null;
      setSyncStatus('local');
      return;
    }

    let cancelled = false;
    isHydratingCloud.current = true;
    if (syncTimer.current) window.clearTimeout(syncTimer.current);
    setSyncStatus('syncing');

    const localExists = hasLocalState(authUser.id);
    const accountLocal = loadLocalState(authUser.id);

    pullCloudState(authUser.id).then((remote) => {
      if (cancelled) return;

      const remoteHasData = Boolean(remote && hasPinoraContent(remote));
      const localHasData = hasPinoraContent(accountLocal);
      const shouldUseRemote = Boolean(
        remote &&
          (!localExists ||
            remote.updatedAt >= accountLocal.updatedAt ||
            (remoteHasData && !localHasData && accountLocal.updatedAt === 0))
      );
      const rawWinner = shouldUseRemote && remote ? remote : accountLocal;
      const fallbackSource = shouldUseRemote && remote ? accountLocal : remote;
      const nextState = preserveVaultMetadata(rawWinner, fallbackSource);

      hydratedAccountRef.current = authUser.id;
      setState(nextState);
      saveLocalState(nextState, authUser.id);
      window.setTimeout(() => {
        isHydratingCloud.current = false;
      }, 300);

      if (shouldUseRemote) {
        setSyncStatus('synced');
        showToast('ซิงค์ข้อมูลจากบัญชี Google เรียบร้อย');
      } else if (localHasData || (!remote && localExists)) {
        const stateToPush: PinoraState = {
          ...nextState,
          updatedAt: nextState.updatedAt > 0 ? nextState.updatedAt : Date.now(),
        };
        lastPushedAtRef.current = stateToPush.updatedAt;
        pushCloudState(authUser.id, stateToPush).then((ok) => {
          if (!cancelled) setSyncStatus(ok ? 'synced' : 'error');
        });
      } else {
        setSyncStatus('synced');
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.id]);

  // Auto-pull newer cloud updates when returning to this tab/app from another device or domain
  useEffect(() => {
    if (!authUser?.id || !supabase) return;
    const syncOnFocus = async () => {
      if (document.visibilityState === 'hidden') return;
      if (hydratedAccountRef.current !== authUser.id || isHydratingCloud.current) return;
      const remote = await pullCloudState(authUser.id);
      if (!remote) return;
      const current = stateRef.current;
      const remoteHasNewVaultKey = Boolean(remote.privateVaultCrypto && !current.privateVaultCrypto);
      if (
        remote.updatedAt > current.updatedAt ||
        remoteHasNewVaultKey ||
        (hasPinoraContent(remote) && !hasPinoraContent(current) && current.updatedAt === 0)
      ) {
        const mergedRemote = preserveVaultMetadata(remote, current);
        isHydratingCloud.current = true;
        setState(mergedRemote);
        saveLocalState(mergedRemote, authUser.id);
        setSyncStatus('synced');
        window.setTimeout(() => {
          isHydratingCloud.current = false;
        }, 300);
      }
    };
    const onVisibility = () => { void syncOnFocus(); };
    const onFocus = () => { void syncOnFocus(); };
    const onStorage = (ev: StorageEvent) => {
      if (!isAccountStorageKey(ev.key, authUser.id)) return;
      const latestLocal = loadLocalState(authUser.id);
      const current = stateRef.current;
      const adoptedNewVaultKey = Boolean(latestLocal.privateVaultCrypto && !current.privateVaultCrypto);
      if (latestLocal.updatedAt > current.updatedAt || adoptedNewVaultKey) {
        const merged = preserveVaultMetadata(latestLocal, current);
        isHydratingCloud.current = true;
        setState(merged);
        window.setTimeout(() => {
          isHydratingCloud.current = false;
        }, 300);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);

    const unsubscribeRealtime = subscribeToCloudState(authUser.id, (remote) => {
      if (hydratedAccountRef.current !== authUser.id || isHydratingCloud.current) return;
      // Ignore echoes of our own recent push
      if (remote.updatedAt > 0 && remote.updatedAt === lastPushedAtRef.current) return;
      const current = stateRef.current;
      const remoteHasNewVaultKey = Boolean(remote.privateVaultCrypto && !current.privateVaultCrypto);
      if (
        remote.updatedAt > current.updatedAt ||
        remoteHasNewVaultKey ||
        (hasPinoraContent(remote) && !hasPinoraContent(current) && current.updatedAt === 0)
      ) {
        const mergedRemote = preserveVaultMetadata(remote, current);
        isHydratingCloud.current = true;
        setState(mergedRemote);
        saveLocalState(mergedRemote, authUser.id);
        setSyncStatus('synced');
        window.setTimeout(() => {
          isHydratingCloud.current = false;
        }, 300);
        if (remote.updatedAt > current.updatedAt) {
          showToast('อัปเดตข้อมูลจากอุปกรณ์อื่นเรียบร้อย');
        }
      }
    });

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      unsubscribeRealtime();
    };
  }, [authUser?.id]);

  useEffect(() => {
    if (!authInitialized || isHydratingCloud.current) return;
    if (authUser && hydratedAccountRef.current !== authUser.id) return;
    saveLocalState(state, authUser?.id ?? 'guest');

    if (!authUser || !supabase) return;

    setSyncStatus('syncing');
    if (syncTimer.current) window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(async () => {
      lastPushedAtRef.current = state.updatedAt || Date.now();
      const ok = await pushCloudState(authUser.id, state);
      setSyncStatus(ok ? 'synced' : 'error');
    }, 800);

    return () => {
      if (syncTimer.current) window.clearTimeout(syncTimer.current);
    };
  }, [state, authUser, authInitialized]);

  // Handle PWA Web Share Target (both POST files+text via Service Worker and GET links/text)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('shared_target') === '1' && 'caches' in window) {
      window.history.replaceState({}, document.title, window.location.pathname);
      (async () => {
        try {
          const cache = await caches.open('pinora-share-target-v1');
          const metaRes = await cache.match('./__shared_meta');
          if (!metaRes) return;
          const meta = (await metaRes.json()) as {
            title?: string;
            text?: string;
            url?: string;
            files?: { key: string; name: string; type: string }[];
          };
          const sharedFiles: File[] = [];
          for (const f of meta.files || []) {
            const fileRes = await cache.match(f.key);
            if (!fileRes) continue;
            const blob = await fileRes.blob();
            sharedFiles.push(new File([blob], f.name, { type: f.type || blob.type }));
          }
          await caches.delete('pinora-share-target-v1');

          const combined = (meta.url || meta.text || '').trim();
          if (sharedFiles.length > 0) {
            void processDroppedFilesOrText(sharedFiles, combined || undefined);
            if (meta.title?.trim() && sharedFiles.length === 1) {
              setSaveTitle(meta.title.trim());
            }
          } else if (combined || meta.title?.trim()) {
            const detected = detectItemTypeFromInput(combined || meta.title || '');
            const hasUrl = Boolean(extractFirstUrl(combined));
            setSaveTargetBoardId(LOOSE_BOARD_ID);
            setSaveType(detected);
            setSaveTitle(hasUrl ? '' : (meta.title || '').trim());
            setSaveDescription('');
            setSaveUrlOrContent(combined);
            setSaveThumbnail(getYouTubeThumbnail(combined) || '');
            setLinkPreview(null);
            setSaveMultiMediaMode('bundle');
            userEditedTitleRef.current = false;
            userEditedDescriptionRef.current = false;
            lastPreviewUrlRef.current = '';
            setUniversalSaveOpen(true);
          }
        } catch {
          // Ignore cache read errors
        }
      })();
      return;
    }

    const sharedUrl = params.get('share_url') || '';
    const sharedText = params.get('share_text') || '';
    const sharedTitle = params.get('share_title') || '';
    const combined = (sharedUrl || sharedText).trim();
    if (combined || sharedTitle.trim()) {
      const detected = detectItemTypeFromInput(combined || sharedTitle);
      const hasUrl = Boolean(extractFirstUrl(combined));
      setSaveTargetBoardId(LOOSE_BOARD_ID);
      setSaveType(detected);
      setSaveTitle(hasUrl ? '' : sharedTitle.trim());
      setSaveDescription('');
      setSaveUrlOrContent(combined);
      setSaveThumbnail(getYouTubeThumbnail(combined) || '');
      setLinkPreview(null);
      setSaveMultiMediaMode('bundle');
      userEditedTitleRef.current = false;
      userEditedDescriptionRef.current = false;
      lastPreviewUrlRef.current = '';
      setUniversalSaveOpen(true);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Receive direct files/links from My-Personal-Space (Studio OS) via Shared IndexedDB + BroadcastChannel
  useEffect(() => {
    const handleIncomingTransfer = async (transfer: { title?: string; url?: string; text?: string; files?: import('./services/crossAppBridge').BridgeFilePayload[] }) => {
      const files = bridgePayloadsToFiles(transfer.files || []);
      const combined = (transfer.url || transfer.text || '').trim();
      const activePopup = studioPopupRef.current;

      // When Studio OS is open as an in-app popup, auto-save directly WITHOUT closing popup or overwriting previous checkpoints!
      if (activePopup && files.length > 0) {
        setStudioPopup((prev) => (prev ? { ...prev, saving: true } : null));
        try {
          const curState = stateRef.current;
          const targetBoardId = activePopup.sourceBoardId || LOOSE_BOARD_ID;
          const isPrivateLoose = targetBoardId === PRIVATE_LOOSE_BOARD_ID;
          const targetBoard =
            targetBoardId === LOOSE_BOARD_ID || isPrivateLoose
              ? undefined
              : curState.boards.find((b) => b.id === targetBoardId);
          const driveFolder = targetBoard
            ? { folderName: targetBoard.title, folderId: targetBoard.driveFolderId, isPrivate: Boolean(targetBoard.isPrivate) }
            : { isPrivate: isPrivateLoose };

          // Case 1: Sent from a specific item -> append new Studio OS version(s) into that item's mediaItems & Drive subfolder!
          const sourceItem = activePopup.sourceItemId
            ? targetBoard
              ? targetBoard.items.find((it) => it.id === activePopup.sourceItemId)
              : isPrivateLoose
              ? (curState.privateLooseItems ?? []).find((it) => it.id === activePopup.sourceItemId)
              : (curState.looseItems ?? []).find((it) => it.id === activePopup.sourceItemId)
            : undefined;

          if (sourceItem) {
            const currentUserId = authUserRef.current?.id;
            const { updatedItem, boardDriveFolderId } = await appendStudioFilesToItem(
              sourceItem,
              files,
              currentUserId,
              driveFolder
            );
            updateState((prev) => {
              if (targetBoardId === LOOSE_BOARD_ID) {
                return {
                  ...prev,
                  looseItems: (prev.looseItems ?? []).map((it) => (it.id === sourceItem.id ? updatedItem : it)),
                };
              }
              if (targetBoardId === PRIVATE_LOOSE_BOARD_ID) {
                return {
                  ...prev,
                  privateLooseItems: (prev.privateLooseItems ?? []).map((it) => (it.id === sourceItem.id ? updatedItem : it)),
                };
              }
              return {
                ...prev,
                boards: prev.boards.map((b) =>
                  b.id === targetBoardId
                    ? {
                        ...b,
                        updatedAt: 'อัปเดตเมื่อสักครู่',
                        driveFolderId: boardDriveFolderId || b.driveFolderId,
                        coverImage: b.coverImage || updatedItem.thumbnail,
                        items: b.items.map((it) => (it.id === sourceItem.id ? updatedItem : it)),
                      }
                    : b
                ),
              };
            });
            setStudioPopup((prev) =>
              prev ? { ...prev, saving: false, savedCount: prev.savedCount + files.length } : null
            );
            showToast(
              `บันทึกเข้า "${sourceItem.title}" แล้ว (+${files.length} ไฟล์ • รวม ${updatedItem.mediaItems?.length || 1} สื่อ)`
            );
            return;
          }

          // Case 2: Opened from header or multi-select -> save as a new item in targetBoardId (or loose home)
          const firstFile = files[0];
          const firstType = classifyFile(firstFile);
          const newItemId = uid('item');
          let newItem: SavedItem;
          let boardDriveFolderId = targetBoard?.driveFolderId;

          const currentUserId = authUserRef.current?.id;
          if (files.length === 1) {
            const uploaded = await uploadMediaFile(firstFile, newItemId, currentUserId, undefined, driveFolder);
            if (uploaded.driveFolderId && !boardDriveFolderId) boardDriveFolderId = uploaded.driveFolderId;
            let thumb: string | undefined;
            if (firstType === 'image') {
              thumb = (await generateImageThumbnail(firstFile)) || undefined;
            } else if (firstType === 'video') {
              const poster = await generateVideoPoster(firstFile);
              thumb = poster.thumbnail || undefined;
            }
            newItem = {
              id: newItemId,
              type: firstType,
              title: firstFile.name.replace(/\.[^/.]+$/, '') || firstFile.name,
              fileName: firstFile.name,
              mimeType: firstFile.type || 'application/octet-stream',
              fileSizeMB: +(firstFile.size / (1024 * 1024)).toFixed(2),
              thumbnail: thumb,
              driveFileId: uploaded.driveFileId,
              localMediaId: uploaded.localMediaId,
              storagePath: uploaded.storagePath,
              isEncrypted: uploaded.isEncrypted,
              createdAt: 'เมื่อสักครู่',
            };
          } else {
            const baseItem: SavedItem = {
              id: newItemId,
              type: firstType,
              title: transfer.title?.trim() || `${files.length} ไฟล์จาก Studio OS`,
              mediaItems: [],
              createdAt: 'เมื่อสักครู่',
            };
            const res = await appendStudioFilesToItem(baseItem, files, currentUserId, driveFolder);
            newItem = {
              ...res.updatedItem,
              mediaItems: (res.updatedItem.mediaItems || []).filter((s) => Boolean(s.driveFileId || s.localMediaId)),
            };
            if (res.boardDriveFolderId && !boardDriveFolderId) boardDriveFolderId = res.boardDriveFolderId;
          }

          updateState((prev) => {
            if (targetBoardId === LOOSE_BOARD_ID) {
              return { ...prev, looseItems: [newItem, ...(prev.looseItems ?? [])] };
            }
            if (targetBoardId === PRIVATE_LOOSE_BOARD_ID) {
              return { ...prev, privateLooseItems: [newItem, ...(prev.privateLooseItems ?? [])] };
            }
            return {
              ...prev,
              boards: prev.boards.map((b) =>
                b.id === targetBoardId
                  ? {
                      ...b,
                      updatedAt: 'อัปเดตเมื่อสักครู่',
                      driveFolderId: boardDriveFolderId || b.driveFolderId,
                      coverImage: b.coverImage || newItem.thumbnail,
                      items: [newItem, ...b.items],
                    }
                  : b
              ),
            };
          });
          setStudioPopup((prev) =>
            prev ? { ...prev, saving: false, savedCount: prev.savedCount + files.length } : null
          );
          showToast(
            `บันทึก ${files.length} ไฟล์เข้า ${targetBoard ? `"${targetBoard.title}"` : 'หน้าหลัก'} แล้ว`
          );
        } catch {
          setStudioPopup((prev) => (prev ? { ...prev, saving: false } : null));
          showToast('ไม่สามารถบันทึกไฟล์จาก Studio OS ได้');
        }
        return;
      }

      if (files.length > 0) {
        void processDroppedFilesOrText(files, combined || undefined);
        if (transfer.title?.trim() && files.length === 1) {
          setSaveTitle(transfer.title.trim());
        }
        showToast(`รับ ${files.length} ไฟล์จาก My-Personal-Space แล้ว`);
      } else if (combined || transfer.title?.trim()) {
        const detected = detectItemTypeFromInput(combined || transfer.title || '');
        const hasUrl = Boolean(extractFirstUrl(combined));
        setSaveTargetBoardId(LOOSE_BOARD_ID);
        setSaveType(detected);
        setSaveTitle(hasUrl ? '' : (transfer.title || '').trim());
        setSaveDescription('');
        setSaveUrlOrContent(combined);
        setSaveThumbnail(getYouTubeThumbnail(combined) || '');
        setLinkPreview(null);
        setSaveMultiMediaMode('bundle');
        userEditedTitleRef.current = false;
        userEditedDescriptionRef.current = false;
        lastPreviewUrlRef.current = '';
        setUniversalSaveOpen(true);
        showToast('รับข้อมูลจาก My-Personal-Space แล้ว');
      }
    };

    return subscribeCrossAppBridge('pinora', (transfer) => {
      void handleIncomingTransfer(transfer);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        setSearchFocused(true);
      } else if (e.key === 'Escape') {
        if (viewerItem) return; // Handled by MediaViewerModal itself
        setSearchFocused(false);
        setOpenMenuBoardId(null);
        setNotifOpen(false);
        setThemeMenuOpen(false);
        setGoogleSyncMenuOpen(false);
        setProfileMenuOpen(false);
        if (confirmDelete) setConfirmDelete(null);
        else if (privateModalMode) setPrivateModalMode(null);
        else if (editingItem) setEditingItem(null);
        else if (editingBoard) setEditingBoard(null);
        else if (storageModalOpen) setStorageModalOpen(false);
        else if (universalSaveOpen && !uploadProgress?.active) setUniversalSaveOpen(false);
        else if (createBoardOpen) setCreateBoardOpen(false);
        else if (authModalOpen) setAuthModalOpen(false);
        else if (profileEditOpen) setProfileEditOpen(false);
        else if (selectedBoardId) setSelectedBoardId(null);
        else if (workspaceOpen) setWorkspaceOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerItem, confirmDelete, privateModalMode, editingItem, editingBoard, storageModalOpen, universalSaveOpen, uploadProgress?.active, createBoardOpen, authModalOpen, profileEditOpen, selectedBoardId, workspaceOpen]);

  const handleGoogleLogin = async (scopeMode: 'basic' | 'workspace' = 'basic') => {
    if (!supabase) {
      setAuthModalOpen(true);
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    const scopes =
      scopeMode === 'workspace'
        ? [
            'https://www.googleapis.com/auth/drive.file',
            'https://www.googleapis.com/auth/spreadsheets.readonly',
            'https://www.googleapis.com/auth/forms.body.readonly',
            'https://www.googleapis.com/auth/forms.responses.readonly',
            'https://www.googleapis.com/auth/documents.readonly',
            'https://www.googleapis.com/auth/presentations.readonly',
          ].join(' ')
        : 'https://www.googleapis.com/auth/drive.file';
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${window.location.pathname}`,
        scopes,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });
    if (error) {
      setAuthError(`เข้าสู่ระบบด้วย Google ไม่สำเร็จ: ${error.message}`);
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    if (authUser?.id) {
      void clearDriveRefreshToken(authUser.id);
    }
    clearDriveToken();
    await clearAllLocalBlobs();
    setDriveConnected(false);
    setDriveQuota(null);
    await supabase.auth.signOut();
    isHydratingCloud.current = true;
    hydratedAccountRef.current = null;
    setAuthUser(null);
    setState(loadLocalState('guest'));
    window.setTimeout(() => {
      isHydratingCloud.current = false;
    }, 300);
    setSyncStatus('local');
    setProfileMenuOpen(false);
    setAuthModalOpen(false);
    showToast('ออกจากระบบและล้างแคชไฟล์รูป/วิดีโอในเครื่องเรียบร้อย');
  };

  const handleManualSync = async () => {
    if (!authUser || !supabase) return;
    setSyncStatus('syncing');
    if (driveConnected) {
      driveAutoSyncedRef.current = null;
      setDriveSyncTick((t) => t + 1);
    }
    const remote = await pullCloudState(authUser.id);
    const localHasData = hasPinoraContent(state);
    const remoteHasData = Boolean(remote && hasPinoraContent(remote));

    if (remote && remoteHasData && (!localHasData || remote.updatedAt > state.updatedAt)) {
      const mergedRemote = preserveVaultMetadata(remote, state);
      isHydratingCloud.current = true;
      setState(mergedRemote);
      saveLocalState(mergedRemote, authUser.id);
      setSyncStatus('synced');
      window.setTimeout(() => {
        isHydratingCloud.current = false;
      }, 300);
      showToast('ดึงข้อมูลล่าสุดจากคลาวด์เรียบร้อย');
      return;
    }

    const stamped: PinoraState = { ...state, updatedAt: Date.now() };
    lastPushedAtRef.current = stamped.updatedAt;
    const ok = await pushCloudState(authUser.id, stamped);
    if (ok) {
      isHydratingCloud.current = true;
      setState(stamped);
      saveLocalState(stamped, authUser.id);
      window.setTimeout(() => {
        isHydratingCloud.current = false;
      }, 300);
    }
    setSyncStatus(ok ? 'synced' : 'error');
    showToast(ok ? 'ซิงค์ข้อมูลขึ้นคลาวด์แล้ว' : 'ซิงค์ไม่สำเร็จ กรุณาลองใหม่');
  };

  // --------------------------------------------------------------------------
  // REAL COMPUTED STATS (ZERO MOCK DATA)
  // --------------------------------------------------------------------------

  const activeBoards = useMemo(
    () => state.boards.filter((b) => !b.isArchived && !b.isTrashed && !b.isPrivate),
    [state.boards]
  );

  const selectableBoards = useMemo(
    () =>
      state.boards.filter(
        (b) => !b.isArchived && !b.isTrashed && (!b.isPrivate || privateUnlocked)
      ),
    [state.boards, privateUnlocked]
  );

  useEffect(() => {
    if (!createBoardOpen) setNewBoardIsPrivate(false);
  }, [createBoardOpen]);

  const looseItems = useMemo(() => state.looseItems ?? [], [state.looseItems]);
  const privateLooseItems = useMemo(() => state.privateLooseItems ?? [], [state.privateLooseItems]);
  const visibleTrashedItems = useMemo(() => {
    const all = state.trashedItems ?? [];
    if (privateUnlocked) return all;
    const privateBoardIds = new Set(state.boards.filter((b) => b.isPrivate).map((b) => b.id));
    return all.filter(
      (t) => t.sourceBoardId !== PRIVATE_LOOSE_BOARD_ID && !privateBoardIds.has(t.sourceBoardId)
    );
  }, [state.trashedItems, state.boards, privateUnlocked]);
  const trashRetentionDays = state.trashRetentionDays ?? 30;
  const privateAutoLockMinutes = state.privateAutoLockMinutes ?? 5;

  useEffect(() => {
    if (trashRetentionDays <= 0) return;
    const now = Date.now();
    const maxAgeMs = trashRetentionDays * 24 * 60 * 60 * 1000;
    const expiredBoards = state.boards.filter(
      (b) => b.isTrashed && b.trashedAtMs && now - b.trashedAtMs >= maxAgeMs
    );
    const expiredItems = (state.trashedItems ?? []).filter(
      (t) => t.trashedAtMs && now - t.trashedAtMs >= maxAgeMs
    );
    if (expiredBoards.length === 0 && expiredItems.length === 0) return;

    expiredBoards.forEach((b) => {
      b.items.forEach((it) => void removeMediaAssets(it, authUser?.id));
      if (b.driveFolderId || authUser?.id) {
        void removeBoardDriveFolder(b.driveFolderId, authUser?.id, {
          folderName: b.title,
          isPrivate: Boolean(b.isPrivate),
        });
      }
    });
    expiredItems.forEach((t) => {
      void removeMediaAssets(t.item, authUser?.id);
    });

    const expiredBoardIds = new Set(expiredBoards.map((b) => b.id));
    const expiredItemIds = new Set(expiredItems.map((t) => t.item.id));
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.filter((b) => !expiredBoardIds.has(b.id)),
      trashedItems: (prev.trashedItems ?? []).filter((t) => !expiredItemIds.has(t.item.id)),
    }));
    const totalPurged = expiredBoards.length + expiredItems.length;
    showToast(`ลบรายการที่ครบกำหนด ${trashRetentionDays} วันในถังขยะแล้ว (${totalPurged} รายการ)`);
  }, [trashRetentionDays, state.boards, state.trashedItems, authUser?.id]);

  const looseVirtualBoard = useMemo<Board>(
    () => ({
      id: LOOSE_BOARD_ID,
      title: 'หน้าหลัก (นอกบอร์ด)',
      iconKey: 'folder',
      layout: 'cover-simple',
      updatedAt: '',
      items: looseItems,
      checklist: [],
    }),
    [looseItems]
  );

  const filterCounts = useMemo(() => {
    let images = 0;
    let videos = 0;
    let audios = 0;
    let files = 0;
    let links = 0;
    let tasks = 0;
    let totalItems = 0;

    const countItem = (it: SavedItem) => {
      totalItems += 1;
      if (it.type === 'image') images += 1;
      else if (it.type === 'video') videos += 1;
      else if (isAudioItem(it)) audios += 1;
      else if (it.type === 'file') files += 1;
      else if (it.type === 'link') links += 1;
    };

    activeBoards.forEach((b) => {
      b.items.forEach(countItem);
      tasks += b.checklist.length;
    });
    looseItems.forEach(countItem);

    return {
      all: totalItems,
      image: images,
      video: videos,
      audio: audios,
      file: files,
      link: links,
      task: tasks,
    };
  }, [activeBoards, looseItems]);

  const heroStats = useMemo(() => {
    const boardsCount = activeBoards.length;
    const completedCount = activeBoards.reduce(
      (acc, b) => acc + b.checklist.filter((c) => c.done).length,
      0
    );
    let usedMB = 0;
    let cloudUsedMB = 0;
    let driveUsedMB = 0;
    const accumItemSize = (it: SavedItem) => {
      const sz = it.fileSizeMB || 0.05;
      usedMB += sz;
      const hasDrive = getAllItemDriveFileIds(it).length > 0;
      if (hasDrive || it.storagePath) {
        cloudUsedMB += sz;
      }
      if (hasDrive) {
        driveUsedMB += sz;
      }
    };
    state.boards.forEach((b) => {
      b.items.forEach(accumItemSize);
    });
    looseItems.forEach(accumItemSize);
    const localUsedMB = Math.max(0, usedMB - cloudUsedMB);
    const cloudLimitMB = Math.max(1024, state.maxStorageMB || 1024);
    const fallbackPct =
      cloudUsedMB <= 0 ? 0 : Math.min(100, Math.max(1, Math.round((cloudUsedMB / cloudLimitMB) * 100)));
    const capMB = state.driveCapMB && state.driveCapMB > 0 ? state.driveCapMB : 0;
    const capPct =
      capMB > 0
        ? driveUsedMB <= 0
          ? 0
          : Math.min(100, Math.max(1, Math.round((driveUsedMB / capMB) * 100)))
        : 0;

    const storagePct = capMB > 0 ? capPct : driveQuota ? driveQuota.percent : fallbackPct;
    const quotaCaption = capMB > 0
      ? `เพดาน ${formatStorageMB(capMB)}`
      : driveQuota
      ? driveQuota.isUnlimited
        ? 'Google Drive'
        : `Drive (${formatStorageMB(driveQuota.limitMB)})`
      : driveConnected
      ? 'Google Drive'
      : 'คลาวด์ (1 GB)';
    const quotaTooltip = capMB > 0
      ? `เพดาน Pinora: ใช้ไป ${formatStorageMB(driveUsedMB)} / ${formatStorageMB(capMB)}${driveQuota ? ` • พื้นที่ Drive จริง ${formatStorageMB(driveQuota.usageMB)} / ${driveQuota.isUnlimited ? 'ไม่จำกัด' : formatStorageMB(driveQuota.limitMB)}` : ''}`
      : driveQuota
      ? `พื้นที่ Google Drive ของคุณ: ใช้ไป ${formatStorageMB(driveQuota.usageMB)} / ${driveQuota.isUnlimited ? 'ไม่จำกัด' : formatStorageMB(driveQuota.limitMB)} (ไม่จำกัดขนาดไฟล์ต่อคลิป)`
      : `พื้นที่คลาวด์ Supabase: ${formatStorageMB(cloudUsedMB)} / 1 GB (เชื่อมต่อ Google Drive เพื่อเก็บไฟล์ใหญ่ข้ามเครื่องได้ไม่จำกัดขนาด)`;

    return {
      boardsCount,
      usedLabel: formatStorageMB(usedMB),
      cloudLabel: formatStorageMB(cloudUsedMB),
      localLabel: formatStorageMB(localUsedMB),
      driveUsedMB,
      completedCount,
      storagePct,
      quotaCaption,
      quotaTooltip,
    };
  }, [activeBoards, state.boards, looseItems, state.maxStorageMB, state.driveCapMB, driveQuota, driveConnected]);

  const storageBreakdown = useMemo(() => {
    const byType: Record<ItemType, { count: number; mb: number }> = {
      video: { count: 0, mb: 0 },
      image: { count: 0, mb: 0 },
      audio: { count: 0, mb: 0 },
      file: { count: 0, mb: 0 },
      link: { count: 0, mb: 0 },
      note: { count: 0, mb: 0 },
    };
    let totalMB = 0;
    let gdriveMB = 0;
    let supabaseMB = 0;
    let localOnlyMB = 0;
    const allFiles: { board: Board; item: SavedItem; mb: number }[] = [];
    const localMigratableItems: { boardId: string; item: SavedItem; mb: number }[] = [];

    const collectBoardItems = (board: Board) => {
      let boardMB = 0;
      board.items.forEach((item) => {
        const sz = item.fileSizeMB || 0.05;
        boardMB += sz;
        totalMB += sz;
        byType[item.type].count += 1;
        byType[item.type].mb += sz;
        if (getAllItemDriveFileIds(item).length > 0) {
          gdriveMB += sz;
        } else if (item.storagePath) {
          supabaseMB += sz;
        } else {
          localOnlyMB += sz;
          if (item.localMediaId) {
            localMigratableItems.push({ boardId: board.id, item, mb: sz });
          }
        }
        allFiles.push({ board, item, mb: sz });
      });
      return { board, mb: boardMB, count: board.items.length };
    };

    const byBoardList = state.boards
      .filter((b) => !b.isTrashed && (!b.isPrivate || privateUnlocked))
      .map(collectBoardItems);
    if (looseItems.length > 0) {
      byBoardList.push(collectBoardItems(looseVirtualBoard));
    }
    if (privateUnlocked && privateLooseItems.length > 0) {
      byBoardList.push(
        collectBoardItems({
          id: PRIVATE_LOOSE_BOARD_ID,
          title: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
          iconKey: 'folder',
          layout: 'cover-simple',
          updatedAt: 'อัปเดตล่าสุด',
          items: privateLooseItems,
          checklist: [],
          isPrivate: true,
        })
      );
    }
    const byBoard = byBoardList.sort((a, b) => b.mb - a.mb);

    const largestFiles = allFiles.sort((a, b) => b.mb - a.mb).slice(0, 6);

    return {
      totalMB,
      gdriveMB,
      supabaseMB,
      localOnlyMB,
      localMigratableItems,
      byType,
      byBoard,
      largestFiles,
    };
  }, [state.boards, looseItems, looseVirtualBoard, privateUnlocked, privateLooseItems]);

  // Automatic background Google Drive sync:
  // 1) Mirror boards as subfolders inside "Pinora Media" (and keep loose Home items in "Pinora Media" root)
  // 2) Auto-import any untracked Drive files into their matching board or Home (looseItems)
  useEffect(() => {
    if (!authUser?.id || !driveConnected || syncStatus !== 'synced') return;
    if (hydratedAccountRef.current !== authUser.id) return;
    if (driveAutoSyncedRef.current === authUser.id) return;

    driveAutoSyncedRef.current = authUser.id;
    let cancelled = false;

    const runAutoDriveSync = async () => {
      const uidForDrive = authUser.id;
      let token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
      if (!token || cancelled) return;

      const snapshot = stateRef.current;
      const activeBoards = snapshot.boards.filter((b) => !b.isTrashed);
      const boardFolderUpdates = new Map<string, string>();
      const itemFolderUpdates = new Map<string, string>();

      // Helper: keep single-file items directly inside parentFolderId, and automatically pack
      // multi-media albums (>1 Drive file) or items with driveFolderId into their own item subfolder.
      const syncItemDrivePlacement = async (item: SavedItem, parentFolderId: string) => {
        const itemDriveIds = getAllItemDriveFileIds(item);
        if (itemDriveIds.length === 0 || cancelled) return;
        if (itemDriveIds.length > 1 || item.driveFolderId) {
          const itemFolderId = await getOrCreateChildFolder(
            token!,
            parentFolderId,
            item.title || 'อัลบั้ม',
            item.driveFolderId
          );
          if (itemFolderId) {
            await moveDriveItemToParent(itemFolderId, parentFolderId, token!);
            for (const fid of itemDriveIds) {
              if (cancelled) break;
              await moveDriveItemToParent(fid, itemFolderId, token!);
            }
            if (item.driveFolderId !== itemFolderId) {
              itemFolderUpdates.set(item.id, itemFolderId);
            }
          }
        } else {
          await moveDriveItemToParent(itemDriveIds[0], parentFolderId, token!);
        }
      };

      // Step 1: Ensure every active board has its Drive subfolder & its items/albums are neatly organized
      for (const board of activeBoards) {
        if (cancelled) return;
        try {
          const isPrivateBoard = Boolean(board.isPrivate);
          const folderId = await getOrCreatePinoraSubfolder(
            token,
            uidForDrive,
            board.title,
            board.driveFolderId,
            isPrivateBoard
          );
          if (folderId) {
            if (board.driveFolderId !== folderId) {
              boardFolderUpdates.set(board.id, folderId);
            }
            await moveDriveFolderScope(folderId, token, uidForDrive, isPrivateBoard);
            if (board.color) {
              await setDriveFolderColor(folderId, board.color, token);
            }
            for (const item of board.items) {
              if (cancelled) break;
              await syncItemDrivePlacement(item, folderId);
            }
          }
        } catch (err) {
          if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
            const renewed = await refreshDriveTokenFromServer(uidForDrive);
            if (!renewed) {
              setDriveConnected(false);
              return;
            }
            token = renewed;
          }
        }
      }

      // Step 2: Keep Home (loose) items in "Pinora Media" root and Private (loose) items in "Pinora Media/.vault"
      // (with automatic item subfolders for multi-media albums)
      const looseWithDrive = (snapshot.looseItems ?? []).filter((it) => getAllItemDriveFileIds(it).length > 0);
      if (looseWithDrive.length > 0 && !cancelled) {
        try {
          const rootFolderId = await getOrCreatePinoraFolder(token, uidForDrive);
          for (const item of looseWithDrive) {
            if (cancelled) break;
            await syncItemDrivePlacement(item, rootFolderId);
          }
        } catch {
          // Ignore root sync errors
        }
      }
      const privateLooseWithDrive = (snapshot.privateLooseItems ?? []).filter(
        (it) => getAllItemDriveFileIds(it).length > 0
      );
      if (privateLooseWithDrive.length > 0 && !cancelled) {
        try {
          const vaultFolderId = await getOrCreatePinoraVaultFolder(token, uidForDrive);
          for (const item of privateLooseWithDrive) {
            if (cancelled) break;
            await syncItemDrivePlacement(item, vaultFolderId);
          }
        } catch {
          // Ignore vault sync errors
        }
      }

      // Step 3: Auto-discover any untracked files in "Pinora Media" & subfolders
      const existingDriveIds = new Set<string>();
      for (const b of snapshot.boards) {
        for (const it of b.items) {
          for (const fid of getAllItemDriveFileIds(it)) existingDriveIds.add(fid);
        }
      }
      for (const it of snapshot.looseItems ?? []) {
        for (const fid of getAllItemDriveFileIds(it)) existingDriveIds.add(fid);
      }
      for (const it of snapshot.privateLooseItems ?? []) {
        for (const fid of getAllItemDriveFileIds(it)) existingDriveIds.add(fid);
      }
      for (const t of snapshot.trashedItems ?? []) {
        for (const fid of getAllItemDriveFileIds(t.item)) existingDriveIds.add(fid);
      }

      let driveFiles = [] as Awaited<ReturnType<typeof listPinoraDriveFiles>>;
      try {
        driveFiles = await listPinoraDriveFiles(token);
      } catch {
        driveFiles = [];
      }
      if (cancelled) return;

      const formatDuration = (ms?: number): string | undefined => {
        if (!ms || !Number.isFinite(ms) || ms <= 0) return undefined;
        const totalSec = Math.max(1, Math.round(ms / 1000));
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return `${mins}:${String(secs).padStart(2, '0')}`;
      };

      const formatCloudDate = (iso?: string): string => {
        if (!iso) return 'ซิงค์จาก Google Drive';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return 'ซิงค์จาก Google Drive';
        return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
      };

      const freshDriveThumbs = new Map<string, string>();
      for (const f of driveFiles) {
        if (f.thumbnailLink) {
          freshDriveThumbs.set(f.id, f.thumbnailLink);
        }
      }
      const shouldRefreshThumb = (currentThumb?: string, freshThumb?: string) => {
        if (!freshThumb) return false;
        if (!currentThumb) return true;
        if (currentThumb === freshThumb) return false;
        return currentThumb.includes('googleusercontent.com');
      };
      const allExistingItems = [
        ...snapshot.boards.flatMap((b) => b.items),
        ...(snapshot.looseItems || []),
        ...(snapshot.privateLooseItems || []),
      ];
      const hasThumbRefresh = allExistingItems.some(
        (it) => it.driveFileId && shouldRefreshThumb(it.thumbnail, freshDriveThumbs.get(it.driveFileId))
      );

      type RecoveredEntry = { item: SavedItem; folderId?: string; folderName?: string; isPrivate?: boolean };
      const recoveredEntries: RecoveredEntry[] = [];
      for (const f of driveFiles) {
        if (existingDriveIds.has(f.id)) continue;
        const lowerMime = (f.mimeType || '').toLowerCase();
        const type: ItemType = lowerMime.startsWith('image/')
          ? 'image'
          : lowerMime.startsWith('video/')
          ? 'video'
          : 'file';
        const sizeMB = Math.max(0.01, +(f.sizeBytes / (1024 * 1024)).toFixed(2));
        const isBoardFolder =
          !!f.parentFolderName && f.parentFolderName !== LOOSE_DRIVE_FOLDER_NAME;
        recoveredEntries.push({
          item: {
            id: uid('item'),
            type,
            title: f.name.replace(/\.[^.]+$/, '') || f.name,
            subtitle: `ซิงค์จาก Google Drive (${formatStorageMB(sizeMB)})`,
            fileName: f.name,
            mimeType: f.mimeType,
            fileSizeMB: sizeMB,
            driveFileId: f.id,
            thumbnail: f.thumbnailLink || undefined,
            duration: formatDuration(f.videoDurationMillis),
            createdAt: formatCloudDate(f.createdTime),
          },
          folderId: isBoardFolder ? f.parentFolderId : undefined,
          folderName: isBoardFolder ? f.parentFolderName : undefined,
          isPrivate: Boolean(f.isPrivate),
        });
      }

      const hasSlideDuplicateGhost = allExistingItems.some((it) => {
        if (!it.driveFileId || it.url || (it.mediaItems && it.mediaItems.length > 0)) return false;
        if (!it.subtitle?.startsWith('ซิงก์จาก Google Drive')) return false;
        return allExistingItems.some(
          (other) =>
            other.id !== it.id &&
            other.mediaItems?.some((m) => m.driveFileId === it.driveFileId)
        );
      });

      if (
        boardFolderUpdates.size > 0 ||
        itemFolderUpdates.size > 0 ||
        recoveredEntries.length > 0 ||
        hasThumbRefresh ||
        hasSlideDuplicateGhost
      ) {
        let actuallyRecoveredCount = 0;
        updateState((prev) => {
          // Recompute live Drive IDs against latest `prev` so concurrent auto-archive uploads never duplicate!
          const liveDriveIds = new Set<string>();
          const slideBackedDriveIds = new Set<string>();
          const collectIds = (it: SavedItem) => {
            for (const fid of getAllItemDriveFileIds(it)) liveDriveIds.add(fid);
            if (it.mediaItems) {
              for (const m of it.mediaItems) {
                if (m.driveFileId) slideBackedDriveIds.add(m.driveFileId);
              }
            }
          };
          for (const b of prev.boards) {
            for (const it of b.items) collectIds(it);
          }
          for (const it of prev.looseItems ?? []) collectIds(it);
          for (const it of prev.privateLooseItems ?? []) collectIds(it);
          for (const t of prev.trashedItems ?? []) collectIds(t.item);

          const isGhostSlideDuplicate = (it: SavedItem): boolean =>
            Boolean(
              it.driveFileId &&
                !it.url &&
                (!it.mediaItems || it.mediaItems.length === 0) &&
                it.subtitle?.startsWith('ซิงก์จาก Google Drive') &&
                slideBackedDriveIds.has(it.driveFileId)
            );

          const refreshItemThumb = (it: SavedItem): SavedItem => {
            const nextItemFolderId = itemFolderUpdates.get(it.id);
            const fresh = it.driveFileId ? freshDriveThumbs.get(it.driveFileId) : undefined;
            const needThumb = Boolean(it.driveFileId && shouldRefreshThumb(it.thumbnail, fresh));
            const needFolder = Boolean(nextItemFolderId && it.driveFolderId !== nextItemFolderId);
            if (!needThumb && !needFolder) return it;
            return {
              ...it,
              ...(needThumb ? { thumbnail: fresh } : {}),
              ...(needFolder ? { driveFolderId: nextItemFolderId } : {}),
            };
          };
          const nextBoards = prev.boards.map((b) => {
            const fid = boardFolderUpdates.get(b.id);
            const refreshedItems = b.items
              .filter((it) => !isGhostSlideDuplicate(it))
              .map(refreshItemThumb);
            let nextCover = b.coverImage;
            if (nextCover && nextCover.includes('googleusercontent.com')) {
              const freshCover = refreshedItems.find((it) => it.thumbnail)?.thumbnail;
              if (freshCover) nextCover = freshCover;
            }
            return {
              ...b,
              driveFolderId: fid || b.driveFolderId,
              coverImage: nextCover,
              items: refreshedItems,
            };
          });
          const newLoose: SavedItem[] = [];
          const newPrivateLoose: SavedItem[] = [];

          for (const entry of recoveredEntries) {
            if (entry.item.driveFileId && liveDriveIds.has(entry.item.driveFileId)) {
              continue;
            }
            if (entry.item.driveFileId) liveDriveIds.add(entry.item.driveFileId);
            actuallyRecoveredCount += 1;

            if (entry.folderName) {
              const normalizedName = entry.folderName.trim().toLowerCase();
              const targetBoard = nextBoards.find(
                (b) =>
                  !b.isTrashed &&
                  Boolean(b.isPrivate) === Boolean(entry.isPrivate) &&
                  ((entry.folderId && b.driveFolderId === entry.folderId) ||
                    b.title.trim().toLowerCase() === normalizedName)
              );
              if (targetBoard) {
                targetBoard.items = [entry.item, ...targetBoard.items];
                targetBoard.updatedAt = 'อัปเดตเมื่อสักครู่';
                if (entry.folderId && !targetBoard.driveFolderId) {
                  targetBoard.driveFolderId = entry.folderId;
                }
                if (!targetBoard.coverImage && entry.item.thumbnail) {
                  targetBoard.coverImage = entry.item.thumbnail;
                }
              } else {
                nextBoards.unshift({
                  id: uid('board'),
                  title: entry.folderName,
                  iconKey: 'folder',
                  layout: 'cover-simple',
                  updatedAt: 'อัปเดตเมื่อสักครู่',
                  coverImage: entry.item.thumbnail,
                  driveFolderId: entry.folderId,
                  isPrivate: entry.isPrivate || undefined,
                  items: [entry.item],
                  checklist: [],
                });
              }
            } else if (entry.isPrivate) {
              newPrivateLoose.push(entry.item);
            } else {
              newLoose.push(entry.item);
            }
          }

          return {
            ...prev,
            boards: nextBoards,
            looseItems: [
              ...newLoose,
              ...(prev.looseItems ?? []).filter((it) => !isGhostSlideDuplicate(it)).map(refreshItemThumb),
            ],
            privateLooseItems: [
              ...newPrivateLoose,
              ...(prev.privateLooseItems ?? []).filter((it) => !isGhostSlideDuplicate(it)).map(refreshItemThumb),
            ],
          };
        });
        if (actuallyRecoveredCount > 0) {
          showToast(`ซิงค์ไฟล์ใหม่จาก Google Drive อัตโนมัติ ${actuallyRecoveredCount} ไฟล์`);
        }
      }
    };

    void runAutoDriveSync();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.id, driveConnected, syncStatus, driveSyncTick]);

  // Automatically inspect granted Google OAuth scopes so the navbar sync pill
  // clearly warns when new Workspace read permissions (Sheets/Forms/Docs/Slides) are missing.
  useEffect(() => {
    if (!authUser?.id) {
      setGoogleScopesStatus(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const token = getDriveToken(authUser.id) || (await refreshDriveTokenFromServer(authUser.id));
      if (!token || cancelled) {
        if (!cancelled) {
          setGoogleScopesStatus({
            drive: false,
            sheets: false,
            forms: false,
            docs: false,
            slides: false,
            missingCount: 5,
          });
        }
        return;
      }
      const status = await inspectGoogleTokenScopes(token);
      if (!cancelled && status) {
        setGoogleScopesStatus(status);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authUser?.id, driveConnected, driveSyncTick]);

  // Background auto-migration: convert previously uploaded Windows shortcut (.lnk / .url) files
  // into real link cards automatically, removing the old shortcut binary from Drive & IndexedDB.
  useEffect(() => {
    const allItems = [
      ...state.boards.flatMap((b) => b.items),
      ...(state.looseItems ?? []),
      ...(state.privateLooseItems ?? []),
    ];
    const candidates = allItems.filter(
      (it) =>
        isShortcutFile(it) &&
        it.type !== 'link' &&
        !it.isEncrypted &&
        !autoMigratedShortcutIdsRef.current.has(it.id)
    );
    if (candidates.length === 0) return;

    for (const c of candidates) {
      autoMigratedShortcutIdsRef.current.add(c.id);
    }

    let cancelled = false;
    void (async () => {
      const converted = new Map<string, string>();
      let driveToken = getDriveToken(authUser?.id);

      for (const it of candidates) {
        if (cancelled) break;
        let blob: Blob | null = null;
        if (it.localMediaId) {
          blob = await getLocalBlob(it.localMediaId);
        }
        if (!blob && it.driveFileId) {
          blob = await getLocalBlob(`drive_${it.driveFileId}`);
        }
        if (!blob && it.driveFileId && authUser?.id) {
          if (!driveToken) {
            driveToken = await refreshDriveTokenFromServer(authUser.id);
          }
          if (driveToken) {
            try {
              blob = await fetchDriveFileBlob(it.driveFileId, driveToken);
            } catch (err) {
              if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
                driveToken = await refreshDriveTokenFromServer(authUser.id);
                if (driveToken) {
                  blob = await fetchDriveFileBlob(it.driveFileId, driveToken).catch(() => null);
                }
              }
            }
          }
        }
        if (!blob || cancelled) continue;

        const extractedUrl = await parseShortcutBlobToUrl(blob, it.fileName || it.title);
        if (!extractedUrl || cancelled) continue;

        if (it.driveFileId && driveToken) {
          try {
            await deleteDriveFile(it.driveFileId, driveToken);
          } catch (err) {
            if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED' && authUser?.id) {
              driveToken = await refreshDriveTokenFromServer(authUser.id);
              if (driveToken) {
                await deleteDriveFile(it.driveFileId, driveToken).catch(() => false);
              }
            }
          }
        }
        if (it.localMediaId) {
          await deleteLocalBlob(it.localMediaId);
        }
        converted.set(it.id, extractedUrl);
      }

      if (cancelled || converted.size === 0) return;

      const patchShortcutItem = (it: SavedItem): SavedItem => {
        const foundUrl = converted.get(it.id);
        if (!foundUrl) return it;
        const info = isNonMediaWebAppUrl(foundUrl)
          ? getWebAppDisplayInfo(foundUrl)
          : {
              siteName:
                getPlatformDisplayName(detectPlatformFromUrl(foundUrl), foundUrl) ||
                (() => {
                  try {
                    return new URL(foundUrl).hostname.replace(/^www\./, '');
                  } catch {
                    return 'ลิงก์เว็บ';
                  }
                })(),
              subtitle: '',
            };
        return {
          ...it,
          type: 'link',
          url: foundUrl,
          subtitle: info.siteName || 'ลิงก์เว็บ',
          thumbnail: isNonMediaWebAppUrl(foundUrl) ? undefined : it.thumbnail,
          mediaItems: isNonMediaWebAppUrl(foundUrl) ? undefined : it.mediaItems,
          driveFileId: undefined,
          localMediaId: undefined,
          fileName: undefined,
          mimeType: undefined,
          fileSizeMB: undefined,
          uploadStatus: undefined,
          isEncrypted: undefined,
        };
      };

      updateState((prev) => ({
        ...prev,
        boards: prev.boards.map((b) => ({
          ...b,
          items: b.items.map(patchShortcutItem),
        })),
        looseItems: (prev.looseItems ?? []).map(patchShortcutItem),
        privateLooseItems: (prev.privateLooseItems ?? []).map(patchShortcutItem),
      }));
      showToast(`แปลงไฟล์ช็อตคัต ${converted.size} รายการเป็นลิงก์เว็บให้อัตโนมัติแล้ว`);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.boards, state.looseItems, state.privateLooseItems, authUser?.id, driveConnected]);

  // One-shot cleanup for Google Workspace / web-app link cards polluted by earlier media scraping.
  // Deletes orphaned scraped Drive files so syncDriveFiles never re-imports them as duplicate cards,
  // and clears mediaItems/thumbnail/fileSizeMB/driveFileId/localMediaId on the link card itself.
  useEffect(() => {
    const allItems = [
      ...state.boards.flatMap((b) => b.items),
      ...(state.looseItems ?? []),
      ...(state.privateLooseItems ?? []),
    ];
    const dirtyItems: SavedItem[] = [];
    const dirtyIds = new Set<string>();
    for (const it of allItems) {
      if (it.type !== 'link' || !it.url || !isNonMediaWebAppUrl(it.url)) continue;
      if (cleanedWebAppLinkIdsRef.current.has(it.id)) continue;
      const hasPollutedSlides = Boolean(it.mediaItems && it.mediaItems.length > 0);
      const hasFlagThumb = Boolean(it.thumbnail && it.thumbnail.includes('gstatic.com/i18n/flags'));
      const hasLingeringFileMeta = Boolean(it.fileSizeMB || it.driveFileId || it.localMediaId);
      if (hasPollutedSlides || hasFlagThumb || hasLingeringFileMeta) {
        dirtyItems.push(it);
        dirtyIds.add(it.id);
        cleanedWebAppLinkIdsRef.current.add(it.id);
      }
    }
    if (dirtyIds.size === 0) return;

    const orphanedDriveIds = Array.from(
      new Set(
        dirtyItems.flatMap((it) => {
          const ids: string[] = [];
          if (it.driveFileId) ids.push(it.driveFileId);
          for (const m of it.mediaItems ?? []) {
            if (m.driveFileId) ids.push(m.driveFileId);
          }
          return ids;
        })
      )
    );
    const localIdsToDelete = dirtyItems
      .map((it) => it.localMediaId)
      .filter((id): id is string => Boolean(id));

    if (orphanedDriveIds.length > 0 && authUser?.id) {
      void (async () => {
        let token = getDriveToken(authUser.id) || (await refreshDriveTokenFromServer(authUser.id));
        if (!token) return;
        for (const fid of orphanedDriveIds) {
          if (!token) break;
          try {
            await deleteDriveFile(fid, token);
          } catch (err) {
            if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
              token = await refreshDriveTokenFromServer(authUser.id);
              if (token) {
                await deleteDriveFile(fid, token).catch(() => false);
              }
            }
          }
        }
      })();
    }
    for (const lid of localIdsToDelete) {
      void deleteLocalBlob(lid);
    }

    const sanitize = (it: SavedItem): SavedItem => {
      if (!dirtyIds.has(it.id) || !it.url) return it;
      const info = getWebAppDisplayInfo(it.url);
      return {
        ...it,
        mediaItems: undefined,
        thumbnail: undefined,
        fileSizeMB: undefined,
        driveFileId: undefined,
        localMediaId: undefined,
        subtitle: info.siteName,
      };
    };
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => ({ ...b, items: b.items.map(sanitize) })),
      looseItems: (prev.looseItems ?? []).map(sanitize),
      privateLooseItems: (prev.privateLooseItems ?? []).map(sanitize),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.boards, state.looseItems, state.privateLooseItems, authUser?.id, driveConnected]);

  // Dedicated background auto-archive for unarchived social/web link media into Google Drive.
  // Runs independently so calling updateState() (which flips syncStatus to 'syncing') NEVER aborts the queue!
  useEffect(() => {
    if (!authUser?.id || !driveConnected || syncStatus === 'syncing') return;
    if (autoArchiveRunningRef.current) return;

    const uidForDrive = authUser.id;
    const snap = stateRef.current;
    type ArchiveCandidate = {
      item: SavedItem;
      folderName?: string;
      folderId?: string;
      isPrivate: boolean;
    };
    const candidates: ArchiveCandidate[] = [];
    const pushIfEligible = (
      item: SavedItem,
      meta: { folderName?: string; folderId?: string; isPrivate: boolean }
    ) => {
      if (autoArchivedItemIdsRef.current.has(item.id)) return;
      if (item.driveFileId || item.localMediaId || item.storagePath) return;
      const hasPendingSlides = Boolean(
        item.mediaItems && item.mediaItems.some((m) => Boolean(m.url) && !m.driveFileId)
      );
      const isLegacyLinkWithoutMedia = Boolean(
        item.url &&
          /^https?:\/\//i.test(item.url) &&
          !extractYouTubeId(item.url) &&
          !isNonMediaWebAppUrl(item.url) &&
          (!item.mediaItems || item.mediaItems.length === 0)
      );
      if (item.url && isNonMediaWebAppUrl(item.url)) return;
      if (hasPendingSlides || isLegacyLinkWithoutMedia) {
        candidates.push({ item, ...meta });
      }
    };

    for (const b of snap.boards) {
      if (b.isTrashed) continue;
      for (const it of b.items) {
        pushIfEligible(it, {
          folderName: b.title,
          folderId: b.driveFolderId,
          isPrivate: Boolean(b.isPrivate),
        });
      }
    }
    for (const it of snap.looseItems ?? []) {
      pushIfEligible(it, { isPrivate: false });
    }
    for (const it of snap.privateLooseItems ?? []) {
      pushIfEligible(it, { isPrivate: true });
    }

    if (candidates.length === 0) return;

    autoArchiveRunningRef.current = true;
    void (async () => {
      let totalAutoArchivedFiles = 0;
      try {
        for (let ci = 0; ci < candidates.length; ci++) {
          const cand = candidates[ci];
          let workingItem = cand.item;
          const reportBgProgress = (info: {
            current: number;
            total: number;
            fileName: string;
            pct: number;
            phase: 'downloading' | 'uploading';
          }) => {
            setDriveBgProgress({
              active: true,
              itemId: cand.item.id,
              itemTitle: workingItem.title || cand.item.title || 'สื่อจากลิงก์',
              isPrivate: cand.isPrivate,
              itemIndex: ci + 1,
              itemTotal: candidates.length,
              slideCurrent: info.current,
              slideTotal: info.total,
              fileName: info.fileName,
              pct: info.pct,
              phase: info.phase,
            });
          };

          setDriveBgProgress({
            active: true,
            itemId: cand.item.id,
            itemTitle: workingItem.title || 'สื่อจากลิงก์',
            isPrivate: cand.isPrivate,
            itemIndex: ci + 1,
            itemTotal: candidates.length,
            slideCurrent: 1,
            slideTotal: Math.max(1, workingItem.mediaItems?.length || 1),
            fileName: workingItem.title || 'สื่อจากลิงก์',
            pct: 0,
            phase: 'downloading',
          });

          // If this is an older saved link without extracted mediaItems yet, extract once first
          if ((!workingItem.mediaItems || workingItem.mediaItems.length === 0) && workingItem.url) {
            try {
              const preview = await fetchLinkPreview(workingItem.url, { forceRefresh: false });
              if (preview.mediaItems && preview.mediaItems.length > 0) {
                workingItem = {
                  ...workingItem,
                  title: workingItem.title || preview.title || workingItem.title,
                  subtitle: workingItem.subtitle || preview.description,
                  thumbnail: workingItem.thumbnail || preview.image,
                  mediaItems: preview.mediaItems,
                  mediaReferer: preview.finalUrl || workingItem.url,
                  type:
                    preview.mediaType === 'video'
                      ? 'video'
                      : workingItem.type === 'video'
                      ? 'link'
                      : workingItem.type,
                };
              } else {
                autoArchivedItemIdsRef.current.add(cand.item.id);
                continue;
              }
            } catch {
              autoArchivedItemIdsRef.current.add(cand.item.id);
              continue;
            }
          }

          try {
            let archived = await archiveItemMediaToDrive(
              workingItem,
              uidForDrive,
              {
                folderName: cand.folderName,
                folderId: cand.folderId,
                isPrivate: cand.isPrivate,
              },
              reportBgProgress
            );

            // If old social CDN URLs expired, refresh once from original link and retry archiving
            if (archived.uploadedCount === 0 && archived.failedCount > 0 && workingItem.url) {
              try {
                const freshPreview = await fetchLinkPreview(workingItem.url, { forceRefresh: true });
                if (freshPreview.mediaItems && freshPreview.mediaItems.length > 0) {
                  workingItem = {
                    ...workingItem,
                    mediaItems: freshPreview.mediaItems,
                    mediaReferer: freshPreview.finalUrl || workingItem.url,
                  };
                  archived = await archiveItemMediaToDrive(
                    workingItem,
                    uidForDrive,
                    {
                      folderName: cand.folderName,
                      folderId: cand.folderId,
                      isPrivate: cand.isPrivate,
                    },
                    reportBgProgress
                  );
                }
              } catch {
                // Keep initial result
              }
            }

            autoArchivedItemIdsRef.current.add(cand.item.id);

            if (archived.uploadedCount > 0) {
              totalAutoArchivedFiles += archived.uploadedCount;
              const updated = archived.updatedItem;
              setViewerItem((prev) => (prev?.id === updated.id ? updated : prev));
              setViewerList((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
              updateState((prev) => {
                const stillInBoard = prev.boards.some(
                  (b) => !b.isTrashed && b.items.some((x) => x.id === updated.id)
                );
                const stillInLoose = (prev.looseItems ?? []).some((x) => x.id === updated.id);
                const stillInPrivateLoose = (prev.privateLooseItems ?? []).some(
                  (x) => x.id === updated.id
                );
                if (!stillInBoard && !stillInLoose && !stillInPrivateLoose) return prev;
                return {
                  ...prev,
                  boards: prev.boards.map((b) =>
                    b.items.some((x) => x.id === updated.id)
                      ? {
                          ...b,
                          driveFolderId: b.driveFolderId || archived.driveFolderId,
                          items: b.items.map((x) => (x.id === updated.id ? updated : x)),
                        }
                      : b
                  ),
                  looseItems: (prev.looseItems ?? []).map((x) =>
                    x.id === updated.id ? updated : x
                  ),
                  privateLooseItems: (prev.privateLooseItems ?? []).map((x) =>
                    x.id === updated.id ? updated : x
                  ),
                };
              });
            }
          } catch (err) {
            if (
              err instanceof Error &&
              (err.message === 'DRIVE_NOT_CONNECTED' || err.message === 'DRIVE_AUTH_EXPIRED')
            ) {
              break;
            }
            autoArchivedItemIdsRef.current.add(cand.item.id);
          }
        }

        if (totalAutoArchivedFiles > 0) {
          void refreshDriveStatus(uidForDrive);
          showToast(`เก็บสำเนาสื่อจากลิงก์ลง Google Drive อัตโนมัติ ${totalAutoArchivedFiles} ไฟล์`);
        }
      } finally {
        autoArchiveRunningRef.current = false;
        setDriveBgProgress(null);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.id, driveConnected, syncStatus]);

  const handleMigrateLocalToDrive = async () => {
    if (migratingDrive?.active) return;
    if (!authUser) {
      setStorageModalOpen(false);
      setAuthModalOpen(true);
      return;
    }
    const token = getDriveToken(authUser.id);
    if (!token) {
      showToast('กรุณากดเชื่อมต่อ Google Drive ก่อนย้ายไฟล์');
      handleGoogleLogin();
      return;
    }
    const targets = storageBreakdown.localMigratableItems;
    if (targets.length === 0) return;

    let migrated = 0;
    const total = targets.length;
    const updatedMap = new Map<string, string>();
    const boardFolderMap = new Map<string, string>();

    for (let i = 0; i < total; i++) {
      const { boardId, item } = targets[i];
      if (!item.localMediaId) continue;
      setMigratingDrive({
        active: true,
        current: i + 1,
        total,
        percent: Math.round((i / total) * 100),
        label: `กำลังเตรียมไฟล์ (${i + 1}/${total}): ${item.title}`,
      });

      const blob = await getLocalBlob(item.localMediaId);
      if (!blob) continue;

      const file = new File([blob], item.fileName || item.title, {
        type: item.mimeType || blob.type || 'application/octet-stream',
      });

      const targetBoard =
        boardId === LOOSE_BOARD_ID || boardId === PRIVATE_LOOSE_BOARD_ID
          ? undefined
          : state.boards.find((b) => b.id === boardId);
      const targetFolderName = targetBoard ? targetBoard.title : undefined;
      const targetIsPrivate = boardId === PRIVATE_LOOSE_BOARD_ID || Boolean(targetBoard?.isPrivate);
      const existingFolderId =
        (targetBoard && boardFolderMap.get(targetBoard.id)) || targetBoard?.driveFolderId;

      try {
        const { fileId, folderId } = await uploadFileToGoogleDrive(
          file,
          token,
          authUser.id,
          (pct, loadedMB, totalMB) => {
            const overallPct = Math.round(((i + pct / 100) / total) * 100);
            setMigratingDrive({
              active: true,
              current: i + 1,
              total,
              percent: overallPct,
              label: `ย้ายขึ้น Google Drive (${i + 1}/${total}): ${loadedMB}/${totalMB} MB`,
            });
          },
          targetFolderName,
          existingFolderId,
          targetIsPrivate
        );
        updatedMap.set(item.id, fileId);
        if (targetBoard && folderId) {
          boardFolderMap.set(targetBoard.id, folderId);
        }
        migrated += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'DRIVE_AUTH_EXPIRED') {
          setMigratingDrive(null);
          showToast('สิทธิ์ Google Drive หมดอายุ กรุณากดเชื่อมต่อใหม่');
          return;
        }
      }
    }

    if (updatedMap.size > 0) {
      updateState((prev) => ({
        ...prev,
        boards: prev.boards.map((b) => ({
          ...b,
          driveFolderId: boardFolderMap.get(b.id) || b.driveFolderId,
          items: b.items.map((it) => {
            const driveId = updatedMap.get(it.id);
            return driveId ? { ...it, driveFileId: driveId, localOnlyReason: undefined } : it;
          }),
        })),
        looseItems: (prev.looseItems ?? []).map((it) => {
          const driveId = updatedMap.get(it.id);
          return driveId ? { ...it, driveFileId: driveId, localOnlyReason: undefined } : it;
        }),
        privateLooseItems: (prev.privateLooseItems ?? []).map((it) => {
          const driveId = updatedMap.get(it.id);
          return driveId ? { ...it, driveFileId: driveId, localOnlyReason: undefined } : it;
        }),
      }));
      void refreshDriveStatus(authUser.id);
    }

    setMigratingDrive(null);
    showToast(
      migrated > 0
        ? `ย้าย ${migrated} ไฟล์ขึ้น Google Drive เรียบร้อย! เปิดดูได้ทุกเครื่องแล้ว`
        : 'ไม่พบไฟล์ต้นฉบับในเครื่องนี้สำหรับย้ายขึ้น Drive'
    );
  };

  const visibleBoards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = state.boards.filter((b) => {
      if (nav === 'private') return privateUnlocked && !!b.isPrivate && !b.isTrashed;
      if (nav === 'archive') return !!b.isArchived && !b.isTrashed && !b.isPrivate;
      if (nav === 'trash') return !!b.isTrashed && (!b.isPrivate || privateUnlocked);
      if (nav === 'starred') return !b.isArchived && !b.isTrashed && !b.isPrivate && !!b.isStarred;
      if (nav === 'shared') return !b.isArchived && !b.isTrashed && !b.isPrivate && !!b.isShared;
      return !b.isArchived && !b.isTrashed && !b.isPrivate;
    });

    if (q) {
      list = list.filter((b) => {
        const matchTitle = b.title.toLowerCase().includes(q);
        const matchItems = b.items.some(
          (it) =>
            it.title.toLowerCase().includes(q) ||
            (it.subtitle || '').toLowerCase().includes(q) ||
            (it.content || '').toLowerCase().includes(q) ||
            (it.url || '').toLowerCase().includes(q) ||
            (it.tags || []).some((t) => t.toLowerCase().includes(q))
        );
        const matchChecklist = b.checklist.some((c) => c.text.toLowerCase().includes(q));
        return matchTitle || matchItems || matchChecklist;
      });
    }

    return [...list].sort((a, b) => Number(!!b.isPinned) - Number(!!a.isPinned));
  }, [state.boards, nav, searchQuery, privateUnlocked]);

  const visibleLooseItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return looseItems;
    return looseItems.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        (it.subtitle || '').toLowerCase().includes(q) ||
        (it.content || '').toLowerCase().includes(q) ||
        (it.url || '').toLowerCase().includes(q) ||
        (it.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }, [looseItems, searchQuery]);

  const visiblePrivateLooseItems = useMemo(() => {
    if (!privateUnlocked) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return privateLooseItems;
    return privateLooseItems.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        (it.subtitle || '').toLowerCase().includes(q) ||
        (it.content || '').toLowerCase().includes(q) ||
        (it.url || '').toLowerCase().includes(q) ||
        (it.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }, [privateLooseItems, searchQuery, privateUnlocked]);

  const filteredFlatItems = useMemo(() => {
    if (quickFilter === 'all') return [];
    const q = searchQuery.trim().toLowerCase();
    const results: { board: Board; item?: SavedItem; task?: ChecklistItem }[] = [];

    const matchesQuickType = (item: SavedItem) => {
      if (quickFilter === 'audio') return isAudioItem(item);
      if (quickFilter === 'file') return item.type === 'file' && !isAudioItem(item);
      return item.type === quickFilter;
    };

    activeBoards.forEach((board) => {
      if (quickFilter === 'task') {
        board.checklist.forEach((task) => {
          if (!q || task.text.toLowerCase().includes(q) || board.title.toLowerCase().includes(q)) {
            results.push({ board, task });
          }
        });
      } else {
        board.items.forEach((item) => {
          if (matchesQuickType(item)) {
            const matchQ =
              !q ||
              item.title.toLowerCase().includes(q) ||
              (item.subtitle || '').toLowerCase().includes(q) ||
              (item.url || '').toLowerCase().includes(q) ||
              (item.tags || []).some((t) => t.toLowerCase().includes(q)) ||
              board.title.toLowerCase().includes(q);
            if (matchQ) results.push({ board, item });
          }
        });
      }
    });
    if (quickFilter !== 'task') {
      looseItems.forEach((item) => {
        if (matchesQuickType(item)) {
          const matchQ =
            !q ||
            item.title.toLowerCase().includes(q) ||
            (item.subtitle || '').toLowerCase().includes(q) ||
            (item.url || '').toLowerCase().includes(q) ||
            (item.tags || []).some((t) => t.toLowerCase().includes(q));
          if (matchQ) results.push({ board: looseVirtualBoard, item });
        }
      });
    }
    return results;
  }, [activeBoards, looseItems, looseVirtualBoard, quickFilter, searchQuery]);

  const instantSearchHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: { id: string; label: string; sub: string; boardId: string; looseItem?: SavedItem }[] = [];
    activeBoards.forEach((b) => {
      if (b.title.toLowerCase().includes(q)) {
        hits.push({ id: `b-${b.id}`, label: b.title, sub: `${b.items.length} รายการ • บอร์ด`, boardId: b.id });
      }
      b.items.forEach((it) => {
        if (
          it.title.toLowerCase().includes(q) ||
          (it.subtitle || '').toLowerCase().includes(q) ||
          (it.content || '').toLowerCase().includes(q) ||
          (it.tags || []).some((t) => t.toLowerCase().includes(q))
        ) {
          hits.push({ id: it.id, label: it.title, sub: `${b.title} • ${it.type}`, boardId: b.id });
        }
      });
      b.checklist.forEach((c) => {
        if (c.text.toLowerCase().includes(q)) {
          hits.push({ id: c.id, label: c.text, sub: `${b.title} • รายการงาน`, boardId: b.id });
        }
      });
    });
    looseItems.forEach((it) => {
      if (
        it.title.toLowerCase().includes(q) ||
        (it.subtitle || '').toLowerCase().includes(q) ||
        (it.content || '').toLowerCase().includes(q) ||
        (it.tags || []).some((t) => t.toLowerCase().includes(q))
      ) {
        hits.push({
          id: it.id,
          label: it.title,
          sub: `หน้าหลัก (นอกบอร์ด) • ${it.type}`,
          boardId: LOOSE_BOARD_ID,
          looseItem: it,
        });
      }
    });
    return hits.slice(0, 7);
  }, [activeBoards, looseItems, searchQuery]);

  const selectedBoard = useMemo(
    () => state.boards.find((b) => b.id === selectedBoardId) || null,
    [state.boards, selectedBoardId]
  );

  // Windows Explorer-style multi-select (Ctrl+Click, Shift+Click, Ctrl+A, Esc, Marquee Drag-Select)
  const applyRangeOrToggleSelect = (
    targetId: string,
    orderedIds: string[],
    currentSelected: string[],
    anchorRef: React.MutableRefObject<string | null>,
    opts: { shiftKey: boolean; additive: boolean }
  ): string[] => {
    if (opts.shiftKey && anchorRef.current) {
      const startIdx = orderedIds.indexOf(anchorRef.current);
      const endIdx = orderedIds.indexOf(targetId);
      if (startIdx >= 0 && endIdx >= 0) {
        const [lo, hi] = startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        const rangeIds = orderedIds.slice(lo, hi + 1);
        if (opts.additive) {
          return Array.from(new Set([...currentSelected, ...rangeIds]));
        }
        return rangeIds;
      }
    }
    anchorRef.current = targetId;
    if (currentSelected.includes(targetId)) {
      return currentSelected.filter((id) => id !== targetId);
    }
    return [...currentSelected, targetId];
  };

  const handleBoardCardMultiSelect = (
    boardId: string,
    e: React.MouseEvent
  ): boolean => {
    const isModifier = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!boardSelectMode && !isModifier) return false;
    e.preventDefault();
    const orderedIds = visibleBoards.map((b) => b.id);
    const next = applyRangeOrToggleSelect(
      boardId,
      orderedIds,
      selectedBoardIds,
      lastSelectedBoardIdRef,
      { shiftKey: e.shiftKey, additive: e.ctrlKey || e.metaKey }
    );
    setBoardSelectMode(true);
    setSelectedBoardIds(next);
    return true;
  };

  const handleLooseCardMultiSelect = (
    itemId: string,
    orderedIds: string[],
    e: React.MouseEvent
  ): boolean => {
    const isModifier = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!looseSelectMode && !isModifier) return false;
    e.preventDefault();
    const next = applyRangeOrToggleSelect(
      itemId,
      orderedIds,
      selectedLooseItemIds,
      lastSelectedLooseIdRef,
      { shiftKey: e.shiftKey, additive: e.ctrlKey || e.metaKey }
    );
    setLooseSelectMode(true);
    setSelectedLooseItemIds(next);
    return true;
  };

  const handleDetailCardMultiSelect = (
    itemId: string,
    orderedIds: string[],
    e: React.MouseEvent
  ): boolean => {
    const isModifier = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!selectMode && !isModifier) return false;
    e.preventDefault();
    const next = applyRangeOrToggleSelect(
      itemId,
      orderedIds,
      selectedItemIds,
      lastSelectedDetailItemIdRef,
      { shiftKey: e.shiftKey, additive: e.ctrlKey || e.metaKey }
    );
    setSelectMode(true);
    setSelectedItemIds(next);
    return true;
  };

  const startMarqueeSelection = (
    zone: 'boards' | 'loose' | 'detail',
    e: React.PointerEvent<HTMLElement>
  ) => {
    // Desktop mouse primary button only (never interfere with touch scrolling on mobile)
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const target = e.target as Element | null;
    if (!target) return;
    if (target.closest('button, a, input, textarea, select, [data-pinora-popover="true"]')) return;

    // For draggable zones (boards & detail items), when NOT in select mode,
    // only start marquee from empty space/gaps so drag-to-reorder on cards keeps working!
    const inZoneSelectMode =
      zone === 'boards' ? boardSelectMode : zone === 'loose' ? looseSelectMode : selectMode;
    if ((zone === 'boards' || zone === 'detail') && !inZoneSelectMode) {
      if (target.closest('[data-select-id]')) return;
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const additive = e.ctrlKey || e.metaKey;
    const initialSelected =
      zone === 'boards'
        ? selectedBoardIds
        : zone === 'loose'
        ? selectedLooseItemIds
        : selectedItemIds;

    let dragging = false;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) < 6) return;
      dragging = true;
      ev.preventDefault();

      const left = Math.min(startX, ev.clientX);
      const top = Math.min(startY, ev.clientY);
      const width = Math.abs(dx);
      const height = Math.abs(dy);
      const right = left + width;
      const bottom = top + height;

      setMarqueeBox({ zone, left, top, width, height });

      const cards = document.querySelectorAll<HTMLElement>(
        `[data-select-zone="${zone}"][data-select-id]`
      );
      const hitIds: string[] = [];
      cards.forEach((el) => {
        const rect = el.getBoundingClientRect();
        const intersects =
          rect.left < right &&
          rect.right > left &&
          rect.top < bottom &&
          rect.bottom > top;
        if (intersects) {
          const id = el.getAttribute('data-select-id');
          if (id) hitIds.push(id);
        }
      });

      const merged = additive
        ? Array.from(new Set([...initialSelected, ...hitIds]))
        : hitIds;

      if (zone === 'boards') {
        setBoardSelectMode(true);
        setSelectedBoardIds(merged);
        if (hitIds.length > 0) lastSelectedBoardIdRef.current = hitIds[hitIds.length - 1];
      } else if (zone === 'loose') {
        setLooseSelectMode(true);
        setSelectedLooseItemIds(merged);
        if (hitIds.length > 0) lastSelectedLooseIdRef.current = hitIds[hitIds.length - 1];
      } else {
        setSelectMode(true);
        setSelectedItemIds(merged);
        if (hitIds.length > 0) lastSelectedDetailItemIdRef.current = hitIds[hitIds.length - 1];
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      if (dragging) {
        marqueeJustFinishedRef.current = Date.now();
        setMarqueeBox(null);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  // Keyboard shortcuts: Ctrl+A (Select All in active zone) and Esc (Clear multi-select)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      if (isTyping) return;
      if (
        viewerItem ||
        universalSaveOpen ||
        editingItem ||
        editingBoard ||
        createBoardOpen ||
        confirmDelete ||
        privateModalMode
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        if (selectedBoard) {
          const boardVisible = selectedBoard.items.filter(
            (it) => detailFilter === 'all' || it.type === detailFilter
          );
          if (boardVisible.length > 0) {
            e.preventDefault();
            setSelectMode(true);
            setSelectedItemIds(boardVisible.map((it) => it.id));
          }
          return;
        }
        const activeLoose = nav === 'private' ? privateLooseItems : looseItems;
        if (looseSelectMode || (visibleBoards.length === 0 && activeLoose.length > 0)) {
          if (activeLoose.length > 0) {
            e.preventDefault();
            setLooseSelectMode(true);
            setSelectedLooseItemIds(activeLoose.map((it) => it.id));
          }
          return;
        }
        if (visibleBoards.length > 0) {
          e.preventDefault();
          setBoardSelectMode(true);
          setSelectedBoardIds(visibleBoards.map((b) => b.id));
        }
        return;
      }

      if (e.key === 'Escape') {
        if (selectMode) {
          setSelectMode(false);
          setSelectedItemIds([]);
          lastSelectedDetailItemIdRef.current = null;
        } else if (boardSelectMode) {
          setBoardSelectMode(false);
          setSelectedBoardIds([]);
          lastSelectedBoardIdRef.current = null;
        } else if (looseSelectMode) {
          setLooseSelectMode(false);
          setSelectedLooseItemIds([]);
          lastSelectedLooseIdRef.current = null;
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    viewerItem,
    universalSaveOpen,
    editingItem,
    editingBoard,
    createBoardOpen,
    confirmDelete,
    privateModalMode,
    selectedBoard,
    detailFilter,
    nav,
    privateLooseItems,
    looseItems,
    looseSelectMode,
    boardSelectMode,
    selectMode,
    visibleBoards,
  ]);

  const unreadNotifications = state.notifications.filter((n) => !n.read).length;

  const displayAccountName =
    authUser?.user_metadata?.full_name ||
    authUser?.email?.split('@')[0] ||
    state.profile.displayName ||
    'โปรไฟล์ของฉัน';

  const displayAvatarUrl =
    authUser?.user_metadata?.avatar_url ||
    authUser?.user_metadata?.picture ||
    state.profile.avatarUrl;
  const [avatarError, setAvatarError] = useState(false);
  useEffect(() => {
    setAvatarError(false);
  }, [displayAvatarUrl]);

  const updateState = (updater: (prev: PinoraState) => PinoraState) => {
    setState((prev) => ({ ...updater(prev), updatedAt: Date.now() }));
  };

  const toggleChecklist = (boardId: string, taskId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id !== boardId
          ? b
          : {
              ...b,
              updatedAt: 'อัปเดตเมื่อสักครู่',
              checklist: b.checklist.map((c) => (c.id === taskId ? { ...c, done: !c.done } : c)),
            }
      ),
    }));
  };

  const addChecklistTask = (boardId: string, text: string) => {
    const clean = text.trim();
    if (!clean) return;
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id !== boardId
          ? b
          : {
              ...b,
              updatedAt: 'อัปเดตเมื่อสักครู่',
              checklist: [...b.checklist, { id: uid('task'), text: clean, done: false }],
            }
      ),
    }));
    setNewTaskInput('');
    showToast('เพิ่มรายการที่ต้องทำแล้ว');
  };

  const reorderBoards = (sourceId: string, targetId: string) => {
    updateState((prev) => {
      const list = [...prev.boards];
      const fromIdx = list.findIndex((b) => b.id === sourceId);
      const toIdx = list.findIndex((b) => b.id === targetId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      return { ...prev, boards: list };
    });
    showToast('สลับลำดับบอร์ดแล้ว');
  };

  const floatingStorageKey = `pinora_floating_windows_${authUser?.id || 'guest'}`;

  const clampFloatingSlot = (val: unknown, fallback: FloatingSlotIndex): FloatingSlotIndex => {
    const n = Number(val);
    if (n === 0 || n === 1 || n === 2) return n;
    return fallback;
  };

  const floatingMetrics = computeFloatingRowMetrics(floatingWindows);
  const floatingZoneMinHeight =
    (showFloatingPlusOverlay && Boolean(draggingBoardId)) ||
    isRepositioningFloating ||
    Boolean(pointerBoardDrag)
      ? floatingMetrics.fullGridHeight
      : floatingMetrics.openBottom;

  // Restore locked floating window slots & sizes per account
  useEffect(() => {
    floatingHydratedKeyRef.current = '';
    try {
      const raw = localStorage.getItem(floatingStorageKey);
      if (!raw) {
        floatingSavedBoundsRef.current = {};
        setFloatingWindows([]);
        floatingHydratedKeyRef.current = floatingStorageKey;
        return;
      }
      const parsed = JSON.parse(raw) as {
        openWindows?: Array<
          Partial<FloatingWindowState> & { boardId: string; x?: number; y?: number }
        >;
        savedBounds?: Record<
          string,
          {
            slotCol?: FloatingSlotIndex;
            slotRow?: FloatingSlotIndex;
            x?: number;
            y?: number;
            width?: number;
            height?: number;
            viewMode?: 'grid' | 'list';
          }
        >;
      };
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const migratedBounds: Record<
        string,
        {
          slotCol: FloatingSlotIndex;
          slotRow: FloatingSlotIndex;
          width: number;
          height: number;
          viewMode: 'grid' | 'list';
        }
      > = {};
      for (const [bId, b] of Object.entries(parsed.savedBounds || {})) {
        const fallbackCol = (b.x !== undefined ? (b.x < vw / 3 ? 0 : b.x < (vw * 2) / 3 ? 1 : 2) : 0) as FloatingSlotIndex;
        const fallbackRow = (b.y !== undefined ? (b.y < vh / 3 ? 0 : b.y < (vh * 2) / 3 ? 1 : 2) : 0) as FloatingSlotIndex;
        migratedBounds[bId] = {
          slotCol: clampFloatingSlot(b.slotCol, fallbackCol),
          slotRow: clampFloatingSlot(b.slotRow, fallbackRow),
          width: Math.min(vw - 16, Math.max(280, Number(b.width) || 400)),
          height: Math.min(vh - 24, Math.max(220, Number(b.height) || 340)),
          viewMode: b.viewMode === 'list' ? 'list' : 'grid',
        };
      }
      floatingSavedBoundsRef.current = migratedBounds;
      const restored: FloatingWindowState[] = (parsed.openWindows || []).map((w, idx) => {
        const width = Math.min(vw - 16, Math.max(280, Number(w.width) || 400));
        const height = Math.min(vh - 24, Math.max(220, Number(w.height) || 340));
        const legacyCol = (w.x !== undefined ? (w.x < vw / 3 ? 0 : w.x < (vw * 2) / 3 ? 1 : 2) : (idx % 3)) as FloatingSlotIndex;
        const legacyRow = (w.y !== undefined ? (w.y < vh / 3 ? 0 : w.y < (vh * 2) / 3 ? 1 : 2) : (Math.floor(idx / 3) % 3)) as FloatingSlotIndex;
        return {
          boardId: w.boardId,
          slotCol: clampFloatingSlot(w.slotCol, legacyCol),
          slotRow: clampFloatingSlot(w.slotRow, legacyRow),
          width,
          height,
          zOrder: Number(w.zOrder) || idx + 1,
          viewMode: w.viewMode === 'list' ? ('list' as const) : ('grid' as const),
        };
      });
      const maxZ = restored.reduce((m, w) => Math.max(m, w.zOrder), 1);
      floatingZCounterRef.current = maxZ;
      setFloatingWindows(restored);
    } catch {
      floatingSavedBoundsRef.current = {};
      setFloatingWindows([]);
    }
    floatingHydratedKeyRef.current = floatingStorageKey;
  }, [floatingStorageKey]);

  // Auto-save locked floating window slots & custom sizes whenever moved between slots, resized, opened, or closed
  useEffect(() => {
    if (floatingHydratedKeyRef.current !== floatingStorageKey) return;
    const nextSaved = { ...floatingSavedBoundsRef.current };
    for (const w of floatingWindows) {
      nextSaved[w.boardId] = {
        slotCol: w.slotCol,
        slotRow: w.slotRow,
        width: Math.round(w.width),
        height: Math.round(w.height),
        viewMode: w.viewMode,
      };
    }
    floatingSavedBoundsRef.current = nextSaved;
    try {
      localStorage.setItem(
        floatingStorageKey,
        JSON.stringify({
          openWindows: floatingWindows,
          savedBounds: nextSaved,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [floatingWindows, floatingStorageKey]);

  const openBoardAsFloatingWindow = (
    boardId: string,
    colIdx?: FloatingSlotIndex,
    rowIdx?: FloatingSlotIndex
  ) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const zoneW = boardZoneRef.current?.clientWidth || vw - 32;
    const saved = floatingSavedBoundsRef.current[boardId];
    const defaultW = saved
      ? Math.min(Math.max(240, zoneW - 16), Math.max(240, saved.width))
      : Math.min(390, Math.max(280, Math.floor(zoneW * 0.31)));
    const defaultH = saved
      ? Math.min(720, Math.max(180, saved.height))
      : 310;

    const nextZ = ++floatingZCounterRef.current;
    setFloatingWindows((prev) => {
      const existing = prev.find((w) => w.boardId === boardId);
      if (existing) {
        return prev.map((w) =>
          w.boardId === boardId
            ? {
                ...w,
                slotCol: colIdx !== undefined ? colIdx : w.slotCol,
                slotRow: rowIdx !== undefined ? rowIdx : w.slotRow,
                zOrder: nextZ,
              }
            : w
        );
      }
      let targetCol: FloatingSlotIndex = colIdx ?? saved?.slotCol ?? 0;
      let targetRow: FloatingSlotIndex = rowIdx ?? saved?.slotRow ?? 0;
      if (colIdx === undefined && rowIdx === undefined && !saved) {
        const used = new Set(prev.map((w) => `${w.slotCol}:${w.slotRow}`));
        const slotOrder: Array<[FloatingSlotIndex, FloatingSlotIndex]> = [
          [0, 0],
          [2, 0],
          [1, 0],
          [0, 2],
          [2, 2],
          [1, 1],
          [0, 1],
          [2, 1],
          [1, 2],
        ];
        const free = slotOrder.find(([c, r]) => !used.has(`${c}:${r}`));
        if (free) {
          targetCol = free[0];
          targetRow = free[1];
        }
      }
      return [
        ...prev,
        {
          boardId,
          slotCol: targetCol,
          slotRow: targetRow,
          width: defaultW,
          height: defaultH,
          zOrder: nextZ,
          viewMode: saved?.viewMode || 'grid',
        },
      ];
    });
  };

  const updateFloatingWindow = useCallback(
    (boardId: string, patch: Partial<FloatingWindowState>) => {
      setFloatingWindows((prev) =>
        prev.map((w) => (w.boardId === boardId ? { ...w, ...patch } : w))
      );
    },
    []
  );

  const batchUpdateFloatingWindows = useCallback(
    (patches: Record<string, Partial<FloatingWindowState>>) => {
      setFloatingWindows((prev) =>
        prev.map((w) => (patches[w.boardId] ? { ...w, ...patches[w.boardId] } : w))
      );
    },
    []
  );

  const focusFloatingWindow = useCallback((boardId: string) => {
    const nextZ = ++floatingZCounterRef.current;
    setFloatingWindows((prev) =>
      prev.map((w) => (w.boardId === boardId ? { ...w, zOrder: nextZ } : w))
    );
  }, []);

  const closeFloatingWindow = useCallback((boardId: string) => {
    setFloatingWindows((prev) => prev.filter((w) => w.boardId !== boardId));
  }, []);

  useEffect(() => {
    if (!draggingBoardId) {
      setShowFloatingPlusOverlay(false);
      return;
    }
    const onWindowDragOver = (e: DragEvent) => {
      if (showFloatingPlusOverlay) return;
      if (e.clientX === 0 && e.clientY === 0) return;
      const rect = boardGridRef.current?.getBoundingClientRect();
      const nearViewportEdge =
        e.clientX <= 32 ||
        e.clientX >= window.innerWidth - 32 ||
        e.clientY <= 48 ||
        e.clientY >= window.innerHeight - 32;
      const outsideGridEdge = rect
        ? e.clientX < rect.left - 18 ||
          e.clientX > rect.right + 18 ||
          e.clientY < rect.top - 44 ||
          e.clientY > rect.bottom + 24
        : false;
      if (nearViewportEdge || outsideGridEdge) {
        setShowFloatingPlusOverlay(true);
      }
    };
    window.addEventListener('dragover', onWindowDragOver);
    return () => window.removeEventListener('dragover', onWindowDragOver);
  }, [draggingBoardId, showFloatingPlusOverlay]);

  const reorderItemsInBoard = (boardId: string, sourceItemId: string, targetItemId: string) => {
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => {
        if (b.id !== boardId) return b;
        const items = [...b.items];
        const fromIdx = items.findIndex((it) => it.id === sourceItemId);
        const toIdx = items.findIndex((it) => it.id === targetItemId);
        if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return b;
        const [moved] = items.splice(fromIdx, 1);
        items.splice(toIdx, 0, moved);
        return { ...b, items, updatedAt: 'อัปเดตเมื่อสักครู่' };
      }),
    }));
  };

  const deleteChecklistTask = (boardId: string, taskId: string) => {
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id !== boardId ? b : { ...b, checklist: b.checklist.filter((c) => c.id !== taskId) }
      ),
    }));
  };

  const togglePinBoard = (boardId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => (b.id === boardId ? { ...b, isPinned: !b.isPinned } : b)),
    }));
    setOpenMenuBoardId(null);
  };

  const toggleStarBoard = (boardId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => (b.id === boardId ? { ...b, isStarred: !b.isStarred } : b)),
    }));
  };

  const archiveBoard = (boardId: string) => {
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id === boardId ? { ...b, isArchived: !b.isArchived, isTrashed: false } : b
      ),
    }));
    setOpenMenuBoardId(null);
    if (selectedBoardId === boardId) setSelectedBoardId(null);
    showToast('ย้ายบอร์ดเข้าคลังเก็บถาวรแล้ว');
  };

  const trashBoard = (boardId: string) => {
    const now = Date.now();
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id === boardId ? { ...b, isTrashed: true, isArchived: false, trashedAtMs: now } : b
      ),
    }));
    setOpenMenuBoardId(null);
    if (selectedBoardId === boardId) setSelectedBoardId(null);
    showToast('ย้ายบอร์ดไปที่ถังขยะแล้ว');
  };

  const restoreBoard = (boardId: string) => {
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id === boardId ? { ...b, isTrashed: false, isArchived: false, trashedAtMs: undefined } : b
      ),
    }));
    setOpenMenuBoardId(null);
    showToast('กู้คืนบอร์ดเรียบร้อย');
  };

  const deleteBoardPermanently = (boardId: string) => {
    const targetBoard = state.boards.find((b) => b.id === boardId);
    if (targetBoard) {
      targetBoard.items.forEach((it) => {
        void removeMediaAssets(it, authUser?.id);
      });
      if (targetBoard.driveFolderId || authUser?.id) {
        void removeBoardDriveFolder(targetBoard.driveFolderId, authUser?.id, {
          folderName: targetBoard.title,
          isPrivate: Boolean(targetBoard.isPrivate),
        });
      }
    }
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.filter((b) => b.id !== boardId),
    }));
    setOpenMenuBoardId(null);
    if (selectedBoardId === boardId) setSelectedBoardId(null);
    showToast('ลบบอร์ดถาวรเรียบร้อย');
  };

  const deleteItemFromBoard = (boardId: string, itemId: string) => {
    const board = state.boards.find((b) => b.id === boardId);
    const targetItem = board?.items.find((it) => it.id === itemId);
    if (!board || !targetItem) return;
    const trashedEntry: TrashedItem = {
      item: targetItem,
      sourceBoardId: board.id,
      sourceBoardTitle: board.title,
      trashedAt: 'ลบเมื่อสักครู่',
      trashedAtMs: Date.now(),
    };
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => {
        if (b.id !== boardId) return b;
        const remaining = b.items.filter((it) => it.id !== itemId);
        const nextCover =
          remaining.length === 0
            ? undefined
            : b.coverImage && targetItem.thumbnail === b.coverImage
            ? remaining.find((it) => it.thumbnail)?.thumbnail
            : b.coverImage;
        return { ...b, items: remaining, coverImage: nextCover, updatedAt: 'อัปเดตเมื่อสักครู่' };
      }),
      trashedItems: [trashedEntry, ...(prev.trashedItems ?? [])],
    }));
    showToast('ย้ายรายการไปที่ถังขยะแล้ว');
  };

  const deleteLooseItem = (itemId: string) => {
    const targetItem = (state.looseItems ?? []).find((it) => it.id === itemId);
    if (!targetItem) return;
    const trashedEntry: TrashedItem = {
      item: targetItem,
      sourceBoardId: LOOSE_BOARD_ID,
      sourceBoardTitle: 'หน้าหลัก (นอกบอร์ด)',
      trashedAt: 'ลบเมื่อสักครู่',
      trashedAtMs: Date.now(),
    };
    updateState((prev) => ({
      ...prev,
      looseItems: (prev.looseItems ?? []).filter((it) => it.id !== itemId),
      trashedItems: [trashedEntry, ...(prev.trashedItems ?? [])],
    }));
    showToast('ย้ายรายการไปที่ถังขยะแล้ว');
  };

  const deletePrivateLooseItem = (itemId: string) => {
    const targetItem = (state.privateLooseItems ?? []).find((it) => it.id === itemId);
    if (!targetItem) return;
    const trashedEntry: TrashedItem = {
      item: targetItem,
      sourceBoardId: PRIVATE_LOOSE_BOARD_ID,
      sourceBoardTitle: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
      trashedAt: 'ลบเมื่อสักครู่',
      trashedAtMs: Date.now(),
    };
    updateState((prev) => ({
      ...prev,
      privateLooseItems: (prev.privateLooseItems ?? []).filter((it) => it.id !== itemId),
      trashedItems: [trashedEntry, ...(prev.trashedItems ?? [])],
    }));
    showToast('ย้ายรายการไปที่ถังขยะแล้ว');
  };

  const restoreTrashedItem = (itemId: string) => {
    const entry = (state.trashedItems ?? []).find((t) => t.item.id === itemId);
    if (!entry) return;
    const isFromLoose = entry.sourceBoardId === LOOSE_BOARD_ID;
    const isFromPrivateLoose = entry.sourceBoardId === PRIVATE_LOOSE_BOARD_ID;
    const originalBoard = !isFromLoose && !isFromPrivateLoose
      ? state.boards.find((b) => b.id === entry.sourceBoardId && !b.isTrashed)
      : undefined;
    updateState((prev) => {
      const remainingTrash = (prev.trashedItems ?? []).filter((t) => t.item.id !== itemId);
      if (originalBoard) {
        return {
          ...prev,
          boards: prev.boards.map((b) =>
            b.id === originalBoard.id
              ? { ...b, items: [entry.item, ...b.items], updatedAt: 'อัปเดตเมื่อสักครู่' }
              : b
          ),
          trashedItems: remainingTrash,
        };
      }
      if (isFromPrivateLoose) {
        return {
          ...prev,
          privateLooseItems: [entry.item, ...(prev.privateLooseItems ?? [])],
          trashedItems: remainingTrash,
        };
      }
      return {
        ...prev,
        looseItems: [entry.item, ...(prev.looseItems ?? [])],
        trashedItems: remainingTrash,
      };
    });
    if (originalBoard) {
      showToast(`กู้คืน "${entry.item.title}" กลับไปที่บอร์ด "${originalBoard.title}" แล้ว`);
    } else if (isFromPrivateLoose) {
      showToast(`กู้คืน "${entry.item.title}" กลับไปที่พื้นที่ส่วนตัว (นอกบอร์ด) แล้ว`);
    } else if (isFromLoose) {
      showToast(`กู้คืน "${entry.item.title}" กลับไปที่หน้าหลัก (นอกบอร์ด) แล้ว`);
    } else {
      showToast(`บอร์ดเดิมไม่อยู่แล้ว — กู้คืน "${entry.item.title}" ไว้ที่หน้าหลัก (นอกบอร์ด) แทนแล้ว`);
    }
  };

  // --------------------------------------------------------------------------
  // BULK MULTI-SELECT HANDLERS (BOARDS & LOOSE ITEMS)
  // --------------------------------------------------------------------------

  const toggleSelectBoard = (boardId: string) => {
    setSelectedBoardIds((prev) =>
      prev.includes(boardId) ? prev.filter((id) => id !== boardId) : [...prev, boardId]
    );
  };

  const handleBulkToggleBoardsPrivate = (makePrivate: boolean) => {
    if (selectedBoardIds.length === 0) return;
    if (makePrivate && !state.privatePasscodeHash) {
      setPendingPrivateBoardIds([...selectedBoardIds]);
      setPrivateAutoLockDraft(privateAutoLockMinutes);
      setPrivatePassInput('');
      setPrivatePassConfirm('');
      setPrivatePassError(null);
      setShowPrivatePass(false);
      setPrivateModalMode('setup');
      return;
    }
    const idSet = new Set(selectedBoardIds);
    const boardsToSync = state.boards.filter((b) => idSet.has(b.id));
    const count = selectedBoardIds.length;
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        idSet.has(b.id)
          ? { ...b, isPrivate: makePrivate || undefined, isArchived: makePrivate ? false : b.isArchived }
          : b
      ),
    }));
    if (authUser?.id && boardsToSync.length > 0) {
      const uidForDrive = authUser.id;
      void (async () => {
        const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
        if (!token) return;
        const resolvedFolderMap = new Map<string, string>();
        for (const b of boardsToSync) {
          if (b.driveFolderId) {
            await moveDriveFolderScope(b.driveFolderId, token, uidForDrive, makePrivate);
          } else {
            const fileIds = b.items.flatMap((it) => getAllItemDriveFileIds(it));
            if (fileIds.length > 0) {
              let resolvedId: string | undefined;
              for (const fid of fileIds) {
                const movedId = await moveDriveFileToSubfolder(
                  fid,
                  token,
                  uidForDrive,
                  b.title,
                  resolvedId,
                  makePrivate
                );
                if (movedId && !resolvedId) resolvedId = movedId;
              }
              if (resolvedId) resolvedFolderMap.set(b.id, resolvedId);
            }
          }
        }
        if (resolvedFolderMap.size > 0) {
          updateState((prev) => ({
            ...prev,
            boards: prev.boards.map((b) =>
              resolvedFolderMap.has(b.id) ? { ...b, driveFolderId: resolvedFolderMap.get(b.id) } : b
            ),
          }));
        }
        if (hasActiveVaultKey()) {
          await syncPrivacyEncryptionInBackground(
            boardsToSync.flatMap((b) =>
              b.items.map((item) => ({
                item,
                folderName: b.title,
                folderId: resolvedFolderMap.get(b.id) || b.driveFolderId,
                targetIsPrivate: makePrivate,
              }))
            ),
            uidForDrive
          );
        }
      })();
    }
    setBoardSelectMode(false);
    setSelectedBoardIds([]);
    showToast(
      makePrivate
        ? `ย้าย ${count} บอร์ดเข้าพื้นที่ส่วนตัวแล้ว`
        : `นำ ${count} บอร์ดออกจากพื้นที่ส่วนตัวแล้ว`
    );
  };

  const handleBulkArchiveBoards = () => {
    if (selectedBoardIds.length === 0) return;
    const idSet = new Set(selectedBoardIds);
    const count = selectedBoardIds.length;
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => (idSet.has(b.id) ? { ...b, isArchived: true } : b)),
    }));
    setBoardSelectMode(false);
    setSelectedBoardIds([]);
    showToast(`เก็บ ${count} บอร์ดเข้าคลังถาวรแล้ว`);
  };

  const handleBulkTrashBoards = () => {
    if (selectedBoardIds.length === 0) return;
    const idSet = new Set(selectedBoardIds);
    const count = selectedBoardIds.length;
    const nowMs = Date.now();
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        idSet.has(b.id) ? { ...b, isTrashed: true, trashedAtMs: nowMs } : b
      ),
    }));
    if (selectedBoardId && idSet.has(selectedBoardId)) {
      setSelectedBoardId(null);
    }
    setBoardSelectMode(false);
    setSelectedBoardIds([]);
    showToast(`ย้าย ${count} บอร์ดไปที่ถังขยะแล้ว`);
  };

  const toggleSelectLooseItem = (itemId: string) => {
    setSelectedLooseItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const handleBulkMoveLooseItems = (sourceIsPrivate: boolean, targetBoardId: string) => {
    if (selectedLooseItemIds.length === 0) return;
    const fromId = sourceIsPrivate ? PRIVATE_LOOSE_BOARD_ID : LOOSE_BOARD_ID;
    if (targetBoardId === fromId) {
      showToast('รายการเหล่านี้อยู่ในตำแหน่งนี้แล้ว');
      return;
    }
    const idSet = new Set(selectedLooseItemIds);
    const sourceList = sourceIsPrivate ? privateLooseItems : looseItems;
    const itemsToMove = sourceList.filter((it) => idSet.has(it.id));
    if (itemsToMove.length === 0) return;

    updateState((prev) => {
      const nextLoose = sourceIsPrivate
        ? prev.looseItems ?? []
        : (prev.looseItems ?? []).filter((it) => !idSet.has(it.id));
      const nextPrivateLoose = sourceIsPrivate
        ? (prev.privateLooseItems ?? []).filter((it) => !idSet.has(it.id))
        : prev.privateLooseItems ?? [];

      if (targetBoardId === LOOSE_BOARD_ID) {
        return {
          ...prev,
          looseItems: [...itemsToMove, ...nextLoose],
          privateLooseItems: nextPrivateLoose,
        };
      }
      if (targetBoardId === PRIVATE_LOOSE_BOARD_ID) {
        return {
          ...prev,
          looseItems: nextLoose,
          privateLooseItems: [...itemsToMove, ...nextPrivateLoose],
        };
      }
      const firstThumb = itemsToMove.find((it) => it.thumbnail)?.thumbnail;
      return {
        ...prev,
        looseItems: nextLoose,
        privateLooseItems: nextPrivateLoose,
        boards: prev.boards.map((b) =>
          b.id === targetBoardId
            ? {
                ...b,
                updatedAt: 'อัปเดตเมื่อสักครู่',
                items: [...itemsToMove, ...b.items],
                coverImage: !b.coverImage && firstThumb ? firstThumb : b.coverImage,
              }
            : b
        ),
      };
    });

    if (authUser?.id) {
      const uidForDrive = authUser.id;
      const destBoard =
        targetBoardId === LOOSE_BOARD_ID || targetBoardId === PRIVATE_LOOSE_BOARD_ID
          ? undefined
          : state.boards.find((b) => b.id === targetBoardId);
      const targetFolderName = destBoard ? destBoard.title : undefined;
      const targetIsPrivate = targetBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(destBoard?.isPrivate);
      const driveIdsToMove = itemsToMove.flatMap((it) => getAllItemDriveFileIds(it));
      if (driveIdsToMove.length > 0) {
        void (async () => {
          const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
          if (!token) return;
          let resolvedId = destBoard?.driveFolderId;
          for (const fid of driveIdsToMove) {
            const movedId = await moveDriveFileToSubfolder(
              fid,
              token,
              uidForDrive,
              targetFolderName,
              resolvedId,
              targetIsPrivate
            );
            if (movedId && !resolvedId) resolvedId = movedId;
          }
          if (resolvedId && destBoard && !destBoard.driveFolderId) {
            updateState((prev) => ({
              ...prev,
              boards: prev.boards.map((b) =>
                b.id === destBoard.id && !b.driveFolderId ? { ...b, driveFolderId: resolvedId } : b
              ),
            }));
          }
          if (sourceIsPrivate !== targetIsPrivate && hasActiveVaultKey()) {
            await syncPrivacyEncryptionInBackground(
              itemsToMove.map((item) => ({
                item,
                folderName: targetFolderName,
                folderId: resolvedId || destBoard?.driveFolderId,
                targetIsPrivate,
              })),
              uidForDrive
            );
          }
        })();
      }
    }

    const destLabel =
      targetBoardId === LOOSE_BOARD_ID
        ? 'หน้าหลัก (นอกบอร์ด)'
        : targetBoardId === PRIVATE_LOOSE_BOARD_ID
        ? 'พื้นที่ส่วนตัว (นอกบอร์ด)'
        : state.boards.find((b) => b.id === targetBoardId)?.title || 'บอร์ดปลายทาง';
    setLooseSelectMode(false);
    setSelectedLooseItemIds([]);
    showToast(`ย้าย ${itemsToMove.length} รายการไปที่ "${destLabel}" แล้ว`);
  };

  const handleBulkTrashLooseItems = (sourceIsPrivate: boolean) => {
    if (selectedLooseItemIds.length === 0) return;
    const idSet = new Set(selectedLooseItemIds);
    const sourceList = sourceIsPrivate ? privateLooseItems : looseItems;
    const itemsToTrash = sourceList.filter((it) => idSet.has(it.id));
    if (itemsToTrash.length === 0) return;
    const nowMs = Date.now();
    const entries: TrashedItem[] = itemsToTrash.map((it) => ({
      item: it,
      sourceBoardId: sourceIsPrivate ? PRIVATE_LOOSE_BOARD_ID : LOOSE_BOARD_ID,
      sourceBoardTitle: sourceIsPrivate ? 'พื้นที่ส่วนตัว (นอกบอร์ด)' : 'หน้าหลัก (นอกบอร์ด)',
      trashedAt: 'ลบเมื่อสักครู่',
      trashedAtMs: nowMs,
    }));
    updateState((prev) => ({
      ...prev,
      looseItems: sourceIsPrivate
        ? prev.looseItems
        : (prev.looseItems ?? []).filter((it) => !idSet.has(it.id)),
      privateLooseItems: sourceIsPrivate
        ? (prev.privateLooseItems ?? []).filter((it) => !idSet.has(it.id))
        : prev.privateLooseItems,
      trashedItems: [...entries, ...(prev.trashedItems ?? [])],
    }));
    setLooseSelectMode(false);
    setSelectedLooseItemIds([]);
    showToast(`ย้าย ${itemsToTrash.length} รายการไปที่ถังขยะแล้ว`);
  };

  const handleBulkMoveBoardItems = (
    sourceBoardId: string,
    itemIds: string[],
    targetBoardId: string,
    options?: { restoreOriginBoard?: boolean }
  ) => {
    if (itemIds.length === 0) return;
    if (sourceBoardId === targetBoardId && !options?.restoreOriginBoard) {
      showToast('รายการเหล่านี้อยู่ในตำแหน่งนี้แล้ว');
      return;
    }
    if (targetBoardId === PRIVATE_LOOSE_BOARD_ID && !state.privatePasscodeHash) {
      setPendingPrivateItemMove({ sourceBoardId, itemIds: [...itemIds] });
      setPrivateAutoLockDraft(privateAutoLockMinutes);
      setPrivatePassInput('');
      setPrivatePassConfirm('');
      setPrivatePassError(null);
      setShowPrivatePass(false);
      setPrivateModalMode('setup');
      return;
    }

    const idSet = new Set(itemIds);
    const sourceBoardObj =
      sourceBoardId === LOOSE_BOARD_ID || sourceBoardId === PRIVATE_LOOSE_BOARD_ID
        ? undefined
        : state.boards.find((b) => b.id === sourceBoardId);
    const targetBoardObj =
      targetBoardId === LOOSE_BOARD_ID || targetBoardId === PRIVATE_LOOSE_BOARD_ID
        ? undefined
        : state.boards.find((b) => b.id === targetBoardId);
    let rawItemsToMove: SavedItem[] = [];
    if (sourceBoardId === LOOSE_BOARD_ID) {
      rawItemsToMove = looseItems.filter((it) => idSet.has(it.id));
    } else if (sourceBoardId === PRIVATE_LOOSE_BOARD_ID) {
      rawItemsToMove = privateLooseItems.filter((it) => idSet.has(it.id));
    } else {
      rawItemsToMove = sourceBoardObj ? sourceBoardObj.items.filter((it) => idSet.has(it.id)) : [];
    }
    if (rawItemsToMove.length === 0) return;

    const targetIsPrivate = targetBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(targetBoardObj?.isPrivate);
    const sourceIsPublicBoard = Boolean(sourceBoardObj && !sourceBoardObj.isPrivate);
    const shouldRestoreOrigin = Boolean(options?.restoreOriginBoard && !targetIsPrivate);

    const destMap = new Map<string, SavedItem[]>();
    const activePublicBoardIds = new Set(
      state.boards.filter((b) => !b.isTrashed && !b.isPrivate).map((b) => b.id)
    );

    for (const it of rawItemsToMove) {
      let itemDest = targetBoardId;
      let nextOrigin = it.privateOriginBoardId;

      if (targetIsPrivate) {
        if (sourceIsPublicBoard) {
          nextOrigin = sourceBoardId;
        } else if (sourceBoardId === LOOSE_BOARD_ID) {
          nextOrigin = undefined;
        }
      } else {
        if (shouldRestoreOrigin && it.privateOriginBoardId && activePublicBoardIds.has(it.privateOriginBoardId)) {
          itemDest = it.privateOriginBoardId;
        }
        nextOrigin = undefined;
      }

      const prepared: SavedItem = { ...it, privateOriginBoardId: nextOrigin };
      const bucket = destMap.get(itemDest) ?? [];
      bucket.push(prepared);
      destMap.set(itemDest, bucket);
    }

    updateState((prev) => {
      let nextLoose = prev.looseItems ?? [];
      let nextPrivateLoose = prev.privateLooseItems ?? [];
      let nextBoards = prev.boards;

      if (sourceBoardId === LOOSE_BOARD_ID) {
        nextLoose = nextLoose.filter((it) => !idSet.has(it.id));
      } else if (sourceBoardId === PRIVATE_LOOSE_BOARD_ID) {
        nextPrivateLoose = nextPrivateLoose.filter((it) => !idSet.has(it.id));
      } else {
        nextBoards = nextBoards.map((b) => {
          if (b.id !== sourceBoardId) return b;
          const remaining = b.items.filter((it) => !idSet.has(it.id));
          const removedThumbs = new Set(
            b.items.filter((it) => idSet.has(it.id) && it.thumbnail).map((it) => it.thumbnail!)
          );
          const nextCover =
            remaining.length === 0
              ? undefined
              : b.coverImage && removedThumbs.has(b.coverImage)
              ? remaining.find((it) => it.thumbnail)?.thumbnail
              : b.coverImage;
          return { ...b, updatedAt: 'อัปเดตเมื่อสักครู่', items: remaining, coverImage: nextCover };
        });
      }

      for (const [destId, movedGroup] of destMap.entries()) {
        if (destId === LOOSE_BOARD_ID) {
          nextLoose = [...movedGroup, ...nextLoose];
        } else if (destId === PRIVATE_LOOSE_BOARD_ID) {
          nextPrivateLoose = [...movedGroup, ...nextPrivateLoose];
        } else {
          const firstThumb = movedGroup.find((it) => it.thumbnail)?.thumbnail;
          nextBoards = nextBoards.map((b) =>
            b.id === destId
              ? {
                  ...b,
                  updatedAt: 'อัปเดตเมื่อสักครู่',
                  items: [...movedGroup, ...b.items],
                  coverImage: !b.coverImage && firstThumb ? firstThumb : b.coverImage,
                }
              : b
          );
        }
      }

      return { ...prev, looseItems: nextLoose, privateLooseItems: nextPrivateLoose, boards: nextBoards };
    });

    if (authUser?.id) {
      const uidForDrive = authUser.id;
      const driveGroups: Array<{ destBoard?: Board; isPrivate: boolean; items: SavedItem[] }> = [];
      for (const [destId, movedGroup] of destMap.entries()) {
        const driveItems = movedGroup.filter(
          (it) => Boolean(it.driveFolderId) || getAllItemDriveFileIds(it).length > 0
        );
        if (driveItems.length === 0) continue;
        const destBoard =
          destId === LOOSE_BOARD_ID || destId === PRIVATE_LOOSE_BOARD_ID
            ? undefined
            : state.boards.find((b) => b.id === destId);
        const isPrivate = destId === PRIVATE_LOOSE_BOARD_ID || Boolean(destBoard?.isPrivate);
        driveGroups.push({ destBoard, isPrivate, items: driveItems });
      }
      if (driveGroups.length > 0) {
        void (async () => {
          const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
          if (!token) return;
          const newFolderUpdates = new Map<string, string>();
          const movedItemFolderUpdates = new Map<string, string>();
          for (const group of driveGroups) {
            const targetFolderName = group.destBoard ? group.destBoard.title : undefined;
            let resolvedId = group.destBoard?.driveFolderId;
            for (const it of group.items) {
              const allDriveIds = getAllItemDriveFileIds(it);
              if (!it.driveFolderId && allDriveIds.length > 1) {
                const destParentId = targetFolderName
                  ? await getOrCreatePinoraSubfolder(token, uidForDrive, targetFolderName, resolvedId, group.isPrivate)
                  : group.isPrivate
                  ? await getOrCreatePinoraVaultFolder(token, uidForDrive)
                  : await getOrCreatePinoraFolder(token, uidForDrive);
                if (targetFolderName && destParentId && !resolvedId) resolvedId = destParentId;
                const itemSubId = await getOrCreateChildFolder(token, destParentId, it.title || 'อัลบั้ม');
                if (itemSubId) {
                  for (const fid of allDriveIds) {
                    await moveDriveItemToParent(fid, itemSubId, token);
                  }
                  movedItemFolderUpdates.set(it.id, itemSubId);
                  continue;
                }
              }
              const idsToMove = it.driveFolderId ? [it.driveFolderId] : allDriveIds;
              for (const fid of idsToMove) {
                const movedId = await moveDriveFileToSubfolder(
                  fid,
                  token,
                  uidForDrive,
                  targetFolderName,
                  resolvedId,
                  group.isPrivate
                );
                if (movedId && !resolvedId) resolvedId = movedId;
              }
            }
            if (resolvedId && group.destBoard && !group.destBoard.driveFolderId) {
              newFolderUpdates.set(group.destBoard.id, resolvedId);
            }
          }
          if (newFolderUpdates.size > 0 || movedItemFolderUpdates.size > 0) {
            const applyItemFolder = (it: SavedItem) => {
              const fid = movedItemFolderUpdates.get(it.id);
              return fid && it.driveFolderId !== fid ? { ...it, driveFolderId: fid } : it;
            };
            updateState((prev) => ({
              ...prev,
              looseItems: (prev.looseItems ?? []).map(applyItemFolder),
              privateLooseItems: (prev.privateLooseItems ?? []).map(applyItemFolder),
              boards: prev.boards.map((b) => {
                const fid = newFolderUpdates.get(b.id);
                const nextItems = movedItemFolderUpdates.size > 0 ? b.items.map(applyItemFolder) : b.items;
                return fid && !b.driveFolderId
                  ? { ...b, driveFolderId: fid, items: nextItems }
                  : movedItemFolderUpdates.size > 0
                  ? { ...b, items: nextItems }
                  : b;
              }),
            }));
          }
        })();
      }
    }

    setSelectMode(false);
    setSelectedItemIds([]);
    setLooseSelectMode(false);
    setSelectedLooseItemIds([]);

    if (shouldRestoreOrigin) {
      const restoredBoardIds = Array.from(destMap.keys()).filter((id) => id !== LOOSE_BOARD_ID);
      const looseCount = destMap.get(LOOSE_BOARD_ID)?.length ?? 0;
      const restoredCount = rawItemsToMove.length - looseCount;
      if (restoredCount > 0 && looseCount === 0 && restoredBoardIds.length === 1) {
        const bTitle = state.boards.find((b) => b.id === restoredBoardIds[0])?.title || 'บอร์ดเดิม';
        showToast(`นำ ${rawItemsToMove.length} รายการออกจากพื้นที่ส่วนตัว กลับเข้าบอร์ด "${bTitle}" แล้ว`);
      } else if (restoredCount > 0 && looseCount === 0) {
        showToast(`นำ ${rawItemsToMove.length} รายการออกจากพื้นที่ส่วนตัว กลับเข้าบอร์ดเดิมแล้ว`);
      } else if (restoredCount > 0 && looseCount > 0) {
        showToast(
          `นำ ${rawItemsToMove.length} รายการออกจากพื้นที่ส่วนตัวแล้ว (กลับบอร์ดเดิม ${restoredCount}, หน้าหลัก ${looseCount})`
        );
      } else {
        showToast(`นำ ${rawItemsToMove.length} รายการออกจากพื้นที่ส่วนตัว ไปที่ "หน้าหลัก (นอกบอร์ด)" แล้ว`);
      }
      return;
    }

    const destLabel =
      targetBoardId === LOOSE_BOARD_ID
        ? 'หน้าหลัก (นอกบอร์ด)'
        : targetBoardId === PRIVATE_LOOSE_BOARD_ID
        ? 'พื้นที่ส่วนตัว (นอกบอร์ด)'
        : state.boards.find((b) => b.id === targetBoardId)?.title || 'บอร์ดปลายทาง';
    showToast(`ย้าย ${rawItemsToMove.length} รายการไปที่ "${destLabel}" แล้ว`);
  };

  const permanentlyDeleteTrashedItem = (itemId: string) => {
    const entry = (state.trashedItems ?? []).find((t) => t.item.id === itemId);
    if (entry) {
      void removeMediaAssets(entry.item, authUser?.id);
    }
    updateState((prev) => ({
      ...prev,
      trashedItems: (prev.trashedItems ?? []).filter((t) => t.item.id !== itemId),
    }));
    showToast('ลบรายการถาวรเรียบร้อย');
  };

  const emptyTrash = () => {
    const trashedBoards = state.boards.filter((b) => b.isTrashed && (!b.isPrivate || privateUnlocked));
    const trashedBoardIds = new Set(trashedBoards.map((b) => b.id));
    const trashedItemsList = visibleTrashedItems;
    const trashedItemIds = new Set(trashedItemsList.map((entry) => entry.item.id));
    trashedBoards.forEach((b) => {
      b.items.forEach((it) => {
        void removeMediaAssets(it, authUser?.id);
      });
      if (b.driveFolderId || authUser?.id) {
        void removeBoardDriveFolder(b.driveFolderId, authUser?.id, {
          folderName: b.title,
          isPrivate: Boolean(b.isPrivate),
        });
      }
    });
    trashedItemsList.forEach((entry) => {
      void removeMediaAssets(entry.item, authUser?.id);
    });
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.filter((b) => !trashedBoardIds.has(b.id)),
      trashedItems: (prev.trashedItems ?? []).filter((t) => !trashedItemIds.has(t.item.id)),
    }));
    showToast('ล้างถังขยะทั้งหมดเรียบร้อย');
  };

  // --------------------------------------------------------------------------
  // PRIVATE SPACE (PASSCODE & AUTO-LOCK)
  // --------------------------------------------------------------------------

  const syncPrivacyEncryptionInBackground = useCallback(
    async (
      jobs: Array<{
        item: SavedItem;
        folderName?: string;
        folderId?: string;
        targetIsPrivate: boolean;
      }>,
      uidForDrive: string
    ) => {
      if (!uidForDrive || !hasActiveVaultKey() || jobs.length === 0) return;
      for (const job of jobs) {
        if (!hasActiveVaultKey()) break;
        const res = await syncItemEncryptionForPrivacyScope(
          job.item,
          job.targetIsPrivate,
          uidForDrive,
          { folderName: job.folderName, folderId: job.folderId }
        );
        if (res.changed) {
          const nextItem = res.updatedItem;
          updateState((prev) => ({
            ...prev,
            boards: prev.boards.map((b) => ({
              ...b,
              items: b.items.map((it) => (it.id === nextItem.id ? nextItem : it)),
            })),
            looseItems: (prev.looseItems ?? []).map((it) => (it.id === nextItem.id ? nextItem : it)),
            privateLooseItems: (prev.privateLooseItems ?? []).map((it) =>
              it.id === nextItem.id ? nextItem : it
            ),
          }));
        }
      }
    },
    [updateState]
  );

  const upgradeUnencryptedPrivateItemsInBackground = useCallback(
    (snap: PinoraState, uidForDrive?: string) => {
      if (!uidForDrive || !hasActiveVaultKey()) return;
      const pendingJobs: Array<{
        item: SavedItem;
        folderName?: string;
        folderId?: string;
        targetIsPrivate: boolean;
      }> = [];
      const needsEncrypt = (it: SavedItem) => {
        if (it.mediaItems && it.mediaItems.length > 0) {
          return it.mediaItems.some((s) => Boolean(s.driveFileId || s.localMediaId) && !s.isEncrypted);
        }
        return Boolean(it.driveFileId || it.localMediaId) && !it.isEncrypted;
      };
      for (const b of snap.boards) {
        if (!b.isPrivate || b.isTrashed) continue;
        for (const it of b.items) {
          if (needsEncrypt(it)) {
            pendingJobs.push({ item: it, folderName: b.title, folderId: b.driveFolderId, targetIsPrivate: true });
          }
        }
      }
      for (const it of snap.privateLooseItems ?? []) {
        if (needsEncrypt(it)) {
          pendingJobs.push({ item: it, targetIsPrivate: true });
        }
      }
      if (pendingJobs.length > 0) {
        void syncPrivacyEncryptionInBackground(pendingJobs, uidForDrive);
      }
    },
    [syncPrivacyEncryptionInBackground]
  );

  const closePrivateModal = useCallback(() => {
    privateUnlockInPlaceRef.current = false;
    setPrivateModalMode(null);
    setPrivatePassInput('');
    setPrivatePassConfirm('');
    setPrivateCurrentPassInput('');
    setPrivateRecoveryKeyInput('');
    setPrivateRecoveryKeyDisplay(null);
    setPrivateRecoveryCopied(false);
    setPrivatePassError(null);
    setShowPrivatePass(false);
    setPendingPrivateBoardId(null);
    setPendingPrivateBoardIds([]);
    setPendingPrivateItemMove(null);
  }, []);

  const lockPrivateSpace = useCallback(
    (silent = false) => {
      clearActiveVaultKey();
      setPrivateUnlocked(false);
      setPrivateRecoveryKeyDisplay(null);
      setNav((cur) => (cur === 'private' ? 'home' : cur));
      setSelectedBoardId((curId) => {
        if (!curId) return null;
        const found = state.boards.find((b) => b.id === curId);
        return found?.isPrivate ? null : curId;
      });
      setViewerItem((curItem) => {
        if (!curItem) return null;
        const inPrivateLoose = (state.privateLooseItems ?? []).some((x) => x.id === curItem.id);
        const inPrivateBoard = state.boards.some((b) => b.isPrivate && b.items.some((x) => x.id === curItem.id));
        return inPrivateLoose || inPrivateBoard ? null : curItem;
      });
      if (!silent) {
        showToast('ล็อกพื้นที่ส่วนตัวแล้ว');
      }
    },
    [state.boards, state.privateLooseItems, showToast]
  );

  const openPrivateSpace = useCallback(() => {
    setProfileMenuOpen(false);
    setMobileMenuOpen(false);
    if (!state.privatePasscodeHash) {
      setPrivateAutoLockDraft(privateAutoLockMinutes);
      setPrivatePassInput('');
      setPrivatePassConfirm('');
      setPrivatePassError(null);
      setShowPrivatePass(false);
      setPrivateModalMode('setup');
      return;
    }
    if (privateUnlocked) {
      privateLastActiveRef.current = Date.now();
      setNav('private');
      setQuickFilter('all');
      return;
    }
    setPrivatePassInput('');
    setPrivatePassError(null);
    setShowPrivatePass(false);
    setPrivateModalMode('unlock');
  }, [state.privatePasscodeHash, privateAutoLockMinutes, privateUnlocked]);

  const openPrivateUnlockInPlace = useCallback(() => {
    privateUnlockInPlaceRef.current = true;
    setPrivatePassInput('');
    setPrivatePassConfirm('');
    setPrivatePassError(null);
    setShowPrivatePass(false);
    if (!state.privatePasscodeHash) {
      setPrivateAutoLockDraft(privateAutoLockMinutes);
      setPrivateModalMode('setup');
      return;
    }
    setPrivateModalMode('unlock');
  }, [state.privatePasscodeHash, privateAutoLockMinutes]);

  const toggleBoardPrivate = useCallback(
    (boardId: string) => {
      const target = state.boards.find((b) => b.id === boardId);
      if (!target) return;
      setOpenMenuBoardId(null);

      if (!target.isPrivate && !state.privatePasscodeHash) {
        setPendingPrivateBoardId(boardId);
        setPrivateAutoLockDraft(privateAutoLockMinutes);
        setPrivatePassInput('');
        setPrivatePassConfirm('');
        setPrivatePassError(null);
        setShowPrivatePass(false);
        setPrivateModalMode('setup');
        return;
      }

      const nextPrivate = !target.isPrivate;
      updateState((prev) => ({
        ...prev,
        boards: prev.boards.map((b) =>
          b.id === boardId ? { ...b, isPrivate: nextPrivate || undefined, isArchived: nextPrivate ? false : b.isArchived } : b
        ),
      }));
      if (authUser?.id) {
        const uidForDrive = authUser.id;
        const folderIdToMove = target.driveFolderId;
        const fileIdsToMove = folderIdToMove
          ? []
          : target.items.flatMap((it) => getAllItemDriveFileIds(it));
        if (folderIdToMove || fileIdsToMove.length > 0) {
          void (async () => {
            const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
            if (!token) return;
            if (folderIdToMove) {
              await moveDriveFolderScope(folderIdToMove, token, uidForDrive, nextPrivate);
            } else {
              let resolvedId: string | undefined;
              for (const fid of fileIdsToMove) {
                const movedId = await moveDriveFileToSubfolder(
                  fid,
                  token,
                  uidForDrive,
                  target.title,
                  resolvedId,
                  nextPrivate
                );
                if (movedId && !resolvedId) resolvedId = movedId;
              }
              if (resolvedId) {
                updateState((prev) => ({
                  ...prev,
                  boards: prev.boards.map((b) =>
                    b.id === boardId && !b.driveFolderId ? { ...b, driveFolderId: resolvedId } : b
                  ),
                }));
              }
            }
            if (hasActiveVaultKey() && target.items.length > 0) {
              await syncPrivacyEncryptionInBackground(
                target.items.map((item) => ({
                  item,
                  folderName: target.title,
                  folderId: folderIdToMove,
                  targetIsPrivate: nextPrivate,
                })),
                uidForDrive
              );
            }
          })();
        }
      }
      if (nextPrivate && selectedBoardId === boardId && !privateUnlocked) {
        setSelectedBoardId(null);
      }
      showToast(nextPrivate ? `ย้าย "${target.title}" เข้าพื้นที่ส่วนตัวแล้ว` : `นำ "${target.title}" ออกจากพื้นที่ส่วนตัวแล้ว`);
    },
    [state.boards, state.privatePasscodeHash, privateAutoLockMinutes, selectedBoardId, privateUnlocked, authUser?.id, updateState, showToast]
  );

  const handlePrivateSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pass = privatePassInput.trim();
    if (pass.length < 4) {
      setPrivatePassError('กรุณาตั้งรหัสผ่านอย่างน้อย 4 ตัวอักษรหรือตัวเลข');
      return;
    }
    if (pass !== privatePassConfirm.trim()) {
      setPrivatePassError('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      return;
    }
    const hash = await hashPasscode(pass);
    const { bundle: vaultCryptoBundle, masterKey } = await createVaultCryptoBundle(pass);
    setActiveVaultKey(masterKey);
    const idsToMove = new Set<string>([
      ...(pendingPrivateBoardId ? [pendingPrivateBoardId] : []),
      ...pendingPrivateBoardIds,
    ]);
    const pendingItems = pendingPrivateItemMove;
    const pendingBoardsToVault = state.boards.filter((b) => idsToMove.has(b.id));
    const pendingDriveIdsToVault: string[] = [];
    if (pendingItems && pendingItems.itemIds.length > 0) {
      const itemSet = new Set(pendingItems.itemIds);
      if (pendingItems.sourceBoardId === LOOSE_BOARD_ID) {
        for (const it of looseItems) {
          if (itemSet.has(it.id)) pendingDriveIdsToVault.push(...getAllItemDriveFileIds(it));
        }
      } else {
        const srcBoard = state.boards.find((b) => b.id === pendingItems.sourceBoardId);
        if (srcBoard) {
          for (const it of srcBoard.items) {
            if (itemSet.has(it.id)) pendingDriveIdsToVault.push(...getAllItemDriveFileIds(it));
          }
        }
      }
    }
    updateState((prev) => {
      let nextBoards =
        idsToMove.size > 0
          ? prev.boards.map((b) => (idsToMove.has(b.id) ? { ...b, isPrivate: true, isArchived: false } : b))
          : prev.boards;
      let nextLoose = prev.looseItems ?? [];
      let nextPrivateLoose = prev.privateLooseItems ?? [];

      if (pendingItems && pendingItems.itemIds.length > 0) {
        const itemSet = new Set(pendingItems.itemIds);
        let moved: SavedItem[] = [];
        if (pendingItems.sourceBoardId === LOOSE_BOARD_ID) {
          moved = nextLoose
            .filter((it) => itemSet.has(it.id))
            .map((it) => ({ ...it, privateOriginBoardId: undefined }));
          nextLoose = nextLoose.filter((it) => !itemSet.has(it.id));
        } else {
          const src = nextBoards.find((b) => b.id === pendingItems.sourceBoardId);
          if (src) {
            moved = src.items
              .filter((it) => itemSet.has(it.id))
              .map((it) => ({ ...it, privateOriginBoardId: !src.isPrivate ? src.id : it.privateOriginBoardId }));
            nextBoards = nextBoards.map((b) =>
              b.id === src.id
                ? { ...b, updatedAt: 'อัปเดตเมื่อสักครู่', items: b.items.filter((it) => !itemSet.has(it.id)) }
                : b
            );
          }
        }
        if (moved.length > 0) {
          nextPrivateLoose = [...moved, ...nextPrivateLoose];
        }
      }

      return {
        ...prev,
        privatePasscodeHash: hash,
        privateVaultCrypto: vaultCryptoBundle,
        privateAutoLockMinutes: privateAutoLockDraft,
        boards: nextBoards,
        looseItems: nextLoose,
        privateLooseItems: nextPrivateLoose,
      };
    });
    if (authUser?.id && (pendingBoardsToVault.length > 0 || pendingDriveIdsToVault.length > 0)) {
      const uidForDrive = authUser.id;
      void (async () => {
        const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
        if (!token) return;
        const resolvedFolderMap = new Map<string, string>();
        for (const b of pendingBoardsToVault) {
          if (b.driveFolderId) {
            await moveDriveFolderScope(b.driveFolderId, token, uidForDrive, true);
          } else {
            const fileIds = b.items.flatMap((it) => getAllItemDriveFileIds(it));
            if (fileIds.length > 0) {
              let resolvedId: string | undefined;
              for (const fid of fileIds) {
                const movedId = await moveDriveFileToSubfolder(
                  fid,
                  token,
                  uidForDrive,
                  b.title,
                  resolvedId,
                  true
                );
                if (movedId && !resolvedId) resolvedId = movedId;
              }
              if (resolvedId) resolvedFolderMap.set(b.id, resolvedId);
            }
          }
        }
        for (const fid of pendingDriveIdsToVault) {
          await moveDriveFileToSubfolder(fid, token, uidForDrive, undefined, undefined, true);
        }
        if (resolvedFolderMap.size > 0) {
          updateState((prev) => ({
            ...prev,
            boards: prev.boards.map((b) =>
              resolvedFolderMap.has(b.id) ? { ...b, driveFolderId: resolvedFolderMap.get(b.id) } : b
            ),
          }));
        }
        if (hasActiveVaultKey()) {
          const encryptJobs: Array<{ item: SavedItem; folderName?: string; folderId?: string; targetIsPrivate: boolean }> = [];
          for (const b of pendingBoardsToVault) {
            for (const it of b.items) {
              encryptJobs.push({
                item: it,
                folderName: b.title,
                folderId: resolvedFolderMap.get(b.id) || b.driveFolderId,
                targetIsPrivate: true,
              });
            }
          }
          if (pendingItems && pendingItems.itemIds.length > 0) {
            const itemSet = new Set(pendingItems.itemIds);
            const srcItems =
              pendingItems.sourceBoardId === LOOSE_BOARD_ID
                ? looseItems
                : state.boards.find((b) => b.id === pendingItems.sourceBoardId)?.items ?? [];
            for (const it of srcItems) {
              if (itemSet.has(it.id)) encryptJobs.push({ item: it, targetIsPrivate: true });
            }
          }
          await syncPrivacyEncryptionInBackground(encryptJobs, uidForDrive);
        }
      })();
    }
    const keepInPlace = privateUnlockInPlaceRef.current && idsToMove.size === 0 && !(pendingItems && pendingItems.itemIds.length > 0);
    privateLastActiveRef.current = Date.now();
    setPrivateUnlocked(true);
    if (!keepInPlace) {
      setBoardSelectMode(false);
      setSelectedBoardIds([]);
      setSelectMode(false);
      setSelectedItemIds([]);
      setLooseSelectMode(false);
      setSelectedLooseItemIds([]);
      setSelectedBoardId(null);
      setNav('private');
      setQuickFilter('all');
    }
    closePrivateModal();
    showToast(
      keepInPlace
        ? 'ตั้งรหัสและปลดล็อกพื้นที่ส่วนตัวแล้ว — เลือกบอร์ดได้เลย'
        : idsToMove.size > 0
        ? `ตั้งรหัสและย้าย ${idsToMove.size} บอร์ดเข้าพื้นที่ส่วนตัวแล้ว`
        : pendingItems && pendingItems.itemIds.length > 0
        ? `ตั้งรหัสและย้าย ${pendingItems.itemIds.length} รายการเข้าพื้นที่ส่วนตัวแล้ว`
        : 'ตั้งรหัสและเปิดพื้นที่ส่วนตัวแล้ว'
    );
  };

  const handlePrivateUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pass = privatePassInput.trim();
    if (!pass) {
      setPrivatePassError('กรุณากรอกรหัสผ่าน');
      return;
    }
    let upgradedCrypto = false;
    let activeCryptoBundle = state.privateVaultCrypto;
    // Before creating a new encryption bundle, check Supabase once so we never create a second conflicting key
    if (!activeCryptoBundle && authUser?.id && supabase) {
      const remoteSnap = await pullCloudState(authUser.id);
      if (remoteSnap?.privateVaultCrypto) {
        activeCryptoBundle = remoteSnap.privateVaultCrypto;
        updateState((prev) => preserveVaultMetadata(prev, remoteSnap));
      }
    }
    if (activeCryptoBundle) {
      const masterKey = await unlockVaultWithPasscode(pass, activeCryptoBundle);
      if (!masterKey) {
        setPrivatePassError('รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่');
        return;
      }
      setActiveVaultKey(masterKey);
    } else {
      const hash = await hashPasscode(pass);
      if (hash !== state.privatePasscodeHash) {
        setPrivatePassError('รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่');
        return;
      }
      const { bundle, masterKey } = await createVaultCryptoBundle(pass);
      setActiveVaultKey(masterKey);
      upgradedCrypto = true;
      updateState((prev) => ({
        ...prev,
        privateVaultCrypto: bundle,
      }));
    }
    const keepInPlace = privateUnlockInPlaceRef.current;
    privateLastActiveRef.current = Date.now();
    setPrivateUnlocked(true);
    upgradeUnencryptedPrivateItemsInBackground(state, authUser?.id);
    if (!keepInPlace) {
      setNav('private');
      setQuickFilter('all');
    }
    closePrivateModal();
    if (upgradedCrypto) {
      showToast('ปลดล็อกและเปิดเข้ารหัส AES-256 สำหรับพื้นที่ส่วนตัวแล้ว');
    } else if (keepInPlace) {
      showToast('ปลดล็อกแล้ว — เลือกบอร์ดส่วนตัวได้เลย');
    }
  };

  const handlePrivateRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!state.privateVaultCrypto) {
      setPrivatePassError('ยังไม่มีคีย์สำรองสำหรับบัญชีนี้');
      return;
    }
    const recKey = privateRecoveryKeyInput.trim();
    if (!recKey) {
      setPrivatePassError('กรุณากรอกคีย์สำรอง (PNR-...)');
      return;
    }
    const nextPass = privatePassInput.trim();
    if (nextPass.length < 4) {
      setPrivatePassError('รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษรหรือตัวเลข');
      return;
    }
    if (nextPass !== privatePassConfirm.trim()) {
      setPrivatePassError('ยืนยันรหัสผ่านใหม่ไม่ตรงกัน');
      return;
    }
    const masterKey = await unlockVaultWithRecoveryKey(recKey, state.privateVaultCrypto);
    if (!masterKey) {
      setPrivatePassError('คีย์สำรองไม่ถูกต้อง กรุณาตรวจสอบตัวอักษรอีกครั้ง');
      return;
    }
    const nextHash = await hashPasscode(nextPass);
    const nextBundle = await rewrapVaultBundleWithNewPasscode(masterKey, nextPass, state.privateVaultCrypto);
    setActiveVaultKey(masterKey);
    updateState((prev) => ({
      ...prev,
      privatePasscodeHash: nextHash,
      privateVaultCrypto: nextBundle,
    }));
    const keepInPlace = privateUnlockInPlaceRef.current;
    privateLastActiveRef.current = Date.now();
    setPrivateUnlocked(true);
    upgradeUnencryptedPrivateItemsInBackground(state, authUser?.id);
    if (!keepInPlace) {
      setNav('private');
      setQuickFilter('all');
    }
    closePrivateModal();
    showToast('กู้คืนพื้นที่ส่วนตัวและตั้งรหัสผ่านใหม่เรียบร้อยแล้ว');
  };

  const handlePrivateSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const wantChangePass = Boolean(privateCurrentPassInput.trim() || privatePassInput.trim() || privatePassConfirm.trim());
    let nextHash = state.privatePasscodeHash;
    let nextVaultCrypto = state.privateVaultCrypto;

    if (wantChangePass) {
      const curPass = privateCurrentPassInput.trim();
      let verifiedMasterKey: CryptoKey | null = getActiveVaultKey();
      if (state.privateVaultCrypto) {
        verifiedMasterKey = await unlockVaultWithPasscode(curPass, state.privateVaultCrypto);
        if (!verifiedMasterKey) {
          setPrivatePassError('รหัสผ่านปัจจุบันไม่ถูกต้อง');
          return;
        }
      } else {
        const curHash = await hashPasscode(curPass);
        if (curHash !== state.privatePasscodeHash) {
          setPrivatePassError('รหัสผ่านปัจจุบันไม่ถูกต้อง');
          return;
        }
      }
      const nextPass = privatePassInput.trim();
      if (nextPass.length < 4) {
        setPrivatePassError('รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษรหรือตัวเลข');
        return;
      }
      if (nextPass !== privatePassConfirm.trim()) {
        setPrivatePassError('ยืนยันรหัสผ่านใหม่ไม่ตรงกัน');
        return;
      }
      nextHash = await hashPasscode(nextPass);
      if (verifiedMasterKey && state.privateVaultCrypto) {
        nextVaultCrypto = await rewrapVaultBundleWithNewPasscode(verifiedMasterKey, nextPass, state.privateVaultCrypto);
        setActiveVaultKey(verifiedMasterKey);
      } else {
        const created = await createVaultCryptoBundle(nextPass);
        nextVaultCrypto = created.bundle;
        setActiveVaultKey(created.masterKey);
      }
    }

    updateState((prev) => ({
      ...prev,
      privatePasscodeHash: nextHash,
      privateVaultCrypto: nextVaultCrypto,
      privateAutoLockMinutes: privateAutoLockDraft,
    }));
    privateLastActiveRef.current = Date.now();
    closePrivateModal();
    showToast(wantChangePass ? 'เปลี่ยนรหัสและบันทึกการตั้งค่าแล้ว' : 'บันทึกเวลาล็อกอัตโนมัติแล้ว');
  };

  // Load decrypted Recovery Key when viewing Private Vault Settings while unlocked
  useEffect(() => {
    if (privateModalMode !== 'settings' || !privateUnlocked || !state.privateVaultCrypto) {
      setPrivateRecoveryKeyDisplay(null);
      return;
    }
    const activeKey = getActiveVaultKey();
    if (!activeKey) return;
    let cancelled = false;
    void revealRecoveryKeyFromBundle(activeKey, state.privateVaultCrypto).then((keyStr) => {
      if (!cancelled) setPrivateRecoveryKeyDisplay(keyStr);
    });
    return () => {
      cancelled = true;
    };
  }, [privateModalMode, privateUnlocked, state.privateVaultCrypto]);

  // Auto-lock on inactivity or returning from background longer than configured timer
  useEffect(() => {
    if (!privateUnlocked) return;
    privateLastActiveRef.current = Date.now();

    const touchActivity = () => {
      privateLastActiveRef.current = Date.now();
    };

    const checkExpired = () => {
      if (privateAutoLockMinutes <= 0) return;
      const elapsedMs = Date.now() - privateLastActiveRef.current;
      if (elapsedMs >= privateAutoLockMinutes * 60 * 1000) {
        lockPrivateSpace(false);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkExpired();
      }
    };

    window.addEventListener('pointerdown', touchActivity, { passive: true });
    window.addEventListener('keydown', touchActivity, { passive: true });
    window.addEventListener('touchstart', touchActivity, { passive: true });
    window.addEventListener('scroll', touchActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    const timerId = window.setInterval(checkExpired, 15_000);

    return () => {
      window.removeEventListener('pointerdown', touchActivity);
      window.removeEventListener('keydown', touchActivity);
      window.removeEventListener('touchstart', touchActivity);
      window.removeEventListener('scroll', touchActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(timerId);
    };
  }, [privateUnlocked, privateAutoLockMinutes, lockPrivateSpace]);

  // Secret desktop shortcut: Ctrl + Shift + L
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        openPrivateSpace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openPrivateSpace]);

  // Lock automatically whenever the signed-in account changes or signs out
  useEffect(() => {
    clearActiveVaultKey();
    setPrivateUnlocked(false);
    setPrivateRecoveryKeyDisplay(null);
    setNav((cur) => (cur === 'private' ? 'home' : cur));
  }, [authUser?.id]);

  const handleCreateBoard = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newBoardTitle.trim();
    if (!title) return;

    const isPrivateBoard = newBoardIsPrivate || nav === 'private';
    const tasks = newBoardTasks
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => ({ id: uid('task'), text: t, done: false }));

    const newBoard: Board = {
      id: uid('board'),
      title,
      iconKey: newBoardIcon,
      color: newBoardColor || undefined,
      layout: newBoardLayout,
      updatedAt: 'อัปเดตเมื่อสักครู่',
      isPrivate: isPrivateBoard || undefined,
      items: [],
      checklist: tasks,
    };

    updateState((prev) => ({
      ...prev,
      boards: [newBoard, ...prev.boards],
      notifications: isPrivateBoard
        ? prev.notifications
        : [
            { id: uid('n'), text: `สร้างบอร์ดใหม่ "${title}" เรียบร้อย`, time: 'เมื่อสักครู่', read: false },
            ...prev.notifications.slice(0, 19),
          ],
    }));

    if (authUser?.id) {
      const uidForDrive = authUser.id;
      const createdBoardId = newBoard.id;
      const createdBoardColor = newBoard.color;
      void (async () => {
        try {
          const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
          if (!token) return;
          const folderId = await getOrCreatePinoraSubfolder(token, uidForDrive, title, undefined, isPrivateBoard);
          if (folderId) {
            if (createdBoardColor) {
              await setDriveFolderColor(folderId, createdBoardColor, token);
            }
            updateState((prev) => ({
              ...prev,
              boards: prev.boards.map((b) =>
                b.id === createdBoardId && !b.driveFolderId ? { ...b, driveFolderId: folderId } : b
              ),
            }));
          }
        } catch {
          // Ignore background Drive folder creation errors
        }
      })();
    }

    setNewBoardTitle('');
    setNewBoardColor('');
    setNewBoardTasks('');
    setNewBoardIsPrivate(false);
    setCreateBoardOpen(false);
    setNav(isPrivateBoard ? 'private' : 'home');
    setQuickFilter('all');
    showToast(isPrivateBoard ? `สร้างบอร์ดส่วนตัว "${title}" เรียบร้อย!` : `สร้างบอร์ด "${title}" เรียบร้อย!`);
  };

  const parseTags = (raw: string): string[] | undefined => {
    const tags = raw
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);
    return tags.length > 0 ? Array.from(new Set(tags)) : undefined;
  };

  const openItemViewer = useCallback((item: SavedItem, list: SavedItem[] = [], previewFile: File | null = null) => {
    setViewerPreviewFile(previewFile);
    setViewerList(list);
    setViewerItem(item);
  }, []);

  const closeItemViewer = useCallback(() => {
    setViewerItem(null);
    setViewerPreviewFile(null);
    setViewerList([]);
  }, []);

  const openEditItem = (boardId: string, item: SavedItem) => {
    setEditingItem({ boardId, item });
    setEditItemTitle(item.title);
    setEditItemTags((item.tags || []).join(', '));
    setEditItemUrlOrContent(item.type === 'note' ? item.content || '' : item.url || '');
    setEditItemTargetBoardId(boardId);
    setEditItemSectionId(item.sectionId || '');
  };

  const addBoardSection = (boardId: string, rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    const newSec: BoardSection = {
      id: uid('sec'),
      name: clean,
      createdAt: 'เมื่อสักครู่',
    };
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => {
        if (b.id !== boardId) return b;
        const existing = b.sections ?? [];
        if (existing.some((s) => s.name.toLowerCase() === clean.toLowerCase())) return b;
        return {
          ...b,
          updatedAt: 'อัปเดตเมื่อสักครู่',
          sections: [...existing, newSec],
        };
      }),
    }));
    setDetailSectionId(newSec.id);
    setNewSectionName('');
    setShowAddSectionInput(false);
    showToast(`สร้างหมวดย่อย "${clean}" แล้ว`);
  };

  const deleteBoardSection = (boardId: string, sectionId: string) => {
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => {
        if (b.id !== boardId) return b;
        return {
          ...b,
          updatedAt: 'อัปเดตเมื่อสักครู่',
          sections: (b.sections ?? []).filter((s) => s.id !== sectionId),
          items: b.items.map((it) =>
            it.sectionId === sectionId ? { ...it, sectionId: undefined } : it
          ),
        };
      }),
    }));
    if (detailSectionId === sectionId) setDetailSectionId('all');
    showToast('ลบหมวดย่อยแล้ว (รายการด้านในยังอยู่ครบ)');
  };

  const assignItemsToSection = (boardId: string, itemIds: string[], sectionId?: string) => {
    if (itemIds.length === 0) return;
    const idSet = new Set(itemIds);
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id !== boardId
          ? b
          : {
              ...b,
              updatedAt: 'อัปเดตเมื่อสักครู่',
              items: b.items.map((it) =>
                idSet.has(it.id) ? { ...it, sectionId: sectionId || undefined } : it
              ),
            }
      ),
    }));
    showToast(
      sectionId
        ? `จัด ${itemIds.length} รายการเข้าหมวดย่อยแล้ว`
        : `นำ ${itemIds.length} รายการออกจากหมวดย่อยแล้ว`
    );
  };

  const handleSaveEditedItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const { boardId: fromBoardId, item } = editingItem;
    const toBoardId = editItemTargetBoardId || fromBoardId;
    const fromBoardObj =
      fromBoardId === LOOSE_BOARD_ID || fromBoardId === PRIVATE_LOOSE_BOARD_ID
        ? undefined
        : state.boards.find((b) => b.id === fromBoardId);
    const toBoardObj =
      toBoardId === LOOSE_BOARD_ID || toBoardId === PRIVATE_LOOSE_BOARD_ID
        ? undefined
        : state.boards.find((b) => b.id === toBoardId);
    const movingToPrivate = toBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(toBoardObj?.isPrivate);
    const nextPrivateOrigin =
      fromBoardId === toBoardId
        ? item.privateOriginBoardId
        : movingToPrivate
        ? fromBoardObj && !fromBoardObj.isPrivate
          ? fromBoardId
          : fromBoardId === LOOSE_BOARD_ID
          ? undefined
          : item.privateOriginBoardId
        : undefined;
    const validTargetSectionId =
      toBoardObj &&
      editItemSectionId &&
      (toBoardObj.sections ?? []).some((s) => s.id === editItemSectionId)
        ? editItemSectionId
        : undefined;
    const updatedItem: SavedItem = {
      ...item,
      title: editItemTitle.trim() || item.title,
      tags: parseTags(editItemTags),
      url: item.type === 'link' || item.type === 'video' ? editItemUrlOrContent.trim() || item.url : item.url,
      content: item.type === 'note' ? editItemUrlOrContent : item.content,
      privateOriginBoardId: nextPrivateOrigin,
      sectionId: validTargetSectionId,
    };

    updateState((prev) => {
      let nextLoose = prev.looseItems ?? [];
      let nextPrivateLoose = prev.privateLooseItems ?? [];
      let nextBoards = prev.boards;

      if (fromBoardId === toBoardId) {
        if (fromBoardId === LOOSE_BOARD_ID) {
          nextLoose = nextLoose.map((it) => (it.id === item.id ? updatedItem : it));
        } else if (fromBoardId === PRIVATE_LOOSE_BOARD_ID) {
          nextPrivateLoose = nextPrivateLoose.map((it) => (it.id === item.id ? updatedItem : it));
        } else {
          nextBoards = nextBoards.map((b) =>
            b.id === fromBoardId
              ? { ...b, updatedAt: 'อัปเดตเมื่อสักครู่', items: b.items.map((it) => (it.id === item.id ? updatedItem : it)) }
              : b
          );
        }
        return { ...prev, looseItems: nextLoose, privateLooseItems: nextPrivateLoose, boards: nextBoards };
      }

      if (fromBoardId === LOOSE_BOARD_ID) {
        nextLoose = nextLoose.filter((it) => it.id !== item.id);
      } else if (fromBoardId === PRIVATE_LOOSE_BOARD_ID) {
        nextPrivateLoose = nextPrivateLoose.filter((it) => it.id !== item.id);
      } else {
        nextBoards = nextBoards.map((b) => {
          if (b.id !== fromBoardId) return b;
          const remaining = b.items.filter((it) => it.id !== item.id);
          const nextCover =
            remaining.length === 0
              ? undefined
              : b.coverImage && item.thumbnail && b.coverImage === item.thumbnail
              ? remaining.find((it) => it.thumbnail)?.thumbnail
              : b.coverImage;
          return { ...b, updatedAt: 'อัปเดตเมื่อสักครู่', items: remaining, coverImage: nextCover };
        });
      }

      if (toBoardId === LOOSE_BOARD_ID) {
        nextLoose = [updatedItem, ...nextLoose];
      } else if (toBoardId === PRIVATE_LOOSE_BOARD_ID) {
        nextPrivateLoose = [updatedItem, ...nextPrivateLoose];
      } else {
        nextBoards = nextBoards.map((b) =>
          b.id === toBoardId
            ? {
                ...b,
                updatedAt: 'อัปเดตเมื่อสักครู่',
                items: [updatedItem, ...b.items],
                coverImage: !b.coverImage && updatedItem.thumbnail ? updatedItem.thumbnail : b.coverImage,
              }
            : b
        );
      }

      return { ...prev, looseItems: nextLoose, privateLooseItems: nextPrivateLoose, boards: nextBoards };
    });

    const itemDriveIdsToMove = item.driveFolderId ? [item.driveFolderId] : getAllItemDriveFileIds(item);
    const shouldRenameItemFolder = Boolean(item.driveFolderId && updatedItem.title.trim() && updatedItem.title !== item.title);
    if (((fromBoardId !== toBoardId && itemDriveIdsToMove.length > 0) || shouldRenameItemFolder) && authUser?.id) {
      const uidForDrive = authUser.id;
      const destBoard =
        toBoardId === LOOSE_BOARD_ID || toBoardId === PRIVATE_LOOSE_BOARD_ID
          ? undefined
          : state.boards.find((b) => b.id === toBoardId);
      const targetFolderName = destBoard ? destBoard.title : undefined;
      const targetIsPrivate = toBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(destBoard?.isPrivate);
      void (async () => {
        const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
        if (!token) return;
        if (shouldRenameItemFolder && item.driveFolderId) {
          await renameDriveFolder(item.driveFolderId, updatedItem.title, token);
        }
        if (fromBoardId !== toBoardId && itemDriveIdsToMove.length > 0) {
          let resolvedFolderId = destBoard?.driveFolderId;
          let packedItemFolderId: string | undefined;
          if (!item.driveFolderId && itemDriveIdsToMove.length > 1) {
            const destParentId = targetFolderName
              ? await getOrCreatePinoraSubfolder(token, uidForDrive, targetFolderName, resolvedFolderId, targetIsPrivate)
              : targetIsPrivate
              ? await getOrCreatePinoraVaultFolder(token, uidForDrive)
              : await getOrCreatePinoraFolder(token, uidForDrive);
            if (targetFolderName && destParentId && !resolvedFolderId) resolvedFolderId = destParentId;
            const itemSubId = await getOrCreateChildFolder(token, destParentId, updatedItem.title || 'อัลบั้ม');
            if (itemSubId) {
              for (const fid of itemDriveIdsToMove) {
                await moveDriveItemToParent(fid, itemSubId, token);
              }
              packedItemFolderId = itemSubId;
            }
          }
          if (!packedItemFolderId) {
            for (const fid of itemDriveIdsToMove) {
              const movedFolderId = await moveDriveFileToSubfolder(
                fid,
                token,
                uidForDrive,
                targetFolderName,
                resolvedFolderId,
                targetIsPrivate
              );
              if (movedFolderId && !resolvedFolderId) resolvedFolderId = movedFolderId;
            }
          }
          if ((resolvedFolderId && destBoard && !destBoard.driveFolderId) || packedItemFolderId) {
            const applyPacked = (it: SavedItem) =>
              packedItemFolderId && it.id === item.id ? { ...it, driveFolderId: packedItemFolderId } : it;
            updateState((prev) => ({
              ...prev,
              looseItems: (prev.looseItems ?? []).map(applyPacked),
              privateLooseItems: (prev.privateLooseItems ?? []).map(applyPacked),
              boards: prev.boards.map((b) => ({
                ...b,
                driveFolderId:
                  resolvedFolderId && destBoard && b.id === destBoard.id && !b.driveFolderId
                    ? resolvedFolderId
                    : b.driveFolderId,
                items: packedItemFolderId ? b.items.map(applyPacked) : b.items,
              })),
            }));
          }
        }
      })();
    }

    if (viewerItem?.id === item.id) {
      setViewerItem(updatedItem);
    }
    setEditingItem(null);
    showToast(
      fromBoardId !== toBoardId
        ? toBoardId === LOOSE_BOARD_ID
          ? 'ย้ายรายการออกมาวางที่หน้าหลัก (นอกบอร์ด) แล้ว'
          : toBoardId === PRIVATE_LOOSE_BOARD_ID
          ? 'ย้ายรายการไปที่พื้นที่ส่วนตัว (นอกบอร์ด) แล้ว'
          : 'แก้ไขและย้ายบอร์ดเรียบร้อย!'
        : 'บันทึกการแก้ไขรายการแล้ว'
    );
  };

  const updateBoardColor = (boardId: string, color?: string) => {
    const targetBoard = state.boards.find((b) => b.id === boardId);
    const nextColor = color || undefined;
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id !== boardId ? b : { ...b, color: nextColor, updatedAt: 'อัปเดตเมื่อสักครู่' }
      ),
    }));
    if (targetBoard && authUser?.id) {
      const uidForDrive = authUser.id;
      void (async () => {
        const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
        if (!token) return;
        const folderId =
          targetBoard.driveFolderId ||
          (await getOrCreatePinoraSubfolder(token, uidForDrive, targetBoard.title, undefined, Boolean(targetBoard.isPrivate)));
        if (folderId) {
          if (!targetBoard.driveFolderId) {
            updateState((prev) => ({
              ...prev,
              boards: prev.boards.map((b) =>
                b.id === boardId && !b.driveFolderId ? { ...b, driveFolderId: folderId } : b
              ),
            }));
          }
          await setDriveFolderColor(folderId, nextColor, token);
        }
      })();
    }
    setOpenMenuBoardId(null);
    showToast(color ? 'เปลี่ยนสีบอร์ดเรียบร้อย' : 'รีเซ็ตสีบอร์ดเป็นค่าเริ่มต้นแล้ว');
  };

  const openEditBoard = (board: Board) => {
    setEditingBoard(board);
    setEditBoardTitle(board.title);
    setEditBoardIcon(board.iconKey);
    setEditBoardColor(board.color || '');
    setEditBoardLayout(board.layout);
    setOpenMenuBoardId(null);
  };

  const handleSaveEditedBoard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBoard) return;
    const cleanTitle = editBoardTitle.trim();
    if (!cleanTitle) return;
    const nextColor = editBoardColor || undefined;
    const renamedBoard = cleanTitle !== editingBoard.title;
    const colorChanged = nextColor !== editingBoard.color;
    const editedBoardId = editingBoard.id;
    const existingFolderId = editingBoard.driveFolderId;
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        b.id !== editedBoardId
          ? b
          : {
              ...b,
              title: cleanTitle,
              iconKey: editBoardIcon,
              color: nextColor,
              layout: editBoardLayout,
              updatedAt: 'อัปเดตเมื่อสักครู่',
            }
      ),
    }));
    if ((renamedBoard || colorChanged) && authUser?.id) {
      const uidForDrive = authUser.id;
      void (async () => {
        const token = getDriveToken(uidForDrive) || (await refreshDriveTokenFromServer(uidForDrive));
        if (!token) return;
        let folderId = existingFolderId;
        if (!folderId) {
          folderId = await getOrCreatePinoraSubfolder(token, uidForDrive, cleanTitle, undefined, Boolean(editingBoard.isPrivate));
          if (folderId) {
            updateState((prev) => ({
              ...prev,
              boards: prev.boards.map((b) =>
                b.id === editedBoardId && !b.driveFolderId ? { ...b, driveFolderId: folderId } : b
              ),
            }));
          }
        } else if (renamedBoard) {
          await renameDriveFolder(folderId, cleanTitle, token);
        }
        if (folderId && colorChanged) {
          await setDriveFolderColor(folderId, nextColor, token);
        }
      })();
    }
    setEditingBoard(null);
    showToast('บันทึกการแก้ไขบอร์ดเรียบร้อย');
  };

  const openUniversalSave = (prefillBoardId?: string) => {
    const target =
      prefillBoardId || (nav === 'private' && privateUnlocked ? PRIVATE_LOOSE_BOARD_ID : LOOSE_BOARD_ID);
    setSaveTargetBoardId(target);
    setSaveTargetSectionId(
      prefillBoardId &&
        prefillBoardId === selectedBoardId &&
        detailSectionId !== 'all' &&
        detailSectionId !== '__unsectioned__'
        ? detailSectionId
        : ''
    );
    setInlineNewBoardName('');
    setSaveType('link');
    setSaveTitle('');
    setSaveDescription('');
    setSaveTagsInput('');
    setSaveUrlOrContent('');
    setSaveThumbnail('');
    setSaveFileSizeMB(undefined);
    setLinkPreview(null);
    setLinkPreviewLoading(false);
    setLinkPreviewImgError(false);
    setSaveMultiMediaMode('bundle');
    userEditedTitleRef.current = false;
    userEditedDescriptionRef.current = false;
    lastPreviewUrlRef.current = '';
    setQueuedFiles([]);
    setUploadProgress(null);
    setModalDragging(false);
    setUniversalSaveOpen(true);
  };

  const runLinkPreviewLookup = useCallback(async (urlToFetch: string, forceRefresh = false) => {
    const reqId = ++linkPreviewReqIdRef.current;
    setLinkPreviewLoading(true);
    setLinkPreviewImgError(false);
    try {
      const result = await fetchLinkPreview(urlToFetch, { forceRefresh });
      if (reqId !== linkPreviewReqIdRef.current) return;
      setLinkPreview(result);
      if (!userEditedTitleRef.current) {
        setSaveTitle(result.title || '');
      }
      if (!userEditedDescriptionRef.current) {
        setSaveDescription(result.description || '');
      }
      setSaveThumbnail(result.image || '');
      if (result.mediaType === 'video' || result.mediaType === 'image' || result.mediaType === 'link') {
        setSaveType(result.mediaType);
      }
    } finally {
      if (reqId === linkPreviewReqIdRef.current) {
        setLinkPreviewLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!universalSaveOpen || queuedFiles.length > 0 || saveType === 'note') {
      return;
    }
    const extracted = extractFirstUrl(saveUrlOrContent);
    if (!extracted) {
      linkPreviewReqIdRef.current += 1;
      lastPreviewUrlRef.current = '';
      setLinkPreview(null);
      setLinkPreviewLoading(false);
      return;
    }
    if (extracted !== lastPreviewUrlRef.current) {
      lastPreviewUrlRef.current = extracted;
      userEditedTitleRef.current = false;
      userEditedDescriptionRef.current = false;
      setSaveTitle('');
      setSaveDescription('');
      setSaveThumbnail('');
      setSaveMultiMediaMode('bundle');
      setLinkPreview(null);
    }
    const timer = window.setTimeout(() => {
      void runLinkPreviewLookup(extracted);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [universalSaveOpen, queuedFiles.length, saveType, saveUrlOrContent, runLinkPreviewLookup]);

  const appendItemsToBoard = (
    itemsToAdd: SavedItem[],
    targetBoardId: string,
    customNewBoardName?: string,
    driveFolderId?: string
  ) => {
    if (itemsToAdd.length === 0) return;
    const firstThumb = itemsToAdd.find((it) => it.thumbnail)?.thumbnail;
    const notifLabel =
      itemsToAdd.length === 1
        ? `บันทึก "${itemsToAdd[0].title}" เรียบร้อย`
        : `บันทึก ${itemsToAdd.length} ไฟล์เรียบร้อย`;

    if (targetBoardId === PRIVATE_LOOSE_BOARD_ID) {
      updateState((prev) => ({
        ...prev,
        privateLooseItems: [...itemsToAdd, ...(prev.privateLooseItems ?? [])],
      }));
      return;
    }

    if (targetBoardId === LOOSE_BOARD_ID) {
      updateState((prev) => ({
        ...prev,
        looseItems: [...itemsToAdd, ...(prev.looseItems ?? [])],
        notifications: [
          { id: uid('n'), text: `${notifLabel} (หน้าหลัก นอกบอร์ด)`, time: 'เมื่อสักครู่', read: false },
          ...prev.notifications.slice(0, 19),
        ],
      }));
      return;
    }

    const isCreatingNew =
      targetBoardId === '__new__' ||
      targetBoardId === '__auto__' ||
      !targetBoardId ||
      !state.boards.some((b) => b.id === targetBoardId);

    if (isCreatingNew) {
      const isPrivateNew = nav === 'private' && privateUnlocked;
      const boardTitle =
        targetBoardId === '__new__' && customNewBoardName?.trim()
          ? customNewBoardName.trim()
          : 'กล่องเก็บด่วน';
      const quickBoard: Board = {
        id: uid('board'),
        title: boardTitle,
        iconKey: targetBoardId === '__new__' ? 'folder' : 'bulb',
        layout: 'cover-simple',
        updatedAt: 'อัปเดตเมื่อสักครู่',
        coverImage: firstThumb,
        isPrivate: isPrivateNew || undefined,
        driveFolderId,
        items: itemsToAdd,
        checklist: [],
      };
      updateState((prev) => ({
        ...prev,
        boards: [quickBoard, ...prev.boards],
        notifications: isPrivateNew
          ? prev.notifications
          : [
              { id: uid('n'), text: `${notifLabel} (${boardTitle})`, time: 'เมื่อสักครู่', read: false },
              ...prev.notifications.slice(0, 19),
            ],
      }));
    } else {
      const targetBoardObj = state.boards.find((b) => b.id === targetBoardId);
      const isPrivateTarget = Boolean(targetBoardObj?.isPrivate);
      updateState((prev) => ({
        ...prev,
        boards: prev.boards.map((b) =>
          b.id !== targetBoardId
            ? b
            : {
                ...b,
                updatedAt: 'อัปเดตเมื่อสักครู่',
                driveFolderId: driveFolderId || b.driveFolderId,
                items: [...itemsToAdd, ...b.items],
                coverImage: firstThumb && !b.coverImage ? firstThumb : b.coverImage,
              }
        ),
        notifications: isPrivateTarget
          ? prev.notifications
          : [
              { id: uid('n'), text: notifLabel, time: 'เมื่อสักครู่', read: false },
              ...prev.notifications.slice(0, 19),
            ],
      }));
    }
  };

  const handleUniversalSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingUniversalRef.current || uploadProgress?.active) return;
    isSavingUniversalRef.current = true;
    setIsSavingUniversal(true);
    try {
      await runUniversalSaveSubmit(e);
    } finally {
      isSavingUniversalRef.current = false;
      setIsSavingUniversal(false);
    }
  };

  const runUniversalSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadProgress?.active) return;

    const tags = parseTags(saveTagsInput);

    if (queuedFiles.length > 0) {
      const capMB = state.driveCapMB && state.driveCapMB > 0 ? state.driveCapMB : 0;
      const batchTotalMB = queuedFiles.reduce(
        (acc, q) => acc + (q.convertedUrl ? 0 : q.sizeMB),
        0
      );
      if (capMB > 0 && driveConnected && heroStats.driveUsedMB + batchTotalMB > capMB) {
        const remainMB = Math.max(0, capMB - heroStats.driveUsedMB);
        showToast(
          `เกินเพดานที่ตั้งไว้ (${formatStorageMB(capMB)}) เหลืออีก ${formatStorageMB(remainMB)} — ปรับเพดานได้ในหน้าสถานะบัญชี Google`
        );
        return;
      }

      const total = queuedFiles.length;
      const batchSnapshot = [...queuedFiles];
      const snapshotTargetBoardId = saveTargetBoardId;
      const snapshotNewBoardName = inlineNewBoardName.trim();
      const snapshotSaveTitle = saveTitle.trim();
      const snapshotUserId = authUser?.id;

      const existingTargetBoard =
        snapshotTargetBoardId !== LOOSE_BOARD_ID &&
        snapshotTargetBoardId !== PRIVATE_LOOSE_BOARD_ID &&
        snapshotTargetBoardId !== '__new__' &&
        snapshotTargetBoardId !== '__auto__'
          ? state.boards.find((b) => b.id === snapshotTargetBoardId)
          : undefined;

      const targetSectionObj =
        existingTargetBoard && saveTargetSectionId
          ? (existingTargetBoard.sections ?? []).find((s) => s.id === saveTargetSectionId)
          : undefined;

      const targetDriveFolderName =
        snapshotTargetBoardId === LOOSE_BOARD_ID || snapshotTargetBoardId === PRIVATE_LOOSE_BOARD_ID
          ? undefined
          : existingTargetBoard
          ? existingTargetBoard.title
          : snapshotTargetBoardId === '__new__' && snapshotNewBoardName
          ? snapshotNewBoardName
          : 'กล่องเก็บด่วน';
      const targetDriveIsPrivate =
        snapshotTargetBoardId === PRIVATE_LOOSE_BOARD_ID ||
        Boolean(existingTargetBoard?.isPrivate) ||
        (snapshotTargetBoardId === '__new__' && nav === 'private' && privateUnlocked);

      const hasRealFilesToUpload = batchSnapshot.some((q) => !q.convertedUrl);
      const willSyncCloud = Boolean(hasRealFilesToUpload && snapshotUserId && (driveConnected || supabase));
      const newBoardIdIfCreating =
        snapshotTargetBoardId === '__new__' ||
        snapshotTargetBoardId === '__auto__' ||
        !snapshotTargetBoardId ||
        (snapshotTargetBoardId !== LOOSE_BOARD_ID &&
          snapshotTargetBoardId !== PRIVATE_LOOSE_BOARD_ID &&
          !existingTargetBoard)
          ? uid('board')
          : undefined;

      // 1. Save real files locally to IndexedDB immediately so playback is 0ms & offline-ready!
      // Shortcut files (.lnk / .url) with extracted URLs are saved directly as link cards.
      const createdItems: SavedItem[] = [];
      const jobs: { itemId: string; q: (typeof batchSnapshot)[number] }[] = [];
      for (let i = 0; i < total; i++) {
        const q = batchSnapshot[i];
        const itemId = uid('item');
        const finalTitle =
          total === 1 && snapshotSaveTitle ? snapshotSaveTitle : q.title || q.file.name;
        if (q.convertedUrl) {
          let hostLabel = 'ลิงก์เว็บ';
          try {
            hostLabel = new URL(q.convertedUrl).hostname.replace(/^www\./, '');
          } catch {
            // Keep default label
          }
          createdItems.push({
            id: itemId,
            type: 'link',
            title: finalTitle,
            url: q.convertedUrl,
            subtitle: hostLabel,
            tags,
            sectionId: targetSectionObj?.id,
            createdAt: 'เมื่อสักครู่',
          });
          continue;
        }
        await saveLocalBlob(itemId, q.file);
        createdItems.push({
          id: itemId,
          type: q.type,
          title: finalTitle,
          subtitle: `${q.sizeMB.toFixed(2)} MB${q.duration ? ` • ${q.duration}` : ''}`,
          thumbnail: q.thumbnail || undefined,
          tags,
          fileSizeMB: q.sizeMB,
          duration: q.duration,
          mimeType: q.file.type || undefined,
          fileName: q.file.name,
          localMediaId: itemId,
          sectionId: targetSectionObj?.id,
          uploadStatus: willSyncCloud ? 'uploading' : undefined,
          localOnlyReason: willSyncCloud ? undefined : 'เก็บในเครื่อง (ยังไม่ได้ล็อกอิน)',
          createdAt: 'เมื่อสักครู่',
        });
        jobs.push({ itemId, q });
      }

      // 2. Append items to board immediately and close modal — user can continue working right away!
      if (newBoardIdIfCreating) {
        const firstThumb = createdItems.find((it) => it.thumbnail)?.thumbnail;
        const isPrivateNew = nav === 'private' && privateUnlocked;
        const boardTitle =
          snapshotTargetBoardId === '__new__' && snapshotNewBoardName
            ? snapshotNewBoardName
            : 'กล่องเก็บด่วน';
        const quickBoard: Board = {
          id: newBoardIdIfCreating,
          title: boardTitle,
          iconKey: snapshotTargetBoardId === '__new__' ? 'folder' : 'bulb',
          layout: 'cover-simple',
          updatedAt: 'อัปเดตเมื่อสักครู่',
          coverImage: firstThumb,
          isPrivate: isPrivateNew || undefined,
          items: createdItems,
          checklist: [],
        };
        updateState((prev) => ({
          ...prev,
          boards: [quickBoard, ...prev.boards],
          notifications: isPrivateNew
            ? prev.notifications
            : [
                {
                  id: uid('n'),
                  text: `บันทึก ${createdItems.length} ไฟล์เรียบร้อย (${boardTitle})`,
                  time: 'เมื่อสักครู่',
                  read: false,
                },
                ...prev.notifications.slice(0, 19),
              ],
        }));
      } else {
        appendItemsToBoard(
          createdItems,
          snapshotTargetBoardId,
          snapshotNewBoardName,
          snapshotTargetBoardId === LOOSE_BOARD_ID ? undefined : existingTargetBoard?.driveFolderId
        );
      }

      const actualBoardId = newBoardIdIfCreating || snapshotTargetBoardId;
      setUploadProgress(null);
      setQueuedFiles([]);
      setInlineNewBoardName('');
      setSaveTagsInput('');
      setSaveTargetSectionId('');
      setUniversalSaveOpen(false);

      if (jobs.length === 0) {
        showToast(`บันทึก ${createdItems.length} ลิงก์เข้าบอร์ดเรียบร้อย`);
        return;
      }

      if (!willSyncCloud || !snapshotUserId) {
        showToast(
          `บันทึก ${createdItems.length} ไฟล์เรียบร้อย (เก็บในเครื่อง — เชื่อมต่อ Google Drive เพื่อซิงค์ข้ามเครื่อง)`
        );
        return;
      }

      showToast(
        `บันทึก ${createdItems.length} ไฟล์เข้าบอร์ดแล้ว — กำลังอัปโหลดขึ้น Google Drive เบื้องหลัง`
      );

      // 3. Background Parallel Upload (up to 2 files concurrently + 8 MB chunked resumable!)
      void (async () => {
        const totalBytes = jobs.reduce((sum, j) => sum + Math.max(1, j.q.file.size), 0);
        const totalMBAll = +(totalBytes / (1024 * 1024)).toFixed(1);
        const loadedByIdx = new Array<number>(jobs.length).fill(0);
        let doneCount = 0;
        let gdriveCount = 0;
        let resolvedBoardFolderId = existingTargetBoard?.driveFolderId;
        let resolvedSectionFolderId = targetSectionObj?.driveFolderId;

        setBgUploadState({
          active: true,
          total: jobs.length,
          done: 0,
          pct: 2,
          loadedMB: 0,
          totalMB: totalMBAll,
          label:
            jobs.length > 1
              ? `กำลังอัปโหลดพร้อมกัน (${jobs.length} ไฟล์)...`
              : jobs[0].q.file.name,
        });

        // Pre-resolve board folder & optional section subfolder once before parallel workers start
        const driveToken = getDriveToken(snapshotUserId);
        if (driveToken && targetDriveFolderName) {
          try {
            resolvedBoardFolderId = await getOrCreatePinoraSubfolder(
              driveToken,
              snapshotUserId,
              targetDriveFolderName,
              resolvedBoardFolderId,
              targetDriveIsPrivate
            );
            if (resolvedBoardFolderId && targetSectionObj) {
              resolvedSectionFolderId = await getOrCreateChildFolder(
                driveToken,
                resolvedBoardFolderId,
                targetSectionObj.name,
                resolvedSectionFolderId
              );
            }
          } catch {
            // Let uploadMediaFile handle auth/fallback gracefully
          }
        }

        const updateUploadedItemInState = (
          itemId: string,
          patch: Partial<SavedItem>,
          boardFolderId?: string,
          secFolderId?: string
        ) => {
          updateState((prev) => {
            if (actualBoardId === LOOSE_BOARD_ID) {
              return {
                ...prev,
                looseItems: (prev.looseItems ?? []).map((it) =>
                  it.id === itemId ? { ...it, ...patch } : it
                ),
              };
            }
            if (actualBoardId === PRIVATE_LOOSE_BOARD_ID) {
              return {
                ...prev,
                privateLooseItems: (prev.privateLooseItems ?? []).map((it) =>
                  it.id === itemId ? { ...it, ...patch } : it
                ),
              };
            }
            return {
              ...prev,
              boards: prev.boards.map((b) => {
                if (b.id !== actualBoardId) return b;
                const nextSections =
                  secFolderId && targetSectionObj
                    ? (b.sections ?? []).map((s) =>
                        s.id === targetSectionObj.id && !s.driveFolderId
                          ? { ...s, driveFolderId: secFolderId }
                          : s
                      )
                    : b.sections;
                return {
                  ...b,
                  driveFolderId: boardFolderId || b.driveFolderId,
                  sections: nextSections,
                  items: b.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
                };
              }),
            };
          });
        };

        const CONCURRENCY = Math.min(2, jobs.length);
        let cursor = 0;

        const runWorker = async () => {
          while (cursor < jobs.length) {
            const idx = cursor++;
            const { itemId, q } = jobs[idx];
            const res = await uploadMediaFile(
              q.file,
              itemId,
              snapshotUserId,
              (pct) => {
                loadedByIdx[idx] = Math.round((pct / 100) * q.file.size);
                const sumLoaded = loadedByIdx.reduce((a, b) => a + b, 0);
                const overallPct = Math.min(99, Math.round((sumLoaded / totalBytes) * 100));
                const loadedMBAll = +(sumLoaded / (1024 * 1024)).toFixed(1);
                setBgUploadState({
                  active: true,
                  total: jobs.length,
                  done: doneCount,
                  pct: Math.max(2, overallPct),
                  loadedMB: loadedMBAll,
                  totalMB: totalMBAll,
                  label:
                    jobs.length > 1
                      ? `อัปโหลดขนาน (${doneCount}/${jobs.length} เสร็จ)`
                      : q.file.name,
                });
              },
              {
                folderName: targetDriveFolderName,
                folderId: resolvedBoardFolderId,
                isPrivate: targetDriveIsPrivate,
                explicitParentFolderId: resolvedSectionFolderId,
              }
            );

            loadedByIdx[idx] = q.file.size;
            doneCount += 1;
            if (res.driveFolderId && !resolvedBoardFolderId && !resolvedSectionFolderId) {
              resolvedBoardFolderId = res.driveFolderId;
            }
            if (res.provider === 'gdrive') {
              gdriveCount += 1;
              if (res.driveFileId && !res.isEncrypted && !q.thumbnail) {
                const uploadedFileId = res.driveFileId;
                const scheduleThumbFetch = (delayMs: number) => {
                  window.setTimeout(() => {
                    void resolveFreshDriveThumbnail(uploadedFileId, snapshotUserId).then(
                      (thumbRes) => {
                        if (thumbRes?.remoteUrl) {
                          updateUploadedItemInState(itemId, { thumbnail: thumbRes.remoteUrl });
                        }
                      }
                    );
                  }, delayMs);
                };
                scheduleThumbFetch(2500);
                scheduleThumbFetch(6000);
              }
            }

            updateUploadedItemInState(
              itemId,
              {
                driveFileId: res.driveFileId,
                storagePath: res.storagePath,
                localOnlyReason: res.localOnlyReason,
                isEncrypted: res.isEncrypted,
                uploadStatus: res.cloudUploaded ? undefined : 'error',
              },
              resolvedBoardFolderId,
              resolvedSectionFolderId
            );

            const sumLoaded = loadedByIdx.reduce((a, b) => a + b, 0);
            setBgUploadState({
              active: true,
              total: jobs.length,
              done: doneCount,
              pct: Math.min(100, Math.round((sumLoaded / totalBytes) * 100)),
              loadedMB: +(sumLoaded / (1024 * 1024)).toFixed(1),
              totalMB: totalMBAll,
              label:
                doneCount === jobs.length
                  ? 'อัปโหลดเสร็จสมบูรณ์!'
                  : `อัปโหลดขนาน (${doneCount}/${jobs.length} เสร็จ)`,
            });
          }
        };

        await Promise.all(Array.from({ length: CONCURRENCY }, () => runWorker()));

        setBgUploadState(null);
        if (gdriveCount > 0) {
          void refreshDriveStatus(snapshotUserId);
        }
        showToast(
          gdriveCount === jobs.length
            ? `อัปโหลด ${jobs.length} ไฟล์ขึ้น Google Drive เรียบร้อย! (เปิดดูได้ทุกเครื่อง)`
            : `ซิงค์เสร็จ ${gdriveCount}/${jobs.length} ไฟล์ (ไฟล์ที่เหลือเก็บไว้ในเครื่องแล้ว)`
        );
      })();
      return;
    }

    const rawContent = saveUrlOrContent.trim();
    if (!rawContent && !saveTitle.trim()) return;
    const extractedUrl = saveType !== 'note' ? extractFirstUrl(rawContent) : null;

    let resolvedPreview = linkPreview;
    if (extractedUrl && (!resolvedPreview || resolvedPreview.url !== extractedUrl)) {
      try {
        setLinkPreviewLoading(true);
        resolvedPreview = await fetchLinkPreview(extractedUrl);
      } catch {
        // Proceed with fallback metadata
      } finally {
        setLinkPreviewLoading(false);
      }
    }

    const finalType: ItemType =
      saveType === 'note' || saveType === 'file'
        ? saveType
        : resolvedPreview?.mediaType === 'video' || resolvedPreview?.mediaType === 'image' || resolvedPreview?.mediaType === 'link'
        ? resolvedPreview.mediaType
        : saveType;
    const title =
      saveTitle.trim() ||
      resolvedPreview?.title ||
      (rawContent ? rawContent.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48) : 'รายการใหม่');
    const ytThumb = extractedUrl ? getYouTubeThumbnail(extractedUrl) : null;
    const computedSubtitle =
      saveDescription.trim() ||
      resolvedPreview?.description ||
      (finalType === 'link' || finalType === 'video'
        ? rawContent.replace(/^https?:\/\//, '').slice(0, 64)
        : finalType === 'file'
        ? `${saveFileSizeMB || 0.5} MB`
        : 'บันทึกด่วน');

    const extractedMedia = resolvedPreview?.mediaItems?.filter((m) => Boolean(m?.url));
    const mediaReferer = resolvedPreview?.finalUrl || extractedUrl || undefined;

    let itemsToSave: SavedItem[];
    if (saveMultiMediaMode === 'split' && extractedMedia && extractedMedia.length > 1) {
      itemsToSave = extractedMedia.map((m, idx) => ({
        id: uid('item'),
        type: m.kind === 'video' ? 'video' : m.kind === 'image' ? 'image' : 'file',
        title: `${title} (${idx + 1}/${extractedMedia.length})`,
        subtitle: computedSubtitle,
        url: extractedUrl || rawContent,
        thumbnail: m.kind === 'image' ? m.url : m.thumb || saveThumbnail || resolvedPreview?.image,
        mediaItems: [m],
        mediaReferer,
        tags,
        fileSizeMB: saveFileSizeMB || 0.05,
        duration: m.kind === 'video' ? 'วิดีโอ' : undefined,
        createdAt: 'เมื่อสักครู่',
      }));
    } else {
      itemsToSave = [
        {
          id: uid('item'),
          type: finalType,
          title,
          subtitle: computedSubtitle,
          url:
            finalType === 'link' || finalType === 'video' || (finalType === 'image' && extractedUrl)
              ? extractedUrl || rawContent
              : undefined,
          content: finalType === 'note' ? rawContent : undefined,
          thumbnail:
            saveThumbnail ||
            resolvedPreview?.image ||
            ytThumb ||
            (finalType === 'image' && extractedUrl ? extractedUrl : undefined),
          mediaItems: extractedMedia && extractedMedia.length > 0 ? extractedMedia : undefined,
          mediaReferer,
          tags,
          fileSizeMB: saveFileSizeMB || (finalType === 'image' ? 0.5 : 0.05),
          duration: finalType === 'video' ? 'วิดีโอ' : undefined,
          createdAt: 'เมื่อสักครู่',
        },
      ];
    }

    const shouldBackgroundArchive =
      saveArchiveLinkToDrive &&
      driveConnected &&
      Boolean(authUser?.id) &&
      itemsToSave.some(
        (it) =>
          (it.mediaItems && it.mediaItems.length > 0) ||
          (Boolean(it.url) && isCloudDownloadableMediaUrl(it.url!))
      );

    const targetBoardObj =
      saveTargetBoardId !== LOOSE_BOARD_ID &&
      saveTargetBoardId !== PRIVATE_LOOSE_BOARD_ID &&
      saveTargetBoardId !== '__new__' &&
      saveTargetBoardId !== '__auto__'
        ? state.boards.find((b) => b.id === saveTargetBoardId)
        : undefined;
    const targetFolderName =
      saveTargetBoardId === LOOSE_BOARD_ID || saveTargetBoardId === PRIVATE_LOOSE_BOARD_ID
        ? undefined
        : targetBoardObj
        ? targetBoardObj.title
        : saveTargetBoardId === '__new__' && inlineNewBoardName.trim()
        ? inlineNewBoardName.trim()
        : 'กล่องเก็บด่วน';
    const targetIsPrivate =
      saveTargetBoardId === PRIVATE_LOOSE_BOARD_ID ||
      Boolean(targetBoardObj?.isPrivate) ||
      (saveTargetBoardId === '__new__' && nav === 'private' && privateUnlocked);
    const initialDriveFolderId = targetBoardObj?.driveFolderId;
    const snapshotUserId = authUser?.id || '';

    // Save card immediately so UX is seamless (no blocking modal or destination picker)
    appendItemsToBoard(
      itemsToSave,
      saveTargetBoardId,
      inlineNewBoardName,
      saveTargetBoardId === LOOSE_BOARD_ID || saveTargetBoardId === PRIVATE_LOOSE_BOARD_ID
        ? undefined
        : initialDriveFolderId
    );
    setInlineNewBoardName('');
    setSaveTagsInput('');
    setSaveDescription('');
    setLinkPreview(null);
    setSaveMultiMediaMode('bundle');
    setSaveArchiveLinkToDrive(true);
    userEditedTitleRef.current = false;
    userEditedDescriptionRef.current = false;
    lastPreviewUrlRef.current = '';
    setUniversalSaveOpen(false);

    if (shouldBackgroundArchive && snapshotUserId) {
      const queuedItems = itemsToSave.filter(
        (it) =>
          (it.mediaItems && it.mediaItems.length > 0) ||
          (Boolean(it.url) && isCloudDownloadableMediaUrl(it.url!))
      );
      queuedItems.forEach((it) => autoArchivedItemIdsRef.current.add(it.id));
      showToast(`บันทึก "${title}" แล้ว — กำลังโหลดและเซฟลง Google Drive เบื้องหลัง...`);

      void (async () => {
        let resolvedDriveFolderId = initialDriveFolderId;
        let archivedFilesCount = 0;
        let archivedFailedCount = 0;
        try {
          for (let i = 0; i < queuedItems.length; i++) {
            const currentItem = queuedItems[i];
            setDriveBgProgress({
              active: true,
              itemId: currentItem.id,
              itemTitle: currentItem.title || 'สื่อจากลิงก์',
              isPrivate: targetIsPrivate,
              itemIndex: i + 1,
              itemTotal: queuedItems.length,
              slideCurrent: 1,
              slideTotal: Math.max(1, currentItem.mediaItems?.length || 1),
              fileName: currentItem.title || 'สื่อจากลิงก์',
              pct: 5,
              phase: 'downloading',
            });
            try {
              const archived = await archiveItemMediaToDrive(
                currentItem,
                snapshotUserId,
                {
                  folderName: targetFolderName,
                  folderId: resolvedDriveFolderId,
                  isPrivate: targetIsPrivate,
                },
                (info) => {
                  setDriveBgProgress({
                    active: true,
                    itemId: currentItem.id,
                    itemTitle: currentItem.title || 'สื่อจากลิงก์',
                    isPrivate: targetIsPrivate,
                    itemIndex: i + 1,
                    itemTotal: queuedItems.length,
                    slideCurrent: info.current,
                    slideTotal: info.total,
                    fileName: info.fileName,
                    pct: info.pct,
                    phase: info.phase,
                  });
                }
              );
              if (archived.driveFolderId && !resolvedDriveFolderId) {
                resolvedDriveFolderId = archived.driveFolderId;
              }
              archivedFilesCount += archived.uploadedCount;
              archivedFailedCount += archived.failedCount;
              if (archived.uploadedCount > 0) {
                const updated = archived.updatedItem;
                setViewerItem((prev) => (prev?.id === updated.id ? updated : prev));
                setViewerList((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                updateState((prev) => ({
                  ...prev,
                  boards: prev.boards.map((b) =>
                    b.items.some((x) => x.id === updated.id)
                      ? {
                          ...b,
                          driveFolderId: b.driveFolderId || archived.driveFolderId,
                          items: b.items.map((x) => (x.id === updated.id ? updated : x)),
                        }
                      : b
                  ),
                  looseItems: (prev.looseItems ?? []).map((x) =>
                    x.id === updated.id ? updated : x
                  ),
                  privateLooseItems: (prev.privateLooseItems ?? []).map((x) =>
                    x.id === updated.id ? updated : x
                  ),
                }));
              }
            } catch {
              archivedFailedCount += Math.max(1, currentItem.mediaItems?.length || 1);
            }
          }
        } finally {
          setDriveBgProgress(null);
          if (archivedFilesCount > 0) {
            void refreshDriveStatus(snapshotUserId);
            showToast(
              archivedFailedCount > 0
                ? `เซฟ ${archivedFilesCount} สื่อลง Google Drive เรียบร้อย (ข้าม ${archivedFailedCount} ไฟล์)`
                : `เซฟ "${title}" ลง Google Drive (Pinora Media) เรียบร้อย! เปิดดูและโหลดได้ทุกเมื่อ`
            );
          }
        }
      })();
      return;
    }

    showToast(
      itemsToSave.length > 1
        ? `บันทึกแยก ${itemsToSave.length} รายการจาก "${title}" เรียบร้อย!`
        : `บันทึก "${title}" เรียบร้อย!`
    );
  };

  const handleArchiveItemToDrive = async (item: SavedItem): Promise<SavedItem | null> => {
    if (
      archivingIdsRef.current.has(item.id) ||
      archivingItemProgress ||
      (driveBgProgress?.active && driveBgProgress.itemId === item.id)
    ) {
      return null;
    }
    if (!authUser?.id) {
      showToast('กรุณาเข้าสู่ระบบก่อนเก็บไฟล์ลง Google Drive');
      return null;
    }
    if (!driveConnected) {
      showToast('กรุณาเชื่อมต่อ Google Drive ในหน้าตั้งค่าก่อนเก็บสำเนาสื่อถาวร');
      return null;
    }
    const canCloudDownload = Boolean(item.url && isCloudDownloadableMediaUrl(item.url));
    if ((!item.mediaItems || item.mediaItems.length === 0) && !canCloudDownload) {
      showToast('รายการนี้ยังไม่มีไฟล์สื่อที่ดึงออกมา');
      return null;
    }
    if (isItemArchivedToDrive(item)) {
      showToast('รายการนี้เก็บสำเนาใน Google Drive ครบแล้ว');
      return item;
    }

    const ownerBoard = state.boards.find((b) => b.items.some((x) => x.id === item.id));
    const isPrivateLoose = privateLooseItems.some((x) => x.id === item.id);
    const isPrivate = isPrivateLoose || Boolean(ownerBoard?.isPrivate);

    if (isPrivate && !hasActiveVaultKey()) {
      showToast('กรุณาปลดล็อกพื้นที่ส่วนตัวก่อนเก็บไฟล์ เพื่อเข้ารหัสเป็น .pvault ใน .vault');
      return null;
    }

    archivingIdsRef.current.add(item.id);
    setArchivingIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    setArchivingItemProgress({
      current: 1,
      total: Math.max(1, item.mediaItems?.length || 1),
      pct: 0,
      phase: 'downloading',
    });
    try {
      const reportManualProgress = (info: {
        current: number;
        total: number;
        fileName: string;
        pct: number;
        phase: 'downloading' | 'uploading';
      }) => {
        setArchivingItemProgress({
          current: info.current,
          total: info.total,
          pct: info.pct,
          phase: info.phase,
        });
      };

      let result = await archiveItemMediaToDrive(
        item,
        authUser.id,
        {
          folderName: ownerBoard?.title,
          folderId: ownerBoard?.driveFolderId,
          isPrivate,
        },
        reportManualProgress
      );

      // If old social CDN URLs expired, refresh once from original link and retry automatically
      if (result.uploadedCount === 0 && result.failedCount > 0 && item.url) {
        try {
          const freshPreview = await fetchLinkPreview(item.url, { forceRefresh: true });
          if (freshPreview.mediaItems && freshPreview.mediaItems.length > 0) {
            const refreshedItem: SavedItem = {
              ...item,
              mediaItems: freshPreview.mediaItems,
              mediaReferer: freshPreview.finalUrl || item.url,
            };
            result = await archiveItemMediaToDrive(
              refreshedItem,
              authUser.id,
              {
                folderName: ownerBoard?.title,
                folderId: ownerBoard?.driveFolderId,
                isPrivate,
              },
              reportManualProgress
            );
          }
        } catch {
          // Keep initial result
        }
      }

      if (result.uploadedCount === 0) {
        showToast('ไม่สามารถดาวน์โหลดไฟล์สื่อจากต้นทางได้ (ลิงก์อาจหมดอายุ ลองกดดึงสื่อใหม่)');
        return null;
      }

      const updated = result.updatedItem;
      setViewerItem((prev) => (prev?.id === updated.id ? updated : prev));
      setViewerList((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      updateState((prev) => ({
        ...prev,
        boards: prev.boards.map((b) => {
          const hasItem = b.items.some((x) => x.id === updated.id);
          if (!hasItem) return b;
          return {
            ...b,
            driveFolderId: b.driveFolderId || result.driveFolderId,
            items: b.items.map((x) => (x.id === updated.id ? updated : x)),
          };
        }),
        looseItems: (prev.looseItems ?? []).map((x) => (x.id === updated.id ? updated : x)),
        privateLooseItems: (prev.privateLooseItems ?? []).map((x) =>
          x.id === updated.id ? updated : x
        ),
      }));

      void refreshDriveStatus(authUser.id);
      showToast(
        result.failedCount > 0
          ? `เก็บ ${result.uploadedCount} สื่อลง Google Drive แล้ว (ข้าม ${result.failedCount} ไฟล์)`
          : isPrivate
          ? `เข้ารหัสและเก็บสำเนา ${result.uploadedCount} สื่อลง .vault เรียบร้อย!`
          : `เก็บสำเนา ${result.uploadedCount} สื่อลง Google Drive เรียบร้อย!`
      );
      return updated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'VAULT_LOCKED') {
        showToast('กรุณาปลดล็อกพื้นที่ส่วนตัวก่อนเก็บไฟล์ เพื่อเข้ารหัสเป็น .pvault ใน .vault');
      } else if (msg === 'DRIVE_NOT_CONNECTED' || msg === 'DRIVE_AUTH_EXPIRED') {
        setDriveConnected(false);
        showToast('สิทธิ์ Google Drive หมดอายุ กรุณากดเชื่อมต่อใหม่');
      } else {
        showToast('เก็บไฟล์ลง Google Drive ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      }
      return null;
    } finally {
      archivingIdsRef.current.delete(item.id);
      setArchivingIds((prev) => prev.filter((id) => id !== item.id));
      setArchivingItemProgress(null);
    }
  };

  const handleDownloadItems = async (items: SavedItem[], bundleName: string) => {
    if (bulkDownload) {
      showToast('กำลังเตรียมไฟล์ดาวน์โหลดอยู่ กรุณารอสักครู่...');
      return;
    }
    if (items.length === 0) {
      showToast('ยังไม่มีรายการให้ดาวน์โหลด');
      return;
    }
    setBulkDownload({ current: 0, total: items.length, label: items[0].title });
    try {
      const res = await downloadItemsBundle(items, bundleName, authUser?.id, (current, total, label) => {
        setBulkDownload({ current, total, label });
      });
      if (res.downloaded === 0) {
        showToast('ไม่สามารถดึงไฟล์ได้ (ลองเชื่อมต่อ Google Drive ใหม่แล้วลองอีกครั้ง)');
      } else if (res.asZip) {
        showToast(
          res.failed > 0
            ? `ดาวน์โหลด ${bundleName}.zip แล้ว (${res.downloaded} รายการ, ข้าม ${res.failed})`
            : `ดาวน์โหลด ${bundleName}.zip เรียบร้อย (${res.downloaded} รายการ)`
        );
      } else {
        showToast(`เริ่มดาวน์โหลด "${items[0].title}" แล้ว`);
      }
    } finally {
      setBulkDownload(null);
    }
  };

  const itemHasRealFile = (item: SavedItem): boolean =>
    Boolean(
      item.driveFileId ||
        item.localMediaId ||
        item.storagePath ||
        (item.mediaItems && item.mediaItems.length > 0) ||
        (item.url && (item.url.startsWith('data:') || item.url.startsWith('blob:')))
    );

  const itemHasExternalUrl = (item: SavedItem): boolean =>
    Boolean(item.url && /^https?:\/\//i.test(item.url));

  const getItemStudioSendInfo = (
    item: SavedItem
  ): { canSend: boolean; mode: 'file' | 'url' | 'none'; shortLabel: string; tooltip: string } => {
    if (itemHasRealFile(item)) {
      return {
        canSend: true,
        mode: 'file',
        shortLabel: 'เปิดใน Studio OS',
        tooltip: 'เปิดไฟล์นี้ใน Studio OS เพื่อแต่ง/แปลง/อัปสเกล',
      };
    }
    if (itemHasExternalUrl(item)) {
      return {
        canSend: true,
        mode: 'url',
        shortLabel: 'โหลดด้วย Studio OS',
        tooltip: 'ส่งลิงก์นี้ไปดาวน์โหลดด้วย Studio OS (Downloader)',
      };
    }
    return { canSend: false, mode: 'none', shortLabel: '', tooltip: '' };
  };

  const handleShareItemsBulkNative = async (items: SavedItem[], collectionTitle: string) => {
    if (items.length === 0) {
      showToast('ยังไม่มีรายการสำหรับแชร์');
      return;
    }
    const anyRealFile = items.some((it) => itemHasRealFile(it));
    const result = await sharePinoraItemsBulk(
      items,
      collectionTitle,
      anyRealFile
        ? async () => {
            const { files } = await extractFilesFromItems(items, authUser?.id);
            return files;
          }
        : undefined
    );
    if (result.status === 'shared') {
      showToast(result.kind === 'files' ? 'แชร์ไฟล์เรียบร้อย' : 'แชร์รายการเรียบร้อย');
    } else if (result.status === 'copied') {
      showToast(`คัดลอก ${items.length} รายการสำหรับแชร์แล้ว`);
    } else if (result.status === 'unsupported') {
      showToast(result.reason);
    }
  };

  const openShareDialogForItems = (
    items: SavedItem[],
    title: string,
    kind: 'item' | 'multi' | 'board'
  ) => {
    if (items.length === 0) {
      showToast('ยังไม่มีรายการสำหรับแชร์');
      return;
    }
    setCloudShareModal({
      open: true,
      tab: 'create',
      target: {
        kind,
        title,
        items,
        hasRealFiles: items.some((it) => itemHasRealFile(it)),
      },
    });
  };

  const handleShareItemNative = async (item: SavedItem) => {
    const hasFile = itemHasRealFile(item);
    const result = await sharePinoraItem(
      item,
      hasFile
        ? async () => {
            const { files } = await extractFilesFromItems([item], authUser?.id);
            return files;
          }
        : undefined
    );
    if (result.status === 'shared') {
      showToast(result.kind === 'files' ? 'แชร์ไฟล์เรียบร้อย' : 'แชร์รายการเรียบร้อย');
    } else if (result.status === 'copied') {
      showToast(formatCopySuccessToast(item.url || item.content || item.title));
    } else if (result.status === 'unsupported') {
      showToast(result.reason);
    }
  };

  const handleSendItemsToMps = async (
    items: SavedItem[],
    targetModule: MpsTargetModule = 'ask',
    context?: { sourceBoardId?: string; sourceItemId?: string; sourceTitle?: string }
  ) => {
    if (bulkDownload) {
      showToast('กำลังเตรียมไฟล์อยู่ กรุณารอสักครู่...');
      return;
    }
    if (items.length === 0) {
      showToast('ยังไม่มีรายการให้ส่งไป My-Personal-Space');
      return;
    }
    const isEmbeddedInParent = typeof window !== 'undefined' && window.self !== window.top;
    const deliveryMode = isEmbeddedInParent ? 'parent' : 'popup';
    const targetBoardId = context?.sourceBoardId || selectedBoardId || '__loose__';
    const targetItemId = context?.sourceItemId || (items.length === 1 ? items[0].id : undefined);
    const targetTitle = context?.sourceTitle || (items.length === 1 ? items[0].title : `${items.length} รายการ`);

    // Pure single link or external video URL without hosted binary file -> send URL directly to Downloader
    if (items.length === 1 && !itemHasRealFile(items[0]) && itemHasExternalUrl(items[0])) {
      try {
        const { targetUrl } = await sendCrossAppTransfer({
          from: 'pinora',
          to: 'mps',
          title: items[0].title,
          url: items[0].url,
          targetModule: 'downloader',
          delivery: deliveryMode,
          files: [],
        });
        if (!isEmbeddedInParent) {
          setStudioPopup({
            url: targetUrl,
            sourceBoardId: targetBoardId,
            sourceItemId: targetItemId,
            sourceTitle: targetTitle,
            savedCount: 0,
            saving: false,
          });
        }
        showToast(
          isEmbeddedInParent
            ? `ส่งลิงก์ "${items[0].title}" เข้า Studio OS แล้ว`
            : `เปิด Studio OS พร้อมส่งลิงก์ "${items[0].title}" แล้ว`
        );
      } catch {
        showToast('ไม่สามารถส่งลิงก์ไป My-Personal-Space ได้');
      }
      return;
    }

    setBulkDownload({ current: 0, total: items.length, label: `กำลังส่ง ${items[0].title}...` });
    try {
      const { files, failed } = await extractFilesFromItems(
        items,
        authUser?.id,
        (current, total, label) => {
          setBulkDownload({ current, total, label: `เตรียมส่ง: ${label}` });
        }
      );
      if (files.length === 0) {
        showToast('ไม่พบไฟล์จริงสำหรับส่ง (ลองเชื่อมต่อ Google Drive ใหม่แล้วลองอีกครั้ง)');
        return;
      }
      const { targetUrl } = await sendCrossAppTransfer({
        from: 'pinora',
        to: 'mps',
        title: items.length === 1 ? items[0].title : `${files.length} ไฟล์จาก Pinora`,
        targetModule,
        delivery: deliveryMode,
        files,
      });
      if (!isEmbeddedInParent) {
        setStudioPopup({
          url: targetUrl,
          sourceBoardId: targetBoardId,
          sourceItemId: targetItemId,
          sourceTitle: targetTitle,
          savedCount: 0,
          saving: false,
        });
      }
      showToast(
        failed > 0
          ? isEmbeddedInParent
            ? `ส่ง ${files.length} ไฟล์เข้า Studio OS แล้ว (ข้าม ${failed})`
            : `เปิด Studio OS พร้อมส่ง ${files.length} ไฟล์แล้ว (ข้าม ${failed})`
          : isEmbeddedInParent
            ? `ส่ง ${files.length} ไฟล์เข้า Studio OS แล้ว`
            : `เปิด Studio OS พร้อมส่ง ${files.length} ไฟล์แล้ว`
      );
    } catch {
      showToast('เกิดข้อผิดพลาดขณะส่งไฟล์ไป My-Personal-Space');
    } finally {
      setBulkDownload(null);
    }
  };

  const handleDownloadBoard = (board: Board) => {
    setOpenMenuBoardId(null);
    if (board.items.length === 0) {
      showToast('บอร์ดนี้ยังไม่มีรายการให้ดาวน์โหลด');
      return;
    }
    const totalMB = board.items.reduce((acc, it) => acc + (it.fileSizeMB || 0), 0);
    const sizeText = totalMB > 0 ? ` • ขนาดรวมประมาณ ${formatStorageMB(totalMB)}` : '';
    setConfirmDelete({
      title: `ดาวน์โหลดทั้งบอร์ด "${board.title}"?`,
      description: `ระบบจะดึงไฟล์ทั้งหมด ${board.items.length} รายการ${sizeText} มัดรวมเป็นไฟล์ ${board.items.length > 1 ? `${board.title}.zip` : 'ต้นฉบับ'} ลงเครื่องของคุณ`,
      confirmLabel: board.items.length > 1 ? 'เริ่มดาวน์โหลด (.zip)' : 'เริ่มดาวน์โหลด',
      variant: 'primary',
      onConfirm: () => {
        void handleDownloadItems(board.items, board.title);
      },
    });
  };

  const toggleSelectItem = (itemId: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const handleDeleteSelectedItems = (boardId: string) => {
    if (selectedItemIds.length === 0) return;
    const board = state.boards.find((b) => b.id === boardId);
    if (!board) return;
    const targets = board.items.filter((it) => selectedItemIds.includes(it.id));
    if (targets.length === 0) return;
    const now = Date.now();
    const trashedEntries: TrashedItem[] = targets.map((it) => ({
      item: it,
      sourceBoardId: board.id,
      sourceBoardTitle: board.title,
      trashedAt: 'ลบเมื่อสักครู่',
      trashedAtMs: now,
    }));
    updateState((prev) => ({
      ...prev,
      boards: prev.boards.map((b) => {
        if (b.id !== boardId) return b;
        const remaining = b.items.filter((it) => !selectedItemIds.includes(it.id));
        const removedThumbs = new Set(
          targets.filter((it) => it.thumbnail).map((it) => it.thumbnail!)
        );
        const nextCover =
          remaining.length === 0
            ? undefined
            : b.coverImage && removedThumbs.has(b.coverImage)
            ? remaining.find((it) => it.thumbnail)?.thumbnail
            : b.coverImage;
        return {
          ...b,
          items: remaining,
          coverImage: nextCover,
          updatedAt: 'อัปเดตเมื่อสักครู่',
        };
      }),
      trashedItems: [...trashedEntries, ...(prev.trashedItems ?? [])],
    }));
    const count = targets.length;
    setSelectedItemIds([]);
    setSelectMode(false);
    showToast(`ย้าย ${count} รายการไปที่ถังขยะแล้ว`);
  };

  const processDroppedFilesOrText = async (
    files: FileList | File[] | null,
    textData?: string,
    keepModalBoard?: boolean
  ) => {
    const targetBoard =
      keepModalBoard && saveTargetBoardId
        ? saveTargetBoardId
        : nav === 'private' && privateUnlocked
        ? PRIVATE_LOOSE_BOARD_ID
        : LOOSE_BOARD_ID;
    const fileList = files ? Array.from(files) : [];

    if (fileList.length > 0) {
      setSaveTargetBoardId(targetBoard);
      setUniversalSaveOpen(true);
      setUploadProgress({
        active: true,
        current: 0,
        total: fileList.length,
        label: `กำลังสร้างภาพตัวอย่าง ${fileList.length} ไฟล์...`,
      });

      const prepared: typeof queuedFiles = [];
      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        const cleanTitle = file.name.replace(/\.[^.]+$/, '') || file.name;

        if (isShortcutFile(file)) {
          const extractedUrl = await parseShortcutBlobToUrl(file, file.name);
          if (extractedUrl) {
            if (fileList.length === 1 && queuedFiles.length === 0) {
              setQueuedFiles([]);
              setSaveType('link');
              setSaveTitle(cleanTitle);
              setSaveDescription('');
              setSaveUrlOrContent(extractedUrl);
              setSaveThumbnail(getYouTubeThumbnail(extractedUrl) || '');
              setLinkPreview(null);
              setSaveMultiMediaMode('bundle');
              userEditedTitleRef.current = true;
              userEditedDescriptionRef.current = false;
              lastPreviewUrlRef.current = '';
              setUploadProgress(null);
              showToast('แปลงไฟล์ช็อตคัตเป็นลิงก์เว็บให้อัตโนมัติ');
              return;
            }
            prepared.push({
              id: uid('qf'),
              file,
              type: 'link',
              title: cleanTitle,
              sizeMB: 0,
              thumbnail: '',
              convertedUrl: extractedUrl,
              status: 'ready',
            });
            continue;
          }
        }

        const type = classifyFile(file);
        const sizeMB = Math.max(0.01, +(file.size / (1024 * 1024)).toFixed(2));
        let thumbnail = '';
        let duration: string | undefined;

        if (type === 'image') {
          thumbnail = await generateImageThumbnail(file);
        } else if (type === 'video') {
          const poster = await generateVideoPoster(file);
          thumbnail = poster.thumbnail;
          duration = poster.duration;
        } else if (type === 'audio') {
          duration = await extractAudioDuration(file);
        }

        prepared.push({
          id: uid('qf'),
          file,
          type,
          title: cleanTitle,
          sizeMB,
          thumbnail,
          duration,
          status: 'ready',
        });
      }

      setQueuedFiles((prev) => [...prev, ...prepared]);
      if (prepared.length > 0) {
        setSaveType(prepared[0].type);
        if (prepared.length === 1 && !saveTitle.trim()) {
          setSaveTitle(prepared[0].title);
        }
      }
      setUploadProgress(null);
      return;
    }

    if (textData && textData.trim()) {
      const detected = detectItemTypeFromInput(textData);
      const hasUrl = Boolean(extractFirstUrl(textData));
      setSaveTargetBoardId(targetBoard);
      setSaveType(detected);
      setSaveTitle(hasUrl ? '' : textData.trim().slice(0, 36));
      setSaveDescription('');
      setSaveUrlOrContent(textData.trim());
      setSaveThumbnail(getYouTubeThumbnail(textData.trim()) || '');
      setLinkPreview(null);
      setSaveMultiMediaMode('bundle');
      userEditedTitleRef.current = false;
      userEditedDescriptionRef.current = false;
      lastPreviewUrlRef.current = '';
      setUniversalSaveOpen(true);
    }
  };

  const handleDropOnCard = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.types.includes('text/pinora-board') || e.dataTransfer.types.includes('text/pinora-item')) {
      return;
    }
    const files = e.dataTransfer.files;
    const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    processDroppedFilesOrText(files, text);
  };

  const formatCopySuccessToast = (text: string, customLabel?: string): string => {
    if (customLabel) return customLabel;
    const trimmed = text.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        const host = parsed.hostname.toLowerCase();
        const path = parsed.pathname.toLowerCase();
        if (host.includes('youtube.com') && path.startsWith('/shorts/')) {
          return 'คัดลอกลิงก์ YouTube Shorts แล้ว';
        }
        if (host.includes('youtube.com') || host === 'youtu.be' || host.endsWith('.youtu.be')) {
          return 'คัดลอกลิงก์ YouTube แล้ว';
        }
        if (host.includes('tiktok.com')) {
          return 'คัดลอกลิงก์ TikTok แล้ว';
        }
        if (
          host.includes('facebook.com') ||
          host === 'fb.watch' ||
          host.endsWith('.fb.watch') ||
          host === 'fb.com' ||
          host.endsWith('.fb.com')
        ) {
          return 'คัดลอกลิงก์ Facebook แล้ว';
        }
        if (host.includes('instagram.com')) {
          return 'คัดลอกลิงก์ Instagram แล้ว';
        }
        if (host === 'x.com' || host.endsWith('.x.com') || host.includes('twitter.com')) {
          return 'คัดลอกลิงก์ X แล้ว';
        }
        if (host === 'drive.google.com') {
          return 'คัดลอกลิงก์ Google Drive แล้ว';
        }
        if (host === 'github.com' || host.endsWith('.github.com')) {
          return 'คัดลอกลิงก์ GitHub แล้ว';
        }
        return `คัดลอกลิงก์ (${host.replace(/^www\./, '')}) แล้ว`;
      } catch {
        // Fall through to generic copy toast
      }
    }
    return 'คัดลอกเนื้อหาแล้ว';
  };

  const handleCopyText = (text: string, customLabel?: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(formatCopySuccessToast(text, customLabel)))
        .catch(() => showToast('ไม่สามารถคัดลอกได้'));
      return;
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      showToast(copied ? formatCopySuccessToast(text, customLabel) : 'ไม่สามารถคัดลอกได้');
    } catch {
      showToast('ไม่สามารถคัดลอกได้');
    }
  };

  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pinora-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ส่งออกไฟล์สำรองข้อมูลเรียบร้อย');
    setProfileMenuOpen(false);
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as PinoraState;
        if (parsed && Array.isArray(parsed.boards)) {
          setState({ ...parsed, updatedAt: Date.now() });
          showToast('นำเข้าข้อมูลสำรองเรียบร้อย!');
        } else {
          showToast('ไฟล์สำรองข้อมูลไม่ถูกต้อง');
        }
      } catch {
        showToast('อ่านไฟล์สำรองข้อมูลไม่สำเร็จ');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
    setProfileMenuOpen(false);
  };

  const handleSaveProfileName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = editProfileName.trim() || 'โปรไฟล์ของฉัน';
    updateState((prev) => ({
      ...prev,
      profile: { ...prev.profile, displayName: clean },
    }));
    setProfileEditOpen(false);
    showToast('บันทึกชื่อโปรไฟล์แล้ว');
  };

  // --------------------------------------------------------------------------
  // BOARD CARD RENDERER
  // --------------------------------------------------------------------------

  const renderBoardCard = (board: Board, index: number = 0) => {
    const progress = getBoardProgress(board);
    const imageItems = board.items.filter((it) => it.thumbnail).map((it) => it.thumbnail!);
    const previewCover = board.items.length > 0 ? (board.coverImage || imageItems[0]) : undefined;
    const isDraggingThis = draggingBoardId === board.id;
    const isLooseDropTarget = Boolean(
      draggingLooseItem && dragOverBoardId === board.id && !board.isTrashed && !board.isArchived
    );
    const isDragTarget = (dragOverBoardId === board.id && Boolean(draggingBoardId) && draggingBoardId !== board.id) || isLooseDropTarget;
    const isSelected = boardSelectMode && selectedBoardIds.includes(board.id);
    const isMenuOpen = openMenuBoardId === board.id;

    return (
      <div
        key={board.id}
        data-select-zone="boards"
        data-select-id={board.id}
        onPointerDown={(e) => {
          if (boardSelectMode || board.isTrashed || board.isArchived) return;
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          if (e.pointerType === 'touch') return;
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, input, a, [data-board-grip="true"]')) return;
          e.preventDefault();
          window.getSelection()?.removeAllRanges();
          setPointerBoardDrag({
            boardId: board.id,
            startX: e.clientX,
            startY: e.clientY,
            immediate: false,
          });
        }}
        onDragOver={(e) => {
          if (draggingLooseItem && !board.isTrashed && !board.isArchived) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDragOverBoardId(board.id);
            return;
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          if (dragOverBoardId === board.id) setDragOverBoardId(null);
        }}
        onDrop={(e) => {
          if (draggingLooseItem && !board.isTrashed && !board.isArchived) {
            e.preventDefault();
            e.stopPropagation();
            const payload = draggingLooseItem;
            setDraggingLooseItem(null);
            setDragOverBoardId(null);
            handleBulkMoveBoardItems(payload.sourceBoardId, [payload.itemId], board.id);
            return;
          }
        }}
        onClick={(e) => {
          if (Date.now() - marqueeJustFinishedRef.current < 150) return;
          if (Date.now() - boardDragJustFinishedRef.current < 250) return;
          if (handleBoardCardMultiSelect(board.id, e)) return;
          setSelectedBoardId(board.id);
          setDetailFilter('all');
        }}
        style={
          board.color && !isDragTarget && !isSelected
            ? {
                borderColor: `${board.color}55`,
                backgroundImage: `linear-gradient(180deg, ${board.color}18 0%, rgba(17,18,22,0.94) 48%)`,
              }
            : undefined
        }
        className={`group relative select-none bg-[#111216]/90 backdrop-blur-md rounded-[18px] sm:rounded-[22px] p-3 sm:p-4 border shadow-[0_8px_28px_rgba(0,0,0,0.45)] transition-all duration-200 cursor-pointer flex flex-col ${
          isMenuOpen ? 'z-[35]' : ''
        } ${
          isSelected
            ? 'border-white ring-2 ring-white/40 bg-white/[0.06]'
            : isDraggingThis
            ? 'opacity-45 scale-[0.98] border-white/30'
            : isLooseDropTarget
            ? 'border-emerald-400 ring-2 ring-emerald-400/50 scale-[1.02] shadow-[0_16px_40px_rgba(16,185,129,0.2)]'
            : isDragTarget
            ? 'border-white ring-2 ring-white/45 scale-[1.02] shadow-[0_16px_40px_rgba(255,255,255,0.12)]'
            : isMenuOpen
            ? 'border-white/25'
            : 'border-white/10 hover:border-white/25 hover:shadow-[0_14px_34px_rgba(255,255,255,0.06)] hover:-translate-y-0.5'
        }`}
      >
        {isLooseDropTarget && (
          <div className="pointer-events-none absolute inset-0 z-20 rounded-[18px] sm:rounded-[22px] bg-emerald-950/60 backdrop-blur-[2px] flex items-center justify-center">
            <span className="px-3.5 py-1.5 rounded-full bg-emerald-500 text-zinc-950 text-[12px] font-bold shadow-lg">
              ปล่อยเพื่อย้ายเข้าบอร์ดนี้
            </span>
          </div>
        )}
        <div className="flex items-start justify-between gap-1.5 sm:gap-2 mb-2 sm:mb-3">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            {boardSelectMode ? (
              <span
                className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                  isSelected
                    ? 'bg-white border-white text-zinc-950'
                    : 'bg-zinc-950/80 border-white/35 text-transparent'
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </span>
            ) : (
              !board.isTrashed &&
              !board.isArchived && (
                <span
                  data-board-grip="true"
                  title="กดค้างลากเพื่อวางบนจุด + (รองรับลูกกลิ้งเมาส์และนิ้ว)"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setPointerBoardDrag({
                      boardId: board.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      immediate: true,
                    });
                  }}
                  className="inline-flex text-zinc-500 group-hover:text-zinc-200 cursor-grab active:cursor-grabbing -ml-1 p-0.5 rounded hover:bg-white/10 transition-colors shrink-0 touch-none"
                >
                  <GripVertical className="w-4 h-4" />
                </span>
              )
            )}
            <div
              style={
                board.color
                  ? {
                      backgroundColor: `${board.color}28`,
                      borderColor: `${board.color}66`,
                      color: board.color,
                    }
                  : undefined
              }
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-white/[0.07] border border-white/10 flex items-center justify-center shrink-0"
            >
              {renderBoardIcon(board.iconKey)}
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-[13.5px] sm:text-[15px] text-zinc-100 truncate leading-tight">
                {board.title}
              </h3>
              <p className="text-[10.5px] sm:text-[11.5px] text-zinc-500 mt-0.5 truncate">
                {board.isTrashed
                  ? `${board.items.length} รายการ • ${getTrashRemainingLabel(board.trashedAtMs, trashRetentionDays)}`
                  : `${board.items.length} รายการ`}
                <span className="hidden sm:inline">{!board.isTrashed ? ` • ${board.updatedAt}` : ''}</span>
              </p>
            </div>
          </div>

          <div className="shrink-0" data-pinora-popover="true">
            <button
              type="button"
              aria-label="ตัวเลือกบอร์ด"
              onClick={(e) => {
                e.stopPropagation();
                setThemeMenuOpen(false);
                setNotifOpen(false);
                setProfileMenuOpen(false);
                setOpenMenuBoardId(openMenuBoardId === board.id ? null : board.id);
              }}
              className="p-1 sm:p-1.5 rounded-lg text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {openMenuBoardId === board.id && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute top-11 sm:top-12 z-30 w-56 max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-y-auto bg-[#121318]/95 backdrop-blur-xl rounded-xl shadow-2xl border border-white/15 py-1.5 text-[13px] ${
                  index % 2 === 0 ? 'left-2 sm:left-auto sm:right-3' : 'right-2 sm:right-3'
                }`}
              >
                {!board.isTrashed && !board.isArchived ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuBoardId(null);
                        openUniversalSave(board.id);
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      <Plus className="w-3.5 h-3.5" /> เพิ่มรายการใหม่
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditBoard(board)}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      <Pencil className="w-3.5 h-3.5" /> แก้ไขบอร์ด
                    </button>
                    {board.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleDownloadBoard(board)}
                        className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                      >
                        <Download className="w-3.5 h-3.5" /> โหลดทั้งบอร์ด (.zip)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => togglePinBoard(board.id, e)}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      <Pin className="w-3.5 h-3.5" /> {board.isPinned ? 'เลิกปักหมุด' : 'ปักหมุดบอร์ด'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuBoardId(null);
                        setConfirmDelete({
                          title: board.isPrivate
                            ? `นำบอร์ด "${board.title}" ออกจากพื้นที่ส่วนตัว?`
                            : `ย้ายบอร์ด "${board.title}" เข้าพื้นที่ส่วนตัว?`,
                          description: board.isPrivate
                            ? 'บอร์ดนี้และรายการภายในจะกลับมาแสดงที่หน้าหลักตามปกติ'
                            : 'บอร์ดนี้จะถูกซ่อนไว้ในพื้นที่ส่วนตัวและต้องใช้รหัสผ่านในการเข้าดู',
                          confirmLabel: board.isPrivate ? 'นำออกจากส่วนตัว' : 'ย้ายเข้าส่วนตัว',
                          variant: 'primary',
                          icon: board.isPrivate ? 'unlock' : 'lock',
                          onConfirm: () => toggleBoardPrivate(board.id),
                        });
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      {board.isPrivate ? (
                        <>
                          <Unlock className="w-3.5 h-3.5" /> นำออกจากพื้นที่ส่วนตัว
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" /> ย้ายเข้าพื้นที่ส่วนตัว
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => archiveBoard(board.id)}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      <Archive className="w-3.5 h-3.5" /> เก็บเข้าคลังถาวร
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuBoardId(null);
                        openBoardAsFloatingWindow(board.id);
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      <Maximize2 className="w-3.5 h-3.5" /> เปิดเป็นกล่องลอย
                    </button>
                    <div className="my-1.5 border-t border-white/[0.08]" />
                    <div className="px-3 py-1.5">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11.5px] font-medium text-zinc-400">สีของบอร์ด</span>
                        {board.color && (
                          <button
                            type="button"
                            onClick={() => updateBoardColor(board.id, undefined)}
                            className="text-[11px] text-zinc-400 hover:text-white underline"
                          >
                            รีเซ็ต
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-8 gap-1.5">
                        {BOARD_COLOR_PALETTE.map((swatch) => {
                          const isSelected = board.color?.toLowerCase() === swatch.hex.toLowerCase();
                          return (
                            <button
                              key={swatch.hex}
                              type="button"
                              title={swatch.name}
                              onClick={() => updateBoardColor(board.id, swatch.hex)}
                              style={{ backgroundColor: swatch.hex }}
                              className={`w-5 h-5 rounded-full transition-transform hover:scale-115 flex items-center justify-center ${
                                isSelected ? 'ring-2 ring-white ring-offset-2 ring-offset-[#121318] scale-110' : ''
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3 text-zinc-950 stroke-[3]" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="my-1 border-t border-white/[0.08]" />
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuBoardId(null);
                        setConfirmDelete({
                          title: `ย้ายบอร์ด "${board.title}" ไปถังขยะ?`,
                          description: `บอร์ดนี้มี ${board.items.length} รายการ (คุณยังสามารถเข้าไปกู้คืนจากแท็บถังขยะได้ภายหลัง)`,
                          confirmLabel: 'ย้ายไปถังขยะ',
                          onConfirm: () => trashBoard(board.id),
                        });
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> ย้ายไปถังขยะ
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => restoreBoard(board.id)}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-emerald-400 hover:bg-emerald-500/15"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> กู้คืนบอร์ด
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuBoardId(null);
                        setConfirmDelete({
                          title: `ยืนยันลบบอร์ด "${board.title}" ถาวร?`,
                          description: `บอร์ดนี้และไฟล์ทั้งหมด ${board.items.length} รายการจะถูกลบออกจากระบบและ Google Drive อย่างถาวร (ไม่สามารถกู้คืนได้)`,
                          confirmLabel: 'ยืนยันลบถาวร',
                          onConfirm: () => deleteBoardPermanently(board.id),
                        });
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> ลบถาวร
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {board.layout === 'collage-2x2' && imageItems.length >= 2 ? (
          <div className="grid grid-cols-2 gap-2 mb-3">
            {imageItems.slice(0, 4).map((src, idx) => (
              <div key={idx} className="rounded-xl overflow-hidden aspect-[4/3] bg-white/[0.07]">
                <SmartThumb
                  src={src}
                  alt=""
                  className="w-full h-full object-cover"
                  fallback={
                    <div className="w-full h-full flex items-center justify-center text-zinc-500">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                  }
                />
              </div>
            ))}
          </div>
        ) : previewCover ? (
          <div className="relative rounded-2xl overflow-hidden mb-3 aspect-[16/9.5] bg-white/[0.07]">
            <SmartThumb
              src={previewCover}
              fallbackSrcs={imageItems}
              alt={board.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              fallback={
                <div
                  style={
                    board.color
                      ? {
                          background: `linear-gradient(135deg, ${board.color}55 0%, ${board.color}22 55%, rgba(15,16,20,0.92) 100%)`,
                        }
                      : undefined
                  }
                  className={`w-full h-full ${board.color ? '' : `bg-gradient-to-br ${getBoardGradient(board.iconKey)}`} p-3.5 flex flex-col justify-between text-white`}
                >
                  <div className="w-7 h-7 rounded-lg bg-white/20 backdrop-blur-md flex items-center justify-center">
                    <Sparkles className="w-3.5 h-3.5 text-white" />
                  </div>
                  <div>
                    <p className="font-semibold text-[13px] truncate">{board.title}</p>
                    <p className="text-[11px] text-white/80">{board.items.length} รายการที่เก็บไว้</p>
                  </div>
                </div>
              }
            />
            {board.layout === 'video-feature' && (
              <div className="absolute inset-0 bg-slate-950/25 flex items-center justify-center pointer-events-none">
                <div className="w-11 h-11 rounded-full bg-slate-950/55 border-2 border-white/90 flex items-center justify-center text-white">
                  <Play className="w-4 h-4 fill-white ml-0.5" />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div
            style={
              board.color
                ? {
                    background: `linear-gradient(135deg, ${board.color}55 0%, ${board.color}22 55%, rgba(15,16,20,0.92) 100%)`,
                  }
                : undefined
            }
            className={`rounded-xl sm:rounded-2xl mb-2 sm:mb-3 aspect-[4/3] sm:aspect-[16/8.5] ${
              board.color ? '' : `bg-gradient-to-br ${getBoardGradient(board.iconKey)}`
            } p-2.5 sm:p-4 flex flex-col justify-between text-white relative overflow-hidden`}
          >
            <div
              style={board.color ? { backgroundColor: `${board.color}44` } : undefined}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center"
            >
              <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
            </div>
            <div>
              <p className="font-semibold text-[12.5px] sm:text-[14px] truncate">{board.title}</p>
              <p className="text-[10.5px] sm:text-[11.5px] text-white/80 line-clamp-1">
                {board.items.length === 0 ? 'แตะเพื่อเพิ่มรายการ' : `${board.items.length} รายการที่เก็บไว้`}
              </p>
            </div>
          </div>
        )}

        {board.checklist.length > 0 && (
          <div className="mt-0.5">
            <div className="flex items-center gap-2.5 mb-2.5">
              <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-zinc-400 to-white transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span className="text-[11.5px] font-semibold text-zinc-300 tabular-nums">
                {progress}%
              </span>
            </div>

            <div className="space-y-1.5">
              {board.checklist.slice(0, 3).map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={(e) => toggleChecklist(board.id, task.id, e)}
                  className="w-full flex items-center gap-2 text-left py-0.5"
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      task.done
                        ? 'bg-white text-zinc-950'
                        : 'border-2 border-white/25 bg-zinc-900'
                    }`}
                  >
                    {task.done && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <span
                    className={`text-[12.5px] truncate ${
                      task.done ? 'text-zinc-500 line-through' : 'text-zinc-300'
                    }`}
                  >
                    {task.text}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-3 pt-2.5 border-t border-white/[0.08] flex items-center justify-between">
          <span className="text-[11px] text-zinc-500">
            {board.items[0]?.title ? `ล่าสุด: ${board.items[0].title.slice(0, 18)}` : 'พร้อมใช้งาน'}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="ติดดาว"
              title={board.isStarred ? 'เลิกติดดาว (รายการโปรด)' : 'ติดดาว (ทำเครื่องหมายรายการโปรด)'}
              onClick={(e) => toggleStarBoard(board.id, e)}
              className="p-1.5 rounded-lg hover:bg-amber-400/15 transition-colors"
            >
              <Star
                className={`w-3.5 h-3.5 transition-colors ${
                  board.isStarred ? 'text-amber-400 fill-amber-400' : 'text-zinc-500 hover:text-amber-300'
                }`}
              />
            </button>
            <button
              type="button"
              aria-label="ปักหมุด"
              title={board.isPinned ? 'เลิกปักหมุด' : 'ปักหมุด (ตรึงบอร์ดนี้ไว้บนสุดเสมอ)'}
              onClick={(e) => togglePinBoard(board.id, e)}
              className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
            >
              <Pin
                className={`w-3.5 h-3.5 transition-colors ${
                  board.isPinned ? 'text-white fill-white' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    );
  };

  // --------------------------------------------------------------------------
  // SIDEBAR
  // --------------------------------------------------------------------------

  const sidebarContent = (
    <div className="flex flex-col h-full px-4 py-5 select-none">
      <button
        type="button"
        onClick={() => {
          const now = Date.now();
          if (now - logoTapRef.current.lastMs <= 1200) {
            logoTapRef.current.count += 1;
          } else {
            logoTapRef.current.count = 1;
          }
          logoTapRef.current.lastMs = now;
          if (logoTapRef.current.count >= 3) {
            logoTapRef.current.count = 0;
            setMobileMenuOpen(false);
            openPrivateSpace();
            return;
          }
          setNav('home');
          setQuickFilter('all');
          setSearchQuery('');
          setMobileMenuOpen(false);
        }}
        className="flex items-center gap-2.5 px-1 mb-5 text-left"
      >
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-zinc-100 to-zinc-400 flex items-center justify-center shadow-md shadow-white/10 shrink-0">
          <Sparkles className="w-5 h-5 text-zinc-950 fill-zinc-950/20" />
        </div>
        <div>
          <div className="text-[21px] font-bold tracking-tight text-white leading-none">Pinora</div>
          <div className="text-[10.5px] text-zinc-500 mt-0.5 font-medium">เก็บไว้ ค้นหาง่าย ไม่หล่นหาย</div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => {
          setCreateBoardOpen(true);
          setMobileMenuOpen(false);
        }}
        className="w-full py-2.5 px-4 rounded-2xl bg-white hover:bg-zinc-200 text-zinc-950 font-semibold text-[14px] flex items-center justify-center gap-2 shadow-[0_4px_20px_rgba(255,255,255,0.16)] transition-all active:scale-[0.98] mb-4"
      >
        <Plus className="w-4 h-4 stroke-[2.5]" />
        สร้างบอร์ดใหม่
      </button>

      <nav className="space-y-0.5">
        {[
          { id: 'home' as NavSection, label: 'หน้าหลัก', icon: Home, count: null },
          { id: 'boards' as NavSection, label: 'บอร์ดของฉัน', icon: LayoutGrid, count: activeBoards.length },
          {
            id: 'starred' as NavSection,
            label: 'รายการโปรด',
            icon: Star,
            count: activeBoards.filter((b) => b.isStarred).length,
          },
          {
            id: 'shared' as NavSection,
            label: 'แชร์กับฉัน',
            icon: Users,
            count: activeBoards.filter((b) => b.isShared).length,
          },
          {
            id: 'archive' as NavSection,
            label: 'คลังเก็บถาวร',
            icon: Archive,
            count: state.boards.filter((b) => b.isArchived && !b.isTrashed).length,
          },
          {
            id: 'trash' as NavSection,
            label: 'ถังขยะ',
            icon: Trash2,
            count:
              state.boards.filter((b) => b.isTrashed && (!b.isPrivate || privateUnlocked)).length +
              visibleTrashedItems.length,
          },
        ].map((item) => {
          const Icon = item.icon;
          const active = nav === item.id && quickFilter === 'all';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setNav(item.id);
                setQuickFilter('all');
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13.5px] font-medium border transition-colors ${
                active
                  ? 'bg-white/10 text-white border-white/15'
                  : 'border-transparent text-zinc-300 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon
                  className={`w-4 h-4 ${
                    item.id === 'starred' && active
                      ? 'text-amber-400 fill-amber-400'
                      : active
                      ? 'text-zinc-200'
                      : 'text-zinc-400'
                  }`}
                />
                <span>{item.label}</span>
              </span>
              {item.count !== null && (
                <span
                  className={`text-[11.5px] tabular-nums ${
                    item.count === 0
                      ? 'text-zinc-500'
                      : item.id === 'starred'
                      ? 'text-amber-300 font-semibold'
                      : active
                      ? 'text-white font-semibold'
                      : 'text-zinc-400 font-medium'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="my-3 border-t border-white/10" />

      <div className="flex-1 overflow-y-auto">
        <p className="px-3 mb-2 text-[12px] font-semibold text-zinc-400 tracking-wide">ตัวกรองด่วน</p>
        <div className="space-y-0.5">
          {[
            { id: 'all' as QuickFilterType, label: 'ทั้งหมด', icon: CheckCircle2, count: filterCounts.all },
            { id: 'image' as QuickFilterType, label: 'รูปภาพ', icon: ImageIcon, count: filterCounts.image },
            { id: 'video' as QuickFilterType, label: 'วิดีโอ', icon: Video, count: filterCounts.video },
            { id: 'audio' as QuickFilterType, label: 'เสียง', icon: Music, count: filterCounts.audio },
            { id: 'file' as QuickFilterType, label: 'ไฟล์เอกสาร', icon: FileText, count: filterCounts.file },
            { id: 'link' as QuickFilterType, label: 'ลิงก์', icon: Link2, count: filterCounts.link },
            { id: 'task' as QuickFilterType, label: 'รายการงาน', icon: CheckSquare, count: filterCounts.task },
          ].map((f) => {
            const Icon = f.icon;
            const active = quickFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setQuickFilter(f.id);
                  if (nav === 'archive' || nav === 'trash') setNav('home');
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] border transition-colors ${
                  active
                    ? 'bg-white/10 text-white border-white/15 font-semibold'
                    : 'border-transparent text-zinc-300 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-zinc-200' : 'text-zinc-500'}`} />
                  {f.label}
                </span>
                <span
                  className={`text-[12px] tabular-nums ${
                    active ? 'text-white font-semibold' : 'text-zinc-500'
                  }`}
                >
                  {f.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Show Google Login / Drive Connect Card ONLY when not yet fully connected */}
      {(!authUser || !driveConnected) && (
        <div className="mt-4 rounded-2xl p-3.5 bg-gradient-to-br from-zinc-900/95 via-[#12141A] to-zinc-950 border border-white/15">
          <div className="flex items-center gap-2 mb-1">
            {authUser ? (
              <Cloud className="w-4 h-4 text-zinc-100" />
            ) : (
              <CloudOff className="w-4 h-4 text-zinc-200" />
            )}
            <span className="font-bold text-[13px] text-zinc-100">
              {authUser ? 'เชื่อมต่อ Google Drive' : 'ซิงค์ข้ามมือถือ-คอม'}
            </span>
          </div>
          <p className="text-[11px] text-zinc-400 mb-3">
            {authUser
              ? 'เชื่อมสิทธิ์ Drive เพื่ออัปโหลดคลิปใหญ่ข้ามเครื่อง'
              : 'ล็อกอิน Google + Drive เพื่อเปิดดูได้ทุกเครื่อง'}
          </p>
          <button
            type="button"
            onClick={() => {
              if (authUser && !driveConnected) handleGoogleLogin();
              else setAuthModalOpen(true);
              setMobileMenuOpen(false);
            }}
            className="w-full py-2 px-3 rounded-xl bg-white text-zinc-950 border border-white/20 text-[12px] font-semibold flex items-center justify-center gap-2 shadow-sm hover:bg-zinc-200 transition-colors"
          >
            <GoogleIcon className="w-4 h-4" />
            {authUser ? 'เชื่อมต่อ Google Drive' : 'ล็อกอินด้วย Google'}
          </button>
        </div>
      )}

      {/* Compact single-row Sidebar Footer (keeps Quick Filters uncluttered) */}
      <div className="mt-3 pt-2.5 border-t border-white/[0.08] flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => {
            setVersionModalOpen(true);
            setMobileMenuOpen(false);
          }}
          title="ดูรายละเอียดเวอร์ชั่นและประวัติการอัปเดต"
          className="px-2 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[11px] font-semibold text-zinc-300 inline-flex items-center gap-1.5 transition-colors"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          {PINORA_VERSION}
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setCloudShareModal({ open: true, tab: 'manage', target: null });
              setMobileMenuOpen(false);
            }}
            title="จัดการลิงก์ที่แชร์"
            aria-label="จัดการลิงก์ที่แชร์"
            className="px-2 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[11px] text-zinc-300 inline-flex items-center gap-1 transition-colors"
          >
            <Share2 className="w-3.5 h-3.5 text-cyan-400" />
            <span>แชร์</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAiSettingsOpen(true);
              setMobileMenuOpen(false);
            }}
            title="ตั้งค่า Pinora AI (Gemini)"
            aria-label="ตั้งค่า Pinora AI"
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
              hasGeminiKey
                ? 'bg-sky-500/15 hover:bg-sky-500/25 border-sky-400/30 text-sky-200'
                : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/10 text-zinc-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            <span>AI</span>
          </button>
        </div>
      </div>
    </div>
  );

  // --------------------------------------------------------------------------
  // MAIN RENDER
  // --------------------------------------------------------------------------

  const storageCircleRadius = 25;
  const storageCircumference = 2 * Math.PI * storageCircleRadius;
  const storageDashOffset =
    storageCircumference - (heroStats.storagePct / 100) * storageCircumference;

  return (
    <div
      className="min-h-screen w-full text-zinc-100 flex relative overflow-x-hidden transition-colors duration-300"
      style={{
        background:
          'radial-gradient(circle at 84% 6%, var(--pinora-glow-1) 0%, transparent 42%), radial-gradient(circle at 12% 88%, var(--pinora-glow-2) 0%, transparent 45%), var(--pinora-bg)',
      }}
    >
      <aside
        className="hidden lg:flex w-[234px] shrink-0 backdrop-blur-xl border-r border-white/10 sticky top-0 h-screen transition-colors duration-300"
        style={{ backgroundColor: 'var(--pinora-sidebar)' }}
      >
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-[256px] max-w-[82vw] bg-[#0C0D11] h-full shadow-2xl border-r border-white/10 z-10">
            <button
              type="button"
              aria-label="ปิดเมนู"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-3 p-1.5 rounded-lg text-zinc-500 hover:bg-white/[0.07]"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className="sticky top-0 z-40 px-4 sm:px-6 lg:px-8 py-3.5 backdrop-blur-xl border-b border-white/[0.06] flex items-center justify-between gap-3 transition-colors duration-300"
          style={{ backgroundColor: 'var(--pinora-header)' }}
        >
          <div className="flex items-center gap-2.5 flex-1 max-w-xl relative">
            <button
              type="button"
              aria-label="เปิดเมนู"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-zinc-900/90 border border-white/10 text-zinc-300 shadow-sm"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1" data-pinora-popover="true">
              <Search className="w-4 h-4 text-zinc-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาทุกอย่าง... (Ctrl + K)"
                className="w-full pl-11 pr-9 py-2.5 rounded-full bg-zinc-900/90 border border-white/10 text-[13.5px] text-zinc-100 placeholder:text-zinc-500 shadow-[0_4px_20px_rgba(0,0,0,0.45)] focus:outline-none focus:ring-2 focus:ring-white/25 focus:border-white/30 transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="ล้างคำค้นหา"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-500 hover:bg-white/[0.07]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {searchFocused && searchQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-12 bg-[#121318] rounded-2xl shadow-2xl border border-white/15 p-2 z-40">
                  <div className="px-3 py-1 text-[11px] font-semibold text-zinc-500">
                    ผลการค้นหาทันที ({instantSearchHits.length})
                  </div>
                  {instantSearchHits.length === 0 ? (
                    <div className="px-3 py-4 text-center text-[13px] text-zinc-500">
                      ไม่พบข้อมูลที่ตรงกับ "{searchQuery}"
                    </div>
                  ) : (
                    instantSearchHits.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        onMouseDown={() => {
                          if (hit.looseItem) {
                            openItemViewer(hit.looseItem, looseItems);
                          } else {
                            setSelectedBoardId(hit.boardId);
                          }
                          setSearchFocused(false);
                        }}
                        className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.07] flex items-center justify-between text-left"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-zinc-100 truncate">{hit.label}</p>
                          <p className="text-[11px] text-zinc-500 truncate">{hit.sub}</p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Quick Open My-Personal-Space (Studio OS) in Popup — hidden when already embedded inside Studio OS */}
            {typeof window !== 'undefined' && window.self === window.top && (
              <button
                type="button"
                onClick={() =>
                  setStudioPopup({
                    url: getMpsAppUrl(),
                    sourceBoardId: selectedBoardId || '__loose__',
                    savedCount: 0,
                    saving: false,
                  })
                }
                title="เปิด My-Personal-Space (Studio OS) แบบป๊อปอัป"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-[12px] font-semibold border border-cyan-400/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 transition-all"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Studio OS</span>
              </button>
            )}

            {/* Primary Google Sign-In / Sync Status Pill with Service Scope Popover */}
            <div className="relative" data-pinora-popover="true">
              <button
                type="button"
                onClick={() => {
                  if (!authUser) {
                    setAuthModalOpen(true);
                    return;
                  }
                  setThemeMenuOpen(false);
                  setNotifOpen(false);
                  setProfileMenuOpen(false);
                  setGoogleSyncMenuOpen((v) => !v);
                }}
                className={`relative inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-[12.5px] font-semibold border shadow-sm transition-all ${
                  authUser
                    ? googleScopesStatus && googleScopesStatus.missingCount > 0
                      ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                      : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/25'
                    : 'bg-white/10 border-white/20 text-zinc-100 hover:bg-white/15'
                }`}
              >
                {authUser ? (
                  <>
                    <Cloud className="w-4 h-4" />
                    <span className="hidden sm:inline">
                      {syncStatus === 'syncing'
                        ? 'กำลังซิงค์...'
                        : googleScopesStatus && googleScopesStatus.missingCount > 0
                        ? `อัปเดตสิทธิ์ Google (${5 - googleScopesStatus.missingCount}/5)`
                        : 'ซิงค์ Google แล้ว'}
                    </span>
                    {googleScopesStatus && googleScopesStatus.missingCount > 0 && (
                      <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                    )}
                  </>
                ) : (
                  <>
                    <GoogleIcon className="w-4 h-4" />
                    <span className="hidden sm:inline">เข้าสู่ระบบด้วย Google</span>
                  </>
                )}
              </button>

              {authUser && googleSyncMenuOpen && (
                <div className="fixed sm:absolute right-3 sm:right-0 top-[62px] sm:top-[calc(100%+8px)] w-72 max-w-[calc(100vw-24px)] rounded-2xl bg-[#13151B]/95 backdrop-blur-xl border border-white/15 shadow-2xl p-3.5 z-[80] space-y-3">
                  <div className="space-y-0.5 pb-2 border-b border-white/10">
                    <div className="text-[13px] font-bold text-white flex items-center justify-between gap-2">
                      <span>การเชื่อมต่อ Google</span>
                      <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-300 tabular-nums">
                        {googleScopesStatus
                          ? `${5 - googleScopesStatus.missingCount}/5 บริการ`
                          : 'กำลังตรวจ...'}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-zinc-400 truncate">{authUser.email}</p>
                  </div>

                  <div className="space-y-1.5">
                    {(
                      [
                        { key: 'drive', label: 'Google Drive', desc: 'อัปโหลดและซิงค์ไฟล์' },
                        { key: 'sheets', label: 'Google Sheets', desc: 'ดูตารางคำตอบในแอป' },
                        { key: 'forms', label: 'Google Forms', desc: 'ดูคำถามและคำตอบ /edit' },
                        { key: 'docs', label: 'Google Docs', desc: 'อ่านเอกสารในแอป' },
                        { key: 'slides', label: 'Google Slides', desc: 'ดูสไลด์ในแอป' },
                      ] as const
                    ).map((svc) => {
                      const ok = googleScopesStatus ? googleScopesStatus[svc.key] : false;
                      return (
                        <div
                          key={svc.key}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.07]"
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-medium text-zinc-100">{svc.label}</div>
                            <div className="text-[10.5px] text-zinc-500">{svc.desc}</div>
                          </div>
                          <span
                            className={`shrink-0 text-[10.5px] font-semibold px-2 py-0.5 rounded-full ${
                              !googleScopesStatus
                                ? 'bg-white/[0.06] text-zinc-400'
                                : ok
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {!googleScopesStatus ? '...' : ok ? 'เชื่อมแล้ว' : 'ยังไม่อนุญาต'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5 pt-1">
                    {(!driveConnected || (googleScopesStatus && googleScopesStatus.missingCount > 0)) && (
                      <button
                        type="button"
                        onClick={() => {
                          setGoogleSyncMenuOpen(false);
                          void handleGoogleLogin('workspace');
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        เชื่อมต่อสิทธิ์ทั้งหมดในครั้งเดียว
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setGoogleSyncMenuOpen(false);
                        handleManualSync();
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-100 text-[12px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      ซิงค์ข้อมูลตอนนี้
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGoogleSyncMenuOpen(false);
                        setStorageModalOpen(true);
                      }}
                      className="w-full px-3 py-1.5 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] text-[11.5px] font-medium transition-colors"
                    >
                      จัดการพื้นที่ Google Drive
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Theme Switcher */}
            <div className="relative" data-pinora-popover="true">
              <button
                type="button"
                aria-label="เปลี่ยนธีมหน้าเว็บ"
                title="เปลี่ยนธีมหน้าเว็บ"
                onClick={() => {
                  setThemeMenuOpen(!themeMenuOpen);
                  setNotifOpen(false);
                  setProfileMenuOpen(false);
                  setOpenMenuBoardId(null);
                }}
                className="relative w-10 h-10 rounded-full bg-zinc-900/90 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800/90 shadow-sm transition-colors"
              >
                <Palette className="w-[18px] h-[18px]" />
              </button>

              {themeMenuOpen && (
                <div className="absolute right-0 top-12 w-64 max-w-[calc(100vw-1.5rem)] bg-[#121318]/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/10 p-2.5 z-40">
                  <div className="px-2 py-1.5 mb-1 flex items-center justify-between">
                    <span className="font-semibold text-[13px] text-zinc-100">ธีมหน้าเว็บ</span>
                    <span className="text-[11px] text-zinc-500">บันทึกอัตโนมัติ</span>
                  </div>
                  <div className="space-y-1">
                    {THEME_OPTIONS.map((t) => {
                      const isSelected = theme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setTheme(t.id);
                            setThemeMenuOpen(false);
                            showToast(`เปลี่ยนเป็นธีม${t.label}แล้ว`);
                          }}
                          className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors border ${
                            isSelected
                              ? 'bg-white/10 border-white/15 text-white'
                              : 'border-transparent hover:bg-white/[0.06] text-zinc-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-6 h-6 rounded-full border border-white/20 shrink-0 flex items-center justify-center shadow-inner"
                              style={{ backgroundColor: t.swatchBg }}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: t.swatchAccent }}
                              />
                            </span>
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold leading-tight truncate">
                                {t.label}
                              </div>
                              <div className="text-[10.5px] text-zinc-500 truncate">
                                {t.subtitle}
                              </div>
                            </div>
                          </div>
                          {isSelected && <Check className="w-4 h-4 shrink-0 text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Notifications */}
            <div className="relative" data-pinora-popover="true">
              <button
                type="button"
                aria-label="การแจ้งเตือน"
                onClick={() => {
                  setNotifOpen(!notifOpen);
                  setThemeMenuOpen(false);
                  setProfileMenuOpen(false);
                  setOpenMenuBoardId(null);
                }}
                className="relative w-10 h-10 rounded-full bg-zinc-900/90 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800/90 shadow-sm"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#07080A]">
                    {unreadNotifications}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-12 w-80 max-w-[90vw] bg-[#121318]/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/10 p-3 z-40">
                  <div className="flex items-center justify-between mb-2 px-1">
                    <span className="font-semibold text-[13.5px] text-zinc-100">การแจ้งเตือน</span>
                    {state.notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateState((prev) => ({
                            ...prev,
                            notifications: prev.notifications.map((n) => ({ ...n, read: true })),
                          }))
                        }
                        className="text-[11.5px] text-zinc-200 hover:underline"
                      >
                        อ่านทั้งหมด
                      </button>
                    )}
                  </div>
                  {state.notifications.length === 0 ? (
                    <p className="text-center text-[12.5px] text-zinc-500 py-5">ยังไม่มีการแจ้งเตือน</p>
                  ) : (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {state.notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-xl text-[12.5px] ${
                            n.read ? 'bg-zinc-900/60 text-zinc-400' : 'bg-white/[0.06] text-zinc-200'
                          }`}
                        >
                          <p className="leading-snug">{n.text}</p>
                          <p className="text-[11px] text-zinc-500 mt-1">{n.time}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Profile Dropdown */}
            <div className="relative" data-pinora-popover="true">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(!profileMenuOpen);
                  setNotifOpen(false);
                  setThemeMenuOpen(false);
                  setOpenMenuBoardId(null);
                }}
                className="flex items-center gap-1.5 p-1 pr-2.5 rounded-full bg-zinc-900/90 border border-white/10 hover:bg-zinc-800/90 shadow-sm"
              >
                {displayAvatarUrl && !avatarError ? (
                  <img
                    src={displayAvatarUrl}
                    alt={displayAccountName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="w-8 h-8 rounded-full object-cover ring-1 ring-white/20"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-zinc-100 to-zinc-400 text-zinc-950 flex items-center justify-center">
                    <UserIcon className="w-4 h-4" />
                  </div>
                )}
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 top-12 w-60 max-w-[calc(100vw-1.5rem)] bg-[#121318]/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/10 py-2 z-40 text-[13px]">
                  <div className="px-3.5 py-2 border-b border-white/[0.08]">
                    <p className="font-semibold text-zinc-100 truncate">{displayAccountName}</p>
                    <p className="text-[11px] text-zinc-500 truncate">
                      {authUser ? authUser.email : 'ยังไม่ได้ล็อกอิน (เก็บในเครื่อง)'}
                    </p>
                  </div>

                  {!authUser && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditProfileName(state.profile.displayName);
                        setProfileEditOpen(true);
                        setProfileMenuOpen(false);
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      <Pencil className="w-4 h-4" /> แก้ไขชื่อโปรไฟล์
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setThemeMenuOpen(true);
                      setProfileMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <span className="flex items-center gap-2.5">
                      <Palette className="w-4 h-4" /> ธีมหน้าเว็บ
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {THEME_OPTIONS.find((t) => t.id === theme)?.label}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAuthModalOpen(true);
                      setProfileMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <GoogleIcon className="w-4 h-4" /> {authUser ? 'สถานะซิงค์บัญชี Google' : 'ล็อกอินด้วย Google'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      openPrivateSpace();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <span className="flex items-center gap-2.5">
                      {privateUnlocked ? <Unlock className="w-4 h-4 text-zinc-400" /> : <Lock className="w-4 h-4 text-zinc-400" />}
                      พื้นที่ส่วนตัว
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setAiSettingsOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <span className="flex items-center gap-2.5">
                      <Sparkles className="w-4 h-4 text-sky-400" /> ตั้งค่า Pinora AI (Gemini)
                    </span>
                    <span
                      className={`text-[10.5px] font-semibold ${
                        hasGeminiKey ? 'text-emerald-400' : 'text-zinc-500'
                      }`}
                    >
                      {hasGeminiKey ? 'พร้อมใช้' : 'ใส่ Key'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setCloudShareModal({ open: true, tab: 'manage', target: null });
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <span className="flex items-center gap-2.5">
                      <Share2 className="w-4 h-4 text-cyan-400" /> จัดการลิงก์แชร์
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setVersionModalOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <span className="flex items-center gap-2.5">
                      <Sparkles className="w-4 h-4 text-emerald-400" /> รายละเอียดเวอร์ชั่น
                    </span>
                    <span className="text-[11px] text-zinc-500">{PINORA_VERSION}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportJSON}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <Download className="w-4 h-4" /> สำรองข้อมูล (ส่งออกไฟล์)
                  </button>

                  <button
                    type="button"
                    onClick={() => fileImportRef.current?.click()}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <FileUp className="w-4 h-4" /> นำเข้าข้อมูลสำรอง
                  </button>

                  {authUser && (
                    <>
                      <div className="my-1 border-t border-white/[0.08]" />
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          setConfirmDelete({
                            title: 'ยืนยันออกจากระบบ?',
                            description:
                              'ข้อมูลที่ซิงค์บนคลาวด์และ Google Drive จะยังปลอดภัยเหมือนเดิม และระบบจะล้างแคชรูป/วิดีโอในเครื่องนี้ให้อัตโนมัติ',
                            confirmLabel: 'ออกจากระบบ',
                            onConfirm: () => {
                              void handleSignOut();
                            },
                          });
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-rose-400 hover:bg-rose-500/15"
                      >
                        <LogOut className="w-4 h-4" /> ออกจากระบบ
                      </button>
                    </>
                  )}
                </div>
              )}
              <input
                ref={fileImportRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={handleImportJSON}
              />
            </div>
          </div>
        </header>

        <main
          onDragOver={(e) => {
            if (!draggingLooseItem) return;
            const targetLooseId =
              nav === 'private' && privateUnlocked ? PRIVATE_LOOSE_BOARD_ID : LOOSE_BOARD_ID;
            if (draggingLooseItem.sourceBoardId === targetLooseId) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }}
          onDrop={(e) => {
            if (!draggingLooseItem) return;
            const targetLooseId =
              nav === 'private' && privateUnlocked ? PRIVATE_LOOSE_BOARD_ID : LOOSE_BOARD_ID;
            if (draggingLooseItem.sourceBoardId === targetLooseId) return;
            e.preventDefault();
            const payload = draggingLooseItem;
            setDraggingLooseItem(null);
            setDragOverBoardId(null);
            const srcBoard = state.boards.find((b) => b.id === payload.sourceBoardId);
            const srcPrivate =
              payload.sourceBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(srcBoard?.isPrivate);
            const dstPrivate = targetLooseId === PRIVATE_LOOSE_BOARD_ID;
            if (srcPrivate !== dstPrivate) {
              setConfirmDelete({
                title: dstPrivate
                  ? 'ย้ายรายการเข้าพื้นที่ส่วนตัว (นอกบอร์ด)?'
                  : 'นำรายการออกจากพื้นที่ส่วนตัวมาไว้หน้าหลัก (นอกบอร์ด)?',
                description: dstPrivate
                  ? 'รายการนี้จะถูกซ่อนไว้ในพื้นที่ส่วนตัวและต้องใช้รหัสผ่านในการเข้าดู'
                  : 'รายการนี้จะกลับมาแสดงที่หน้าหลัก (นอกบอร์ด) ตามปกติ',
                confirmLabel: dstPrivate ? 'ย้ายเข้าส่วนตัว' : 'นำออกจากส่วนตัว',
                variant: 'primary',
                icon: dstPrivate ? 'lock' : 'unlock',
                onConfirm: () =>
                  handleBulkMoveBoardItems(payload.sourceBoardId, [payload.itemId], targetLooseId),
              });
            } else {
              handleBulkMoveBoardItems(payload.sourceBoardId, [payload.itemId], targetLooseId);
            }
          }}
          className="flex-1 px-4 sm:px-6 lg:px-8 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:pb-10 space-y-6"
        >
          {nav === 'home' && quickFilter === 'all' && !searchQuery.trim() && (
            <section
              data-keep-dark="true"
              className="relative rounded-[26px] overflow-hidden bg-[#050507] border border-white/15 shadow-[0_16px_48px_rgba(0,0,0,0.65)] min-h-[196px] flex flex-col md:flex-row items-stretch md:items-center justify-between p-6 sm:p-7 gap-5"
            >
              <img
                src="./kirito-hero.jpg"
                alt="Pinora Hero"
                className="pointer-events-none absolute inset-y-0 right-0 w-full md:w-[58%] h-full object-cover object-[center_24%] opacity-85"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#050507] via-[#050507]/85 to-[#050507]/20" />

              <div className="relative z-10 max-w-md">
                <h1 className="text-2xl sm:text-[32px] font-bold text-white tracking-tight leading-tight">
                  ยินดีต้อนรับ, {displayAccountName}!
                </h1>
                <p className="text-zinc-300 text-[15px] sm:text-[16px] mt-1 font-normal">
                  เก็บทุกสิ่งที่น่าสนใจ ไว้ในที่เดียว
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCreateBoardOpen(true)}
                    className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-full bg-white text-zinc-950 font-semibold text-[13px] sm:text-[13.5px] shadow-[0_0_24px_rgba(255,255,255,0.22)] hover:bg-zinc-200 active:scale-[0.98] transition-all"
                  >
                    <span className="w-5 h-5 rounded-full bg-zinc-950 text-white flex items-center justify-center">
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    </span>
                    สร้างบอร์ดใหม่
                  </button>
                  <button
                    type="button"
                    onClick={() => openUniversalSave()}
                    className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white font-semibold text-[13px] sm:text-[13.5px] hover:bg-white/25 active:scale-[0.98] transition-all"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    อัปไฟล์ / บันทึกด่วน
                  </button>
                  {!authUser && (
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/15 backdrop-blur-md border border-white/30 text-white font-medium text-[13px] hover:bg-white/25 transition-all"
                    >
                      <GoogleIcon className="w-4 h-4 bg-white rounded-full p-0.5" />
                      ซิงค์ด้วย Google
                    </button>
                  )}
                </div>
              </div>

              <div className="relative z-10 bg-[#0D0E12]/80 backdrop-blur-xl rounded-2xl p-3 sm:px-5 sm:py-4 border border-white/15 shadow-2xl grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-5 items-stretch sm:items-center">
                <div className="flex flex-col items-start justify-center rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 sm:bg-transparent sm:border-0 sm:rounded-none sm:p-0">
                  <div className="w-7 h-7 rounded-lg bg-white/10 text-zinc-200 flex items-center justify-center mb-1.5">
                    <Bookmark className="w-4 h-4 fill-white/15" />
                  </div>
                  <div className="text-[17px] sm:text-[19px] font-bold text-zinc-100 leading-none tabular-nums">
                    {heroStats.boardsCount}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">บอร์ดทั้งหมด</div>
                </div>

                <button
                  type="button"
                  onClick={() => setStorageModalOpen(true)}
                  className="flex flex-col items-start justify-center min-w-0 rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 sm:bg-transparent sm:border-0 sm:border-l sm:border-white/10 sm:rounded-none sm:pl-4 sm:py-1 sm:-my-1 sm:pr-2 hover:bg-white/[0.06] transition-colors text-left cursor-pointer"
                  title="คลิกเพื่อดูรายละเอียดพื้นที่เก็บข้อมูล"
                >
                  <div className="w-7 h-7 rounded-lg bg-white/10 text-zinc-200 flex items-center justify-center mb-1.5">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div className="text-[15px] sm:text-[17px] font-bold text-zinc-100 leading-none whitespace-nowrap tabular-nums">
                    {heroStats.usedLabel}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">ขนาดไฟล์รวม</div>
                </button>

                <div className="flex flex-col items-start justify-center rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 sm:bg-transparent sm:border-0 sm:border-l sm:border-white/10 sm:rounded-none sm:pl-4 sm:py-0">
                  <div className="w-7 h-7 rounded-lg bg-white/10 text-zinc-100 flex items-center justify-center mb-1.5">
                    <Check className="w-4 h-4 stroke-[3]" />
                  </div>
                  <div className="text-[17px] sm:text-[19px] font-bold text-zinc-100 leading-none tabular-nums">
                    {heroStats.completedCount}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">งานเสร็จแล้ว</div>
                </div>

                <button
                  type="button"
                  onClick={() => setStorageModalOpen(true)}
                  className="flex flex-col items-start sm:items-center justify-center rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 sm:bg-transparent sm:border-0 sm:border-l sm:border-white/10 sm:rounded-none sm:pl-4 sm:py-1 sm:-my-1 sm:pr-1 hover:bg-white/[0.06] transition-colors text-left sm:text-center cursor-pointer"
                  title={`${heroStats.quotaTooltip} (คลิกเพื่อดูรายละเอียด)`}
                >
                  {/* Mobile: matches the exact left-aligned icon -> bold value -> label rhythm of the other 3 cards */}
                  <div className="sm:hidden flex flex-col items-start">
                    <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center mb-1.5">
                      <svg className="w-5 h-5 -rotate-90" viewBox="0 0 60 60">
                        <circle
                          cx="30"
                          cy="30"
                          r={storageCircleRadius}
                          fill="none"
                          stroke="rgba(255,255,255,0.2)"
                          strokeWidth="7"
                        />
                        <circle
                          cx="30"
                          cy="30"
                          r={storageCircleRadius}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="7"
                          strokeLinecap="round"
                          strokeDasharray={storageCircumference}
                          strokeDashoffset={storageDashOffset}
                        />
                      </svg>
                    </div>
                    <div className="text-[17px] font-bold text-zinc-100 leading-none tabular-nums">
                      {heroStats.storagePct}%
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-1 whitespace-nowrap">
                      {heroStats.quotaCaption}
                    </div>
                  </div>
                  {/* Desktop: full circular ring */}
                  <div className="hidden sm:flex flex-col items-center">
                    <div className="relative w-14 h-14 flex items-center justify-center">
                      <svg className="w-14 h-14 -rotate-90" viewBox="0 0 60 60">
                        <circle
                          cx="30"
                          cy="30"
                          r={storageCircleRadius}
                          fill="none"
                          stroke="rgba(255,255,255,0.14)"
                          strokeWidth="5"
                        />
                        <circle
                          cx="30"
                          cy="30"
                          r={storageCircleRadius}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="5"
                          strokeLinecap="round"
                          strokeDasharray={storageCircumference}
                          strokeDashoffset={storageDashOffset}
                        />
                      </svg>
                      <span className="absolute text-[12px] font-bold text-zinc-100 tabular-nums">
                        {heroStats.storagePct}%
                      </span>
                    </div>
                    <span className="text-[10.5px] text-zinc-400 -mt-0.5 whitespace-nowrap">
                      {heroStats.quotaCaption}
                    </span>
                  </div>
                </button>
              </div>
            </section>
          )}

          {(nav !== 'home' || quickFilter !== 'all' || searchQuery.trim()) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-zinc-100 flex items-center gap-2">
                  {nav === 'private' && quickFilter === 'all' && <Lock className="w-5 h-5 text-zinc-300" />}
                  {quickFilter !== 'all'
                    ? `ตัวกรอง: ${{ image: 'รูปภาพ', video: 'วิดีโอ', audio: 'เสียง', file: 'ไฟล์เอกสาร', link: 'ลิงก์', task: 'รายการงาน', all: 'ทั้งหมด' }[quickFilter]}`
                    : nav === 'private'
                    ? 'พื้นที่ส่วนตัว'
                    : nav === 'boards'
                    ? 'บอร์ดของฉัน'
                    : nav === 'starred'
                    ? 'รายการโปรด'
                    : nav === 'shared'
                    ? 'แชร์กับฉัน'
                    : nav === 'archive'
                    ? 'คลังเก็บถาวร'
                    : nav === 'trash'
                    ? 'ถังขยะ'
                    : `ผลการค้นหา "${searchQuery}"`}
                </h2>
                <p className="text-[12.5px] text-zinc-400">
                  {quickFilter !== 'all'
                    ? `พบ ${filteredFlatItems.length} รายการจากทุกบอร์ด`
                    : nav === 'private'
                    ? `แสดง ${visibleBoards.length} บอร์ด • ${visiblePrivateLooseItems.length} ไฟล์นอกบอร์ด • ${
                        privateAutoLockMinutes > 0
                          ? `ล็อกอัตโนมัติใน ${privateAutoLockMinutes} นาที`
                          : 'ล็อกเมื่อปิดแอป/รีเฟรช'
                      }`
                    : nav === 'trash'
                    ? `บอร์ด ${visibleBoards.length} รายการ • ไฟล์และรายการ ${visibleTrashedItems.length} รายการ`
                    : `แสดง ${visibleBoards.length} บอร์ด`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {nav === 'private' && quickFilter === 'all' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setNewBoardIsPrivate(true);
                        setCreateBoardOpen(true);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-white hover:bg-zinc-200 text-zinc-950 text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      สร้างบอร์ดส่วนตัว
                    </button>
                    <button
                      type="button"
                      onClick={() => openUniversalSave(PRIVATE_LOOSE_BOARD_ID)}
                      className="px-3.5 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/20 border border-white/15 text-[12.5px] font-medium text-zinc-100 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      อัปไฟล์ / บันทึกด่วน
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPrivateAutoLockDraft(privateAutoLockMinutes);
                        setPrivateCurrentPassInput('');
                        setPrivatePassInput('');
                        setPrivatePassConfirm('');
                        setPrivatePassError(null);
                        setShowPrivatePass(false);
                        setPrivateModalMode('settings');
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/15 border border-white/15 text-[12.5px] font-medium text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      ตั้งค่ารหัส / เวลา
                    </button>
                    <button
                      type="button"
                      onClick={() => lockPrivateSpace(true)}
                      className="px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-rose-500/20 border border-white/15 hover:border-rose-500/30 text-[12.5px] font-medium text-zinc-200 hover:text-rose-200 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      ล็อกทันที
                    </button>
                  </>
                )}
                {nav === 'trash' && quickFilter === 'all' && (
                  <div className="w-48">
                    <CustomSelect
                      value={String(trashRetentionDays)}
                      onChange={(val) => {
                        const days = Number(val);
                        updateState((prev) => ({
                          ...prev,
                          trashRetentionDays: Number.isFinite(days) ? days : 30,
                        }));
                        showToast(
                          days <= 0
                            ? 'ปิดการลบอัตโนมัติในถังขยะแล้ว'
                            : `ตั้งลบอัตโนมัติในถังขยะเป็น ${days} วันแล้ว`
                        );
                      }}
                      options={TRASH_RETENTION_OPTIONS}
                    />
                  </div>
                )}
                {nav === 'trash' &&
                  quickFilter === 'all' &&
                  (visibleBoards.length > 0 || visibleTrashedItems.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        const totalBoards = visibleBoards.length;
                        const totalItems = visibleTrashedItems.length;
                        setConfirmDelete({
                          title: 'ยืนยันล้างถังขยะทั้งหมด?',
                          description: `บอร์ด ${totalBoards} รายการ และไฟล์/รายการ ${totalItems} รายการในถังขยะจะถูกลบถาวร รวมถึงไฟล์ต้นฉบับใน Google Drive / คลาวด์ด้วย (ไม่สามารถกู้คืนได้)`,
                          confirmLabel: 'ล้างถังขยะทั้งหมด',
                          onConfirm: () => emptyTrash(),
                        });
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[12.5px] font-medium text-rose-300 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      ล้างถังขยะทั้งหมด
                    </button>
                  )}
                {quickFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setQuickFilter('all')}
                    className="px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-[12.5px] font-medium text-zinc-100 hover:bg-white/20"
                  >
                    กลับไปดูบอร์ดทั้งหมด
                  </button>
                )}
              </div>
            </div>
          )}

          {quickFilter !== 'all' ? (
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredFlatItems.length === 0 ? (
                <div className="col-span-full bg-[#111216]/80 rounded-2xl p-10 text-center border border-white/10">
                  <p className="text-zinc-400 text-sm">ยังไม่มีรายการในหมวดหมู่นี้</p>
                  <button
                    type="button"
                    onClick={() => openUniversalSave()}
                    className="mt-3 px-4 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
                  >
                    + บันทึกรายการแรก
                  </button>
                </div>
              ) : (
                filteredFlatItems.map((entry, idx) =>
                  entry.task ? (
                    <div
                      key={`${entry.board.id}-${entry.task.id}`}
                      className="bg-zinc-900/90 rounded-2xl p-4 border border-white/10 shadow-sm flex items-start gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => toggleChecklist(entry.board.id, entry.task!.id)}
                        className="flex items-start gap-2.5 text-left flex-1"
                      >
                        <span
                          className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                            entry.task.done
                              ? 'bg-white text-zinc-950'
                              : 'border-2 border-white/25 bg-zinc-900'
                          }`}
                        >
                          {entry.task.done && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <div>
                          <p
                            className={`text-[13.5px] font-medium ${
                              entry.task.done ? 'line-through text-zinc-500' : 'text-zinc-100'
                            }`}
                          >
                            {entry.task.text}
                          </p>
                          <p className="text-[11.5px] text-zinc-200 mt-1">{entry.board.title}</p>
                        </div>
                      </button>
                    </div>
                  ) : entry.item ? (
                    <div
                      key={`${entry.board.id}-${entry.item.id}-${idx}`}
                      onClick={() => setViewerItem(entry.item!)}
                      className="bg-[#111216]/90 rounded-2xl p-3.5 border border-white/10 shadow-sm hover:border-white/25 transition-all cursor-pointer flex flex-col justify-between"
                    >
                      {entry.item.thumbnail && (
                        <div className="relative rounded-xl overflow-hidden aspect-[16/10] mb-2.5 bg-white/[0.07]">
                          <SmartThumb
                            src={entry.item.thumbnail}
                            referer={entry.item.mediaReferer || entry.item.url}
                            driveFileId={entry.item.driveFileId}
                            userId={authUser?.id}
                            alt={entry.item.title}
                            className="w-full h-full object-cover"
                            fallback={
                              <div className="w-full h-full flex items-center justify-center text-zinc-500">
                                {entry.item.type === 'video' ? <Video className="w-6 h-6" /> : entry.item.type === 'file' ? <FileText className="w-6 h-6" /> : <Link2 className="w-6 h-6" />}
                              </div>
                            }
                          />
                          {entry.item.mediaItems && entry.item.mediaItems.length > 1 && (
                            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/75 text-[10px] font-semibold text-white inline-flex items-center gap-1">
                              <Layers className="w-2.5 h-2.5" /> {entry.item.mediaItems.length}
                            </span>
                          )}
                        </div>
                      )}
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-100">
                            {entry.board.title}
                          </span>
                          <span className="text-[11px] text-zinc-500">{entry.item.createdAt}</span>
                        </div>
                        <h4 className="font-semibold text-[13.5px] text-zinc-100 line-clamp-1">
                          {entry.item.title}
                        </h4>
                        <p className="text-[12px] text-zinc-400 line-clamp-2 mt-0.5">
                          {entry.item.subtitle || entry.item.content || entry.item.url}
                        </p>
                      </div>
                    </div>
                  ) : null
                )
              )}
            </section>
          ) : (
            <div
              ref={boardZoneRef}
              className="relative space-y-3"
              style={floatingZoneMinHeight > 0 ? { minHeight: `${floatingZoneMinHeight}px` } : undefined}
            >
              {nav !== 'trash' && nav !== 'archive' && visibleBoards.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {nav === 'home' && (
                      <h3 className="text-[15.5px] font-semibold text-zinc-100">
                        บอร์ดทั้งหมด ({visibleBoards.length})
                      </h3>
                    )}
                    {boardSelectMode && (
                      <span className="text-[12.5px] text-zinc-300 font-medium">
                        เลือกแล้ว {selectedBoardIds.length}/{visibleBoards.length} บอร์ด
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {boardSelectMode ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedBoardIds.length === visibleBoards.length) {
                              setSelectedBoardIds([]);
                            } else {
                              setSelectedBoardIds(visibleBoards.map((b) => b.id));
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-[12px] font-medium text-zinc-100 transition-colors"
                        >
                          {selectedBoardIds.length === visibleBoards.length
                            ? 'ยกเลิกเลือกทั้งหมด'
                            : `เลือกทั้งหมด (${visibleBoards.length})`}
                        </button>
                        <button
                          type="button"
                          disabled={selectedBoardIds.length === 0}
                          onClick={() => {
                            const movingIn = nav !== 'private';
                            setConfirmDelete({
                              title: movingIn
                                ? `ย้าย ${selectedBoardIds.length} บอร์ดเข้าพื้นที่ส่วนตัว?`
                                : `นำ ${selectedBoardIds.length} บอร์ดออกจากพื้นที่ส่วนตัว?`,
                              description: movingIn
                                ? 'บอร์ดที่เลือกจะถูกซ่อนไว้ในพื้นที่ส่วนตัวและต้องใช้รหัสผ่านในการเข้าดู'
                                : 'บอร์ดที่เลือกจะกลับมาแสดงที่หน้าหลักตามปกติ',
                              confirmLabel: movingIn ? 'ย้ายเข้าส่วนตัว' : 'นำออกจากส่วนตัว',
                              variant: 'primary',
                              icon: movingIn ? 'lock' : 'unlock',
                              onConfirm: () => handleBulkToggleBoardsPrivate(movingIn),
                            });
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-[12px] font-medium text-zinc-100 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          {nav === 'private' ? (
                            <>
                              <Unlock className="w-3.5 h-3.5" /> นำออกจากส่วนตัว
                            </>
                          ) : (
                            <>
                              <Lock className="w-3.5 h-3.5" /> ย้ายเข้าส่วนตัว
                            </>
                          )}
                        </button>
                        {nav !== 'private' && (
                          <button
                            type="button"
                            disabled={selectedBoardIds.length === 0}
                            onClick={handleBulkArchiveBoards}
                            className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-[12px] font-medium text-zinc-100 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          >
                            <Archive className="w-3.5 h-3.5" /> เก็บเข้าคลัง
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={selectedBoardIds.length === 0}
                          onClick={() =>
                            setConfirmDelete({
                              title: `ย้าย ${selectedBoardIds.length} บอร์ดไปถังขยะ?`,
                              description:
                                'บอร์ดที่เลือกทั้งหมดจะถูกย้ายไปยังถังขยะก่อน คุณสามารถเข้าไปกู้คืนหรือลบถาวรได้ภายหลัง',
                              confirmLabel: `ย้าย ${selectedBoardIds.length} บอร์ดไปถังขยะ`,
                              onConfirm: () => handleBulkTrashBoards(),
                            })
                          }
                          className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[12px] font-medium text-rose-300 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> ย้ายไปถังขยะ
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBoardSelectMode(false);
                            setSelectedBoardIds([]);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12px] font-semibold transition-colors"
                        >
                          เสร็จสิ้น
                        </button>
                      </>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {floatingWindows.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setFloatingWindows([])}
                            className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-[12px] font-medium text-zinc-300 hover:text-zinc-100 inline-flex items-center gap-1.5 transition-colors"
                            title="ปิดกล่องลอยทั้งหมด"
                          >
                            <X className="w-3.5 h-3.5" /> ปิดกล่องลอย ({floatingWindows.length})
                          </button>
                        )}
                        <div
                          className="inline-flex items-center rounded-xl bg-white/[0.06] border border-white/10 p-0.5 text-[11px]"
                          role="group"
                          aria-label="ปรับขนาดกล่องบอร์ด"
                        >
                          {(
                            [
                              { id: 'sm', label: 'S', title: 'ขนาดเล็ก' },
                              { id: 'md', label: 'M', title: 'ขนาดกลาง' },
                              { id: 'lg', label: 'L', title: 'ขนาดใหญ่' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              title={opt.title}
                              onClick={() => handleChangeBoardCardSize(opt.id)}
                              className={`px-2 py-1 rounded-lg font-semibold transition-colors ${
                                boardCardSize === opt.id
                                  ? 'bg-white text-zinc-950'
                                  : 'text-zinc-400 hover:text-zinc-100'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const pool = selectableBoards.map((b) => b.id);
                            const p0 = pool[0] || LOOSE_BOARD_ID;
                            const p1 = pool[1] || LOOSE_BOARD_ID;
                            const p2 = pool[2] || LOOSE_BOARD_ID;
                            const p3 = pool[3] || LOOSE_BOARD_ID;
                            setWorkspacePanes([p0, p1 === p0 ? LOOSE_BOARD_ID : p1, p2, p3]);
                            setSelectedBoardId(null);
                            setWorkspaceOpen(true);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-[12px] font-medium text-zinc-300 hover:text-zinc-100 inline-flex items-center gap-1.5 transition-colors"
                          title="เปิดหลายบอร์ดพร้อมกันเพื่อลากจัดระเบียบข้ามบอร์ด"
                        >
                          <LayoutGrid className="w-3.5 h-3.5" /> แบ่งจอ
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBoardSelectMode(true);
                            setSelectedBoardIds([]);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-[12px] font-medium text-zinc-300 hover:text-zinc-100 inline-flex items-center gap-1.5 transition-colors"
                        >
                          <CheckSquare className="w-3.5 h-3.5" /> เลือกบอร์ด
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            <section
              ref={boardGridRef}
              onPointerDown={(e) => startMarqueeSelection('boards', e)}
              style={{
                gridTemplateColumns: `repeat(auto-fill, minmax(${
                  boardCardSize === 'sm' ? 185 : boardCardSize === 'lg' ? 310 : 235
                }px, 1fr))`,
              }}
              className={`grid ${
                boardCardSize === 'sm'
                  ? 'gap-2.5 sm:gap-3'
                  : boardCardSize === 'lg'
                  ? 'gap-4 sm:gap-5'
                  : 'gap-3 sm:gap-4'
              } items-start transition-all duration-200 ${
                marqueeBox?.zone === 'boards' ? 'select-none' : ''
              } ${
                floatingWindows.length > 0 && !draggingBoardId
                  ? 'blur-[2.5px] opacity-40 hover:blur-[0.5px] hover:opacity-80'
                  : ''
              }`}
            >
              {visibleBoards.map((board, idx) => renderBoardCard(board, idx))}

              {nav !== 'archive' && nav !== 'trash' && nav !== 'starred' && (
                <div
                  onClick={() => openUniversalSave()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingOver(true);
                  }}
                  onDragLeave={() => setIsDraggingOver(false)}
                  onDrop={handleDropOnCard}
                  className={`hidden sm:flex ${
                    boardCardSize === 'sm'
                      ? 'min-h-[168px]'
                      : boardCardSize === 'lg'
                      ? 'min-h-[224px]'
                      : 'min-h-[200px]'
                  } rounded-[22px] border-2 border-dashed flex-col items-center justify-center p-5 text-center cursor-pointer transition-all duration-200 ${
                    isDraggingOver
                      ? 'border-white/50 bg-white/10 scale-[1.01] shadow-lg'
                      : 'border-white/15 bg-zinc-900/45 hover:bg-zinc-900/75 hover:border-white/30'
                  }`}
                >
                  <div className="w-12 h-12 rounded-full bg-gradient-to-br from-zinc-100 to-zinc-400 text-zinc-950 flex items-center justify-center shadow-lg shadow-white/10 mb-3.5">
                    {isDraggingOver ? (
                      <Upload className="w-5 h-5 animate-bounce" />
                    ) : (
                      <Plus className="w-6 h-6 stroke-[2.5]" />
                    )}
                  </div>
                  <h3 className="font-semibold text-[15px] text-zinc-100">
                    {isDraggingOver ? 'ปล่อยเพื่อบันทึกทันที!' : 'เพิ่มการ์ดใหม่'}
                  </h3>
                  <p className="text-[12.5px] text-zinc-500 mt-1 max-w-[210px]">
                    ลากไฟล์ วางลิงก์ หรือจดโน้ตได้ทันที...
                  </p>
                </div>
              )}

              {visibleBoards.length === 0 && nav === 'home' && !searchQuery.trim() && (
                <div className="md:col-span-1 xl:col-span-3 min-h-[224px] rounded-[22px] bg-[#111216]/80 backdrop-blur-md border border-white/10 p-7 flex flex-col justify-center items-start">
                  <span className="px-3 py-1 rounded-full bg-white/10 text-zinc-100 text-[12px] font-semibold mb-3">
                    เริ่มต้นใช้งาน Pinora
                  </span>
                  <h3 className="text-lg font-bold text-zinc-100">
                    ยังไม่มีบอร์ด — เริ่มสร้างบอร์ดแรกของคุณได้เลย
                  </h3>
                  <p className="text-[13.5px] text-zinc-400 mt-1 max-w-xl">
                    แยกหมวดหมู่ลิงก์ รูปภาพ วิดีโอ ไฟล์ และโน้ตสำคัญไว้เป็นระเบียบ ล็อกอินด้วย Google เพื่อซิงค์ข้ามมือถือและคอมได้ทันที
                  </p>
                  <div className="flex flex-wrap gap-2.5 mt-4">
                    <button
                      type="button"
                      onClick={() => setCreateBoardOpen(true)}
                      className="px-4 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[13px] font-medium shadow-sm hover:brightness-105"
                    >
                      + สร้างบอร์ดแรก
                    </button>
                    <button
                      type="button"
                      onClick={() => openUniversalSave()}
                      className="px-4 py-2 rounded-xl bg-white/[0.07] text-zinc-100 border border-white/15 text-[13px] font-medium hover:bg-white/10"
                    >
                      บันทึกด่วนทันที
                    </button>
                  </div>
                </div>
              )}

              {visibleBoards.length === 0 &&
                ((nav === 'trash' && visibleTrashedItems.length === 0) ||
                  nav === 'starred' ||
                  nav === 'archive' ||
                  nav === 'shared' ||
                  (searchQuery.trim() && visibleLooseItems.length === 0)) && (
                <div className="col-span-full bg-[#111216]/80 rounded-2xl p-12 text-center border border-white/10">
                  <p className="text-zinc-400 text-sm">
                    {nav === 'starred'
                      ? 'ยังไม่มีบอร์ดในรายการโปรด — กดรูปดาวบนการ์ดบอร์ดเพื่อเก็บไว้ดูตรงนี้'
                      : nav === 'trash'
                      ? 'ถังขยะว่างเปล่า'
                      : nav === 'archive'
                      ? 'ยังไม่มีบอร์ดในคลังเก็บถาวร'
                      : nav === 'shared'
                      ? 'ยังไม่มีบอร์ดที่แชร์ร่วมกัน'
                      : `ไม่พบข้อมูลที่ตรงกับ "${searchQuery}"`}
                  </p>
                </div>
              )}
            </section>
            {draggingBoardId && !showFloatingPlusOverlay && (
              <div className="pointer-events-none fixed bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-[#121318]/95 border border-white/20 shadow-2xl text-[12px] font-medium text-zinc-200 backdrop-blur-md">
                ลากไปชนขอบหน้าจอเพื่อเปิดจุด <span className="text-emerald-400 font-bold">+</span> วางเป็นกล่องลอย
              </div>
            )}
            <FloatingBoardWindows
              windows={floatingWindows}
              boards={selectableBoards}
              looseBoardId={LOOSE_BOARD_ID}
              privateLooseBoardId={PRIVATE_LOOSE_BOARD_ID}
              looseItems={looseItems}
              privateLooseItems={privateLooseItems}
              privateUnlocked={privateUnlocked}
              showPlusOverlay={showFloatingPlusOverlay}
              draggingBoardId={draggingBoardId}
              pointerBoardDrag={pointerBoardDrag}
              onEndPointerBoardDrag={(didDrag) => {
                if (didDrag) boardDragJustFinishedRef.current = Date.now();
                setPointerBoardDrag(null);
              }}
              externalDraggingItem={draggingLooseItem}
              onDropBoardOnPlusSlot={(boardId, colIdx, rowIdx) => {
                setDraggingBoardId(null);
                setDragOverBoardId(null);
                setShowFloatingPlusOverlay(false);
                openBoardAsFloatingWindow(boardId, colIdx, rowIdx);
              }}
              onUpdateWindow={updateFloatingWindow}
              onBatchUpdateWindows={batchUpdateFloatingWindows}
              onFocusWindow={focusFloatingWindow}
              onCloseWindow={closeFloatingWindow}
              onMoveItem={(sourceBoardId, itemId, targetBoardId) => {
                const srcBoard = state.boards.find((b) => b.id === sourceBoardId);
                const dstBoard = state.boards.find((b) => b.id === targetBoardId);
                const srcPrivate =
                  sourceBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(srcBoard?.isPrivate);
                const dstPrivate =
                  targetBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(dstBoard?.isPrivate);
                if (srcPrivate !== dstPrivate) {
                  const dstName =
                    targetBoardId === LOOSE_BOARD_ID
                      ? 'หน้าหลัก (นอกบอร์ด)'
                      : targetBoardId === PRIVATE_LOOSE_BOARD_ID
                      ? 'พื้นที่ส่วนตัว (นอกบอร์ด)'
                      : dstBoard?.title || 'ปลายทาง';
                  setConfirmDelete({
                    title: dstPrivate
                      ? `ย้ายรายการเข้าพื้นที่ส่วนตัว (${dstName})?`
                      : `นำรายการออกจากพื้นที่ส่วนตัวไปที่ "${dstName}"?`,
                    description: dstPrivate
                      ? 'รายการนี้จะถูกซ่อนไว้ในพื้นที่ส่วนตัวและต้องใช้รหัสผ่านในการเข้าดู'
                      : 'รายการนี้จะกลับมาแสดงที่พื้นที่ปกติตามปกติ',
                    confirmLabel: dstPrivate ? 'ย้ายเข้าส่วนตัว' : 'นำออกจากส่วนตัว',
                    variant: 'primary',
                    icon: dstPrivate ? 'lock' : 'unlock',
                    onConfirm: () =>
                      handleBulkMoveBoardItems(sourceBoardId, [itemId], targetBoardId),
                  });
                } else {
                  handleBulkMoveBoardItems(sourceBoardId, [itemId], targetBoardId);
                }
              }}
              onClearExternalDrag={() => {
                setDraggingLooseItem(null);
                setDragOverBoardId(null);
              }}
              onStartFloatingItemDrag={(payload) => setDraggingLooseItem(payload)}
              onEndFloatingItemDrag={() => {
                setDraggingLooseItem(null);
                setDragOverBoardId(null);
              }}
              onRepositioningChange={setIsRepositioningFloating}
              onOpenViewer={(item, list) => openItemViewer(item, list)}
              onOpenEdit={(boardId, item) => openEditItem(boardId, item)}
              onAddItem={(boardId) => openUniversalSave(boardId)}
            />
            </div>
          )}

          {(() => {
            const isPrivateLooseView = nav === 'private' && privateUnlocked;
            const currentLooseList = isPrivateLooseView ? visiblePrivateLooseItems : visibleLooseItems;
            const showLooseSection =
              quickFilter === 'all' &&
              currentLooseList.length > 0 &&
              (isPrivateLooseView ||
                nav === 'home' ||
                (searchQuery.trim() && nav !== 'trash' && nav !== 'archive' && nav !== 'private'));
            if (!showLooseSection) return null;
            const currentLooseBoardId = isPrivateLooseView ? PRIVATE_LOOSE_BOARD_ID : LOOSE_BOARD_ID;
            const moveOptions: CustomSelectOption[] = [
              ...(!isPrivateLooseView
                ? []
                : [
                    {
                      value: LOOSE_BOARD_ID,
                      label: 'หน้าหลัก (นอกบอร์ด)',
                      sublabel: 'ย้ายออกมาวางที่หน้าหลัก',
                    },
                  ]),
              ...(privateUnlocked && !isPrivateLooseView
                ? [
                    {
                      value: PRIVATE_LOOSE_BOARD_ID,
                      label: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
                      sublabel: 'ซ่อนไว้ในพื้นที่ส่วนตัว',
                    },
                  ]
                : []),
              ...selectableBoards.map((b) => ({
                value: b.id,
                label: b.title,
                sublabel: `${b.isPrivate ? 'ส่วนตัว • ' : ''}${b.items.length} รายการ`,
              })),
            ];
            return (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[15.5px] font-semibold text-zinc-100 flex items-center gap-1.5">
                      {isPrivateLooseView && <Lock className="w-4 h-4 text-zinc-400" />}
                      {isPrivateLooseView
                        ? `รายการนอกบอร์ด (ส่วนตัว) (${currentLooseList.length})`
                        : `รายการนอกบอร์ด (${currentLooseList.length})`}
                    </h3>
                    <p className="text-[12px] text-zinc-500">
                      {isPrivateLooseView
                        ? 'ซ่อนไว้ในพื้นที่ส่วนตัว • เลือกหลายไฟล์เพื่อย้ายเข้าบอร์ดหรือดาวน์โหลดได้'
                        : 'วางเดี่ยวบนหน้าหลัก • กดเลือกหลายรายการเพื่อย้ายเข้าบอร์ด ดาวน์โหลด หรือลบพร้อมกันได้'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div
                      className="inline-flex items-center rounded-xl bg-white/[0.06] border border-white/10 p-0.5 text-[11px]"
                      role="group"
                      aria-label="ปรับขนาดกล่องรายการนอกบอร์ด"
                    >
                      {(
                        [
                          { id: 'sm', label: 'S', title: 'ขนาดเล็ก' },
                          { id: 'md', label: 'M', title: 'ขนาดกลาง' },
                          { id: 'lg', label: 'L', title: 'ขนาดใหญ่' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.title}
                          onClick={() => handleChangeLooseCardSize(opt.id)}
                          className={`px-2 py-1 rounded-lg font-semibold transition-colors ${
                            looseCardSize === opt.id
                              ? 'bg-white text-zinc-950'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        title="มุมมองรายการ"
                        aria-label="มุมมองรายการ"
                        onClick={() => handleChangeLooseCardSize('list')}
                        className={`px-2 py-1 rounded-lg inline-flex items-center justify-center transition-colors ${
                          looseCardSize === 'list'
                            ? 'bg-white text-zinc-950'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (looseSelectMode) {
                          setLooseSelectMode(false);
                          setSelectedLooseItemIds([]);
                        } else {
                          setLooseSelectMode(true);
                          setSelectedLooseItemIds([]);
                          if (moveOptions.length > 0 && !moveOptions.some((o) => o.value === bulkLooseMoveTarget)) {
                            setBulkLooseMoveTarget(moveOptions[0].value);
                          }
                        }
                      }}
                      className={`px-3 py-1.5 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors ${
                        looseSelectMode
                          ? 'bg-white text-zinc-950 hover:bg-zinc-200 font-semibold'
                          : 'bg-white/[0.06] hover:bg-white/15 border border-white/10 text-zinc-300 hover:text-zinc-100'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      {looseSelectMode ? 'เสร็จสิ้น' : 'เลือกหลายรายการ'}
                    </button>
                  </div>
                </div>

                {looseSelectMode && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#121318] border border-white/15">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedLooseItemIds.length === currentLooseList.length) {
                            setSelectedLooseItemIds([]);
                          } else {
                            setSelectedLooseItemIds(currentLooseList.map((it) => it.id));
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-[12px] font-medium text-zinc-100 transition-colors"
                      >
                        {selectedLooseItemIds.length === currentLooseList.length
                          ? 'ยกเลิกเลือกทั้งหมด'
                          : `เลือกทั้งหมด (${currentLooseList.length})`}
                      </button>
                      <span className="text-[12px] text-zinc-300">
                        เลือกแล้ว {selectedLooseItemIds.length} รายการ
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={selectedLooseItemIds.length === 0}
                        onClick={() => {
                          const count = selectedLooseItemIds.length;
                          const ids = [...selectedLooseItemIds];
                          setConfirmDelete({
                            title: isPrivateLooseView
                              ? `นำ ${count} รายการออกจากพื้นที่ส่วนตัว?`
                              : `ย้าย ${count} รายการเข้าพื้นที่ส่วนตัว?`,
                            description: isPrivateLooseView
                              ? 'รายการที่เลือกจะถูกย้ายกลับไปแสดงในพื้นที่ปกติ'
                              : 'รายการที่เลือกจะถูกซ่อนไว้ในพื้นที่ส่วนตัวและต้องใช้รหัสผ่านในการเข้าดู',
                            confirmLabel: isPrivateLooseView ? 'นำออกจากส่วนตัว' : 'ย้ายเข้าส่วนตัว',
                            variant: 'primary',
                            icon: isPrivateLooseView ? 'unlock' : 'lock',
                            onConfirm: () =>
                              handleBulkMoveBoardItems(
                                isPrivateLooseView ? PRIVATE_LOOSE_BOARD_ID : LOOSE_BOARD_ID,
                                ids,
                                isPrivateLooseView ? LOOSE_BOARD_ID : PRIVATE_LOOSE_BOARD_ID,
                                { restoreOriginBoard: isPrivateLooseView }
                              ),
                          });
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-[12px] font-medium text-zinc-100 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        {isPrivateLooseView ? (
                          <>
                            <Unlock className="w-3.5 h-3.5" /> นำออกจากส่วนตัว
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" /> ย้ายเข้าส่วนตัว
                          </>
                        )}
                      </button>
                      {moveOptions.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <div className="w-44">
                            <CustomSelect
                              value={
                                moveOptions.some((o) => o.value === bulkLooseMoveTarget)
                                  ? bulkLooseMoveTarget
                                  : moveOptions[0].value
                              }
                              onChange={setBulkLooseMoveTarget}
                              options={moveOptions}
                            />
                          </div>
                          <button
                            type="button"
                            disabled={selectedLooseItemIds.length === 0}
                            onClick={() => {
                              const target =
                                moveOptions.some((o) => o.value === bulkLooseMoveTarget)
                                  ? bulkLooseMoveTarget
                                  : moveOptions[0].value;
                              handleBulkMoveLooseItems(isPrivateLooseView, target);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          >
                            ย้าย
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={selectedLooseItemIds.length === 0}
                        onClick={() => {
                          const chosen = currentLooseList.filter((it) => selectedLooseItemIds.includes(it.id));
                          if (chosen.length > 0) {
                            void handleDownloadItems(chosen, isPrivateLooseView ? 'pinora-private-files' : 'pinora-files');
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-[12px] font-medium text-zinc-100 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" /> ดาวน์โหลด
                      </button>
                      <button
                        type="button"
                        disabled={selectedLooseItemIds.length === 0 || Boolean(bulkDownload)}
                        onClick={() => {
                          const chosen = currentLooseList.filter((it) => selectedLooseItemIds.includes(it.id));
                          if (chosen.length > 0) {
                            openShareDialogForItems(
                              chosen,
                              chosen.length === 1 ? chosen[0].title : `${chosen.length} รายการจาก Pinora`,
                              chosen.length === 1 ? 'item' : 'multi'
                            );
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-[12px] font-medium text-zinc-100 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" /> แชร์
                      </button>
                      <button
                        type="button"
                        disabled={selectedLooseItemIds.length === 0 || Boolean(bulkDownload)}
                        onClick={() => {
                          const chosen = currentLooseList.filter((it) => selectedLooseItemIds.includes(it.id));
                          if (chosen.length > 0) {
                            void handleSendItemsToMps(chosen, 'ask', {
                              sourceBoardId: currentLooseBoardId,
                              sourceItemId: chosen.length === 1 ? chosen[0].id : undefined,
                              sourceTitle: chosen.length === 1 ? chosen[0].title : `${chosen.length} รายการ`,
                            });
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-[12px] font-medium text-cyan-300 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5" /> เปิดใน Studio OS
                      </button>
                      <button
                        type="button"
                        disabled={selectedLooseItemIds.length === 0}
                        onClick={() =>
                          setConfirmDelete({
                            title: `ย้าย ${selectedLooseItemIds.length} รายการไปถังขยะ?`,
                            description:
                              'รายการที่เลือกทั้งหมดจะถูกย้ายไปยังถังขยะก่อน คุณสามารถเข้าไปกู้คืนหรือลบถาวรได้ภายหลัง',
                            confirmLabel: `ย้าย ${selectedLooseItemIds.length} รายการไปถังขยะ`,
                            onConfirm: () => handleBulkTrashLooseItems(isPrivateLooseView),
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[12px] font-medium text-rose-300 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> ย้ายไปถังขยะ
                      </button>
                    </div>
                  </div>
                )}

                <div
                  onPointerDown={(e) => startMarqueeSelection('loose', e)}
                  style={
                    looseCardSize === 'list'
                      ? undefined
                      : {
                          gridTemplateColumns: `repeat(auto-fill, minmax(${
                            looseCardSize === 'sm' ? 175 : looseCardSize === 'lg' ? 300 : 225
                          }px, 1fr))`,
                        }
                  }
                  className={`${
                    looseCardSize === 'list'
                      ? 'flex flex-col gap-2'
                      : `grid ${
                          looseCardSize === 'sm'
                            ? 'gap-2.5'
                            : looseCardSize === 'lg'
                            ? 'gap-4'
                            : 'gap-3'
                        }`
                  } ${marqueeBox?.zone === 'loose' ? 'select-none' : ''}`}
                >
                  {currentLooseList.map((item) => {
                    const isSelected = looseSelectMode && selectedLooseItemIds.includes(item.id);
                    const canDownload = itemHasRealFile(item);
                    const studioSend = getItemStudioSendInfo(item);
                    const isDraggingThisLoose = draggingLooseItem?.itemId === item.id;
                    const isListLoose = looseCardSize === 'list';
                    const linkTint = item.type === 'link' ? getLinkCardTint(item) : null;
                    return (
                      <div
                        key={item.id}
                        data-select-zone="loose"
                        data-select-id={item.id}
                        draggable={!looseSelectMode}
                        onDragStart={(e) => {
                          if (looseSelectMode) return;
                          setDraggingLooseItem({ itemId: item.id, sourceBoardId: currentLooseBoardId });
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/pinora-loose-item', item.id);
                        }}
                        onDragEnd={() => {
                          setDraggingLooseItem(null);
                          setDragOverBoardId(null);
                        }}
                        onClick={(e) => {
                          if (Date.now() - marqueeJustFinishedRef.current < 150) return;
                          handleLooseCardMultiSelect(
                            item.id,
                            currentLooseList.map((x) => x.id),
                            e
                          );
                        }}
                        className={`relative bg-[#111216]/90 rounded-2xl border shadow-sm transition-all ${
                          isListLoose
                            ? 'flex items-center justify-between gap-3 p-2.5'
                            : looseCardSize === 'sm'
                            ? 'flex flex-col justify-between p-2.5 gap-2'
                            : looseCardSize === 'lg'
                            ? 'flex flex-col justify-between p-3.5 gap-3'
                            : 'flex flex-col justify-between p-3 gap-2.5'
                        } ${
                          looseSelectMode ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                        } ${
                          isSelected
                            ? 'border-white ring-2 ring-white/40 bg-white/[0.06]'
                            : isDraggingThisLoose
                            ? 'opacity-45 scale-[0.98] border-emerald-400/50'
                            : 'border-white/10 hover:border-white/20'
                        }`}
                      >
                        {looseSelectMode && (
                          <span
                            className={`absolute top-2.5 right-2.5 z-10 w-5 h-5 rounded-md flex items-center justify-center border transition-colors ${
                              isSelected
                                ? 'bg-white border-white text-zinc-950'
                                : 'bg-zinc-950/80 border-white/40 text-transparent'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        )}
                        <div className={isListLoose ? 'flex items-center gap-3 min-w-0 flex-1' : ''}>
                          {item.thumbnail ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                if (looseSelectMode || e.ctrlKey || e.metaKey || e.shiftKey) return;
                                e.stopPropagation();
                                openItemViewer(item, currentLooseList);
                              }}
                              className={`relative rounded-xl overflow-hidden bg-white/[0.07] block group text-left ${
                                isListLoose
                                  ? 'w-16 h-11 shrink-0'
                                  : looseCardSize === 'sm'
                                  ? 'w-full aspect-[16/9] mb-2'
                                  : 'w-full aspect-[16/10] mb-2.5'
                              }`}
                            >
                              <SmartThumb
                                src={item.thumbnail}
                                referer={item.mediaReferer || item.url}
                                driveFileId={item.driveFileId}
                                userId={authUser?.id}
                                alt={item.title}
                                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                                fallback={
                                  <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-zinc-400 bg-zinc-950/90">
                                    {item.type === 'video' ? <Video className="w-6 h-6" /> : item.type === 'image' ? <ImageIcon className="w-6 h-6" /> : item.type === 'file' ? <FileText className="w-6 h-6" /> : <Link2 className="w-6 h-6" />}
                                  </div>
                                }
                              />
                              {item.type === 'video' && (
                                <span className="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
                                  <span className="w-9 h-9 rounded-full bg-white/90 text-zinc-950 flex items-center justify-center shadow">
                                    <Play className="w-4 h-4 fill-current ml-0.5" />
                                  </span>
                                </span>
                              )}
                              {item.mediaItems && item.mediaItems.length > 1 && (
                                <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/75 text-[10px] font-semibold text-white inline-flex items-center gap-1">
                                  <Layers className="w-2.5 h-2.5" /> {item.mediaItems.length}
                                </span>
                              )}
                              {item.duration && (
                                <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/75 text-[10.5px] font-medium text-white">
                                  {item.duration}
                                </span>
                              )}
                            </button>
                          ) : (() => {
                            const formEmbedUrl =
                              !isListLoose && item.type === 'link'
                                ? getGoogleFormEmbedUrl(item.url)
                                : null;
                            if (formEmbedUrl) {
                              return (
                                <div
                                  className={`relative w-full rounded-xl overflow-hidden bg-white border border-white/10 ${
                                    looseCardSize === 'sm'
                                      ? 'aspect-[16/9] mb-2'
                                      : 'aspect-[16/10] mb-2.5'
                                  }`}
                                >
                                  <iframe
                                    src={formEmbedUrl}
                                    title={item.title}
                                    loading="lazy"
                                    tabIndex={-1}
                                    className="pointer-events-none border-0 bg-white block"
                                    style={{
                                      width: '250%',
                                      height: '250%',
                                      transform: 'scale(0.4)',
                                      transformOrigin: 'top left',
                                    }}
                                  />
                                  <button
                                    type="button"
                                    aria-label={`เปิดดู ${item.title}`}
                                    onClick={(e) => {
                                      if (looseSelectMode || e.ctrlKey || e.metaKey || e.shiftKey) return;
                                      e.stopPropagation();
                                      openItemViewer(item, currentLooseList);
                                    }}
                                    className="absolute inset-0 z-10 cursor-pointer bg-transparent hover:bg-black/10 transition-colors"
                                  />
                                  <span className="absolute bottom-1.5 right-1.5 z-20 pointer-events-none px-1.5 py-0.5 rounded-md bg-violet-600/90 text-white text-[10px] font-semibold shadow">
                                    Google Forms
                                  </span>
                                </div>
                              );
                            }
                            const fallbackBox = (
                              <button
                                type="button"
                                onClick={(e) => {
                                  if (looseSelectMode || e.ctrlKey || e.metaKey || e.shiftKey) return;
                                  e.stopPropagation();
                                  openItemViewer(item, currentLooseList);
                                }}
                                className={`rounded-xl border flex flex-col items-center justify-center gap-1.5 transition-colors ${
                                  isListLoose
                                    ? 'w-16 h-11 shrink-0'
                                    : looseCardSize === 'sm'
                                    ? 'w-full aspect-[16/9] mb-2'
                                    : 'w-full aspect-[16/10] mb-2.5'
                                } ${
                                  linkTint
                                    ? linkTint.box
                                    : 'bg-white/[0.05] border-white/10 text-zinc-400 hover:bg-white/[0.08]'
                                }`}
                              >
                                {item.type === 'video' ? (
                                  <Video className={isListLoose ? 'w-4 h-4' : 'w-6 h-6'} />
                                ) : item.type === 'image' ? (
                                  <ImageIcon className={isListLoose ? 'w-4 h-4' : 'w-6 h-6'} />
                                ) : item.type === 'link' ? (
                                  renderWebAppIcon(item, isListLoose)
                                ) : item.type === 'note' ? (
                                  <StickyNote className={isListLoose ? 'w-4 h-4' : 'w-6 h-6'} />
                                ) : isAudioItem(item) ? (
                                  <Music className={`${isListLoose ? 'w-4 h-4' : 'w-6 h-6'} text-sky-300`} />
                                ) : (
                                  <FileText className={isListLoose ? 'w-4 h-4' : 'w-6 h-6'} />
                                )}
                                {!isListLoose && (
                                  <span
                                    className={`text-[11px] font-medium ${
                                      linkTint?.badge || ''
                                    }`}
                                  >
                                    {item.type === 'link'
                                      ? item.subtitle || 'แตะเพื่อเปิดดู'
                                      : item.fileSizeMB
                                      ? formatStorageMB(item.fileSizeMB)
                                      : 'แตะเพื่อเปิดดู'}
                                  </span>
                                )}
                              </button>
                            );
                            if (!isListLoose && item.type === 'link') {
                              return (
                                <WorkspaceCardPreview
                                  item={item}
                                  userId={authUser?.id}
                                  compact={looseCardSize === 'sm'}
                                  onClick={(e) => {
                                    if (looseSelectMode || e.ctrlKey || e.metaKey || e.shiftKey) return;
                                    e.stopPropagation();
                                    openItemViewer(item, currentLooseList);
                                  }}
                                  fallback={fallbackBox}
                                />
                              );
                            }
                            return fallbackBox;
                          })()}
                          <div className={isListLoose ? 'min-w-0 flex-1' : ''}>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span
                              className={`inline-flex items-center gap-1 text-[10.5px] font-medium px-2 py-0.5 rounded-full ${
                                isAudioItem(item)
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : 'bg-white/[0.07] text-zinc-300'
                              }`}
                            >
                              {isAudioItem(item)
                                ? 'เสียง'
                                : {
                                    image: 'รูปภาพ',
                                    video: 'วิดีโอ',
                                    audio: 'เสียง',
                                    file: 'ไฟล์',
                                    link: 'ลิงก์',
                                    note: 'โน้ต',
                                  }[item.type]}
                            </span>
                            {item.uploadStatus === 'uploading' ? (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-sky-300 shrink-0">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                กำลังซิงค์ Drive...
                              </span>
                            ) : driveBgProgress?.active && driveBgProgress.itemId === item.id ? (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-sky-300 tabular-nums shrink-0">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                {driveBgProgress.phase === 'downloading'
                                  ? 'กำลังดึงสื่อ...'
                                  : `ขึ้น Drive ${driveBgProgress.pct}%`}
                              </span>
                            ) : getAllItemDriveFileIds(item).length > 0 ? (
                              <span className="text-[11px] text-emerald-400/90 font-medium shrink-0">
                                Google Drive{item.fileSizeMB ? ` • ${formatStorageMB(item.fileSizeMB)}` : ''}
                              </span>
                            ) : (
                              <span className="text-[11px] text-zinc-500 shrink-0">
                                {item.storagePath
                                  ? `คลาวด์${item.fileSizeMB ? ` • ${formatStorageMB(item.fileSizeMB)}` : ''}`
                                  : item.localMediaId
                                    ? `ในเครื่อง${item.fileSizeMB ? ` • ${formatStorageMB(item.fileSizeMB)}` : ''}`
                                    : item.url && /^https?:\/\//i.test(item.url)
                                      ? `ลิงก์ • ${item.createdAt}`
                                      : `${item.type === 'note' ? 'โน้ต • ' : ''}${item.createdAt}`}
                              </span>
                            )}
                          </div>
                          <h4
                            onClick={(e) => {
                              if (looseSelectMode || e.ctrlKey || e.metaKey || e.shiftKey) return;
                              e.stopPropagation();
                              openItemViewer(item, currentLooseList);
                            }}
                            className="font-semibold text-[13.5px] text-zinc-100 line-clamp-1 cursor-pointer hover:underline"
                          >
                            {item.title}
                          </h4>
                          {(item.subtitle || item.content || item.url) && (
                            <p className="text-[12px] text-zinc-400 line-clamp-2 mt-0.5">
                              {item.subtitle || item.content || item.url}
                            </p>
                          )}
                          </div>
                        </div>
                        {!looseSelectMode && (
                          <ItemCardActions
                            compact={isListLoose}
                            item={item}
                            canDownload={canDownload}
                            canArchiveToDrive={
                              !item.driveFileId &&
                              !isItemArchivedToDrive(item) &&
                              Boolean(
                                (item.url && isCloudDownloadableMediaUrl(item.url) && (item.type === 'video' || item.type === 'audio' || item.type === 'image' || item.type === 'link')) ||
                                (item.mediaItems && item.mediaItems.some((m) => Boolean(m.url) && !m.driveFileId))
                              )
                            }
                            isArchivingToDrive={
                              archivingIds.includes(item.id) ||
                              Boolean(driveBgProgress?.active && driveBgProgress.itemId === item.id)
                            }
                            studioSend={studioSend}
                            disabledBusy={Boolean(bulkDownload)}
                            onOpenViewer={() => openItemViewer(item, currentLooseList)}
                            onShare={() => openShareDialogForItems([item], item.title, 'item')}
                            onDownload={() => void handleDownloadItems([item], item.title)}
                            onArchiveToDrive={() => void handleArchiveItemToDrive(item)}
                            onSendStudioOs={() =>
                              void handleSendItemsToMps([item], 'ask', {
                                sourceBoardId: currentLooseBoardId,
                                sourceItemId: item.id,
                                sourceTitle: item.title,
                              })
                            }
                            onEdit={() => openEditItem(currentLooseBoardId, item)}
                            onCopy={() => {
                              if (item.url) {
                                handleCopyText(item.url);
                              } else if (item.content) {
                                handleCopyText(item.content, 'คัดลอกเนื้อหาแล้ว');
                              } else {
                                handleCopyText(item.title, 'คัดลอกชื่อรายการแล้ว');
                              }
                            }}
                            onDelete={() =>
                              setConfirmDelete({
                                title: `ย้าย "${item.title}" ไปถังขยะ?`,
                                description:
                                  'รายการนี้จะถูกย้ายไปยังถังขยะก่อน คุณสามารถเข้าไปกู้คืนหรือลบถาวรได้ภายหลัง',
                                confirmLabel: 'ย้ายไปถังขยะ',
                                onConfirm: () =>
                                  isPrivateLooseView ? deletePrivateLooseItem(item.id) : deleteLooseItem(item.id),
                              })
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          {nav === 'trash' && quickFilter === 'all' && visibleTrashedItems.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-zinc-200">
                  ไฟล์และรายการที่ลบไว้ ({visibleTrashedItems.length})
                </h3>
                <span className="text-[12px] text-zinc-500">
                  กู้คืนกลับบอร์ดเดิม หรือกดลบถาวรเพื่อเคลียร์พื้นที่
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {visibleTrashedItems.map((entry) => (
                  <div
                    key={entry.item.id}
                    className="bg-[#111216]/90 rounded-2xl p-3.5 border border-white/10 shadow-sm flex flex-col justify-between gap-3"
                  >
                    <div>
                      {entry.item.thumbnail ? (
                        <button
                          type="button"
                          onClick={() => setViewerItem(entry.item)}
                          className="relative w-full rounded-xl overflow-hidden aspect-[16/10] mb-2.5 bg-white/[0.07] block group text-left"
                        >
                          <SmartThumb
                            src={entry.item.thumbnail}
                            referer={entry.item.mediaReferer || entry.item.url}
                            driveFileId={entry.item.driveFileId}
                            userId={authUser?.id}
                            alt={entry.item.title}
                            className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition-opacity"
                            fallback={
                              <div className="w-full h-full flex items-center justify-center text-zinc-500">
                                {entry.item.type === 'video' ? <Video className="w-6 h-6" /> : <FileText className="w-6 h-6" />}
                              </div>
                            }
                          />
                          {entry.item.type === 'video' && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                              <span className="w-9 h-9 rounded-full bg-white/90 text-zinc-950 flex items-center justify-center shadow">
                                <Play className="w-4 h-4 fill-current ml-0.5" />
                              </span>
                            </span>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setViewerItem(entry.item)}
                          className="w-full rounded-xl aspect-[16/10] mb-2.5 bg-white/[0.05] border border-white/10 flex flex-col items-center justify-center gap-1.5 text-zinc-400 hover:bg-white/[0.08] transition-colors"
                        >
                          {entry.item.type === 'video' ? (
                            <Video className="w-6 h-6" />
                          ) : entry.item.type === 'image' ? (
                            <ImageIcon className="w-6 h-6" />
                          ) : entry.item.type === 'link' ? (
                            <Link2 className="w-6 h-6" />
                          ) : entry.item.type === 'note' ? (
                            <StickyNote className="w-6 h-6" />
                          ) : (
                            <FileText className="w-6 h-6" />
                          )}
                          <span className="text-[11px]">{entry.item.fileSizeMB ? formatStorageMB(entry.item.fileSizeMB) : 'แตะเพื่อดู'}</span>
                        </button>
                      )}
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-300 truncate max-w-[65%]">
                          จาก: {entry.sourceBoardTitle}
                        </span>
                        <span className="text-[11px] text-zinc-500 shrink-0">
                          {entry.item.fileSizeMB ? formatStorageMB(entry.item.fileSizeMB) : entry.trashedAt}
                        </span>
                      </div>
                      <h4 className="font-semibold text-[13.5px] text-zinc-100 line-clamp-1">
                        {entry.item.title}
                      </h4>
                      <p className="text-[11.5px] text-zinc-500 mt-0.5">
                        {entry.trashedAt} • {getTrashRemainingLabel(entry.trashedAtMs, trashRetentionDays)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => restoreTrashedItem(entry.item.id)}
                        className="flex-1 px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-zinc-100 text-[12px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        กู้คืน
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDelete({
                            title: `ยืนยันลบถาวร "${entry.item.title}"?`,
                            description:
                              'รายการนี้และไฟล์ต้นฉบับใน Google Drive / คลาวด์จะถูกลบออกอย่างถาวร (ไม่สามารถกู้คืนได้)',
                            confirmLabel: 'ยืนยันลบถาวร',
                            onConfirm: () => permanentlyDeleteTrashedItem(entry.item.id),
                          })
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-[12px] font-medium inline-flex items-center justify-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        ลบถาวร
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <footer className="mt-10 pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-zinc-500">
            <span>&copy; 2026 Pinora</span>
            <div className="flex items-center gap-3">
              <a
                href="./privacy.html"
                className="hover:text-zinc-200 transition-colors"
              >
                Privacy Policy
              </a>
              <span>&bull;</span>
              <a
                href="./terms.html"
                className="hover:text-zinc-200 transition-colors"
              >
                Terms of Service
              </a>
            </div>
          </footer>
        </main>
      </div>

      {/* MODAL 1: BOARD DETAIL */}
      {selectedBoard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-2.5 sm:px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
            onClick={() => setSelectedBoardId(null)}
          />
          <div className="relative z-10 w-full max-w-3xl max-h-[calc(100dvh-2rem)] sm:max-h-[88vh] bg-[#121318]/95 backdrop-blur-xl rounded-[22px] sm:rounded-[26px] shadow-2xl border border-white/10 flex flex-col overflow-hidden">
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-zinc-900/90">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/10 border border-white/15 shadow-sm flex items-center justify-center shrink-0">
                  {renderBoardIcon(selectedBoard.iconKey)}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-bold text-[15.5px] sm:text-lg text-white truncate">{selectedBoard.title}</h2>
                  <p className="text-[11.5px] sm:text-[12px] text-zinc-400 flex items-center gap-1.5 truncate">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{selectedBoard.items.length} รายการ • {selectedBoard.updatedAt}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openUniversalSave(selectedBoard.id)}
                  className="px-3 sm:px-3.5 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12px] sm:text-[12.5px] font-semibold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>เพิ่มรายการ</span>
                </button>
                <BoardHeaderActionsMenu
                  hasItems={selectedBoard.items.length > 0}
                  disabledBusy={Boolean(bulkDownload)}
                  showChecklist={showBoardChecklist}
                  checklistDone={selectedBoard.checklist.filter((c) => c.done).length}
                  checklistTotal={selectedBoard.checklist.length}
                  onSplitWorkspace={() => {
                    const others = selectableBoards.filter((b) => b.id !== selectedBoard.id).map((b) => b.id);
                    setWorkspacePanes([
                      selectedBoard.id,
                      others[0] || LOOSE_BOARD_ID,
                      others[1] || LOOSE_BOARD_ID,
                      others[2] || LOOSE_BOARD_ID,
                    ]);
                    setSelectedBoardId(null);
                    setWorkspaceOpen(true);
                  }}
                  onShareBoard={() => openShareDialogForItems(selectedBoard.items, selectedBoard.title, 'board')}
                  onDownloadBoard={() => handleDownloadBoard(selectedBoard)}
                  onToggleChecklist={() => setShowBoardChecklist((prev) => !prev)}
                />
                <button
                  type="button"
                  aria-label="ปิดหน้าต่าง"
                  onClick={() => setSelectedBoardId(null)}
                  className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.07] shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {showBoardChecklist && (
              <div className="bg-white/[0.05] rounded-2xl p-4 border border-white/10">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="font-semibold text-[13.5px] text-zinc-100 flex items-center gap-2">
                    <CheckSquare className="w-4 h-4 text-zinc-200" />
                    รายการที่ต้องทำ
                  </span>
                  <span className="text-[12.5px] font-bold text-zinc-100">
                    {getBoardProgress(selectedBoard)}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden mb-3">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-zinc-400 to-white transition-all duration-300"
                    style={{ width: `${getBoardProgress(selectedBoard)}%` }}
                  />
                </div>
                <div className="space-y-2 mb-3">
                  {selectedBoard.checklist.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-2 bg-[#111216]/85 px-3 py-2 rounded-xl border border-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => toggleChecklist(selectedBoard.id, task.id)}
                        className="flex items-center gap-2.5 text-left flex-1"
                      >
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                            task.done ? 'bg-white text-zinc-950' : 'border-2 border-white/25 bg-zinc-900'
                          }`}
                        >
                          {task.done && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                        <span
                          className={`text-[13px] ${
                            task.done ? 'line-through text-zinc-500' : 'text-zinc-200'
                          }`}
                        >
                          {task.text}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label="ลบงาน"
                        onClick={() => deleteChecklistTask(selectedBoard.id, task.id)}
                        className="p-1 text-slate-300 hover:text-rose-500"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addChecklistTask(selectedBoard.id, newTaskInput);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={newTaskInput}
                    onChange={(e) => setNewTaskInput(e.target.value)}
                    placeholder="เพิ่มงานใหม่ในรายการที่ต้องทำ..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-[12.5px] font-semibold hover:bg-zinc-200"
                  >
                    เพิ่ม
                  </button>
                </form>
              </div>
              )}

              {(() => {
                const boardSections = selectedBoard.sections ?? [];
                const sectionNameById = new Map(boardSections.map((s) => [s.id, s.name]));
                const validSectionIdSet = new Set(boardSections.map((s) => s.id));
                const unsectionedCount = selectedBoard.items.filter(
                  (it) => !it.sectionId || !validSectionIdSet.has(it.sectionId)
                ).length;

                const boardAllTags = Array.from(
                  new Set(selectedBoard.items.flatMap((it) => it.tags ?? []))
                );

                const matchesBoardFilters = (it: SavedItem) => {
                  if (detailSectionId === '__unsectioned__') {
                    if (it.sectionId && validSectionIdSet.has(it.sectionId)) return false;
                  } else if (detailSectionId !== 'all') {
                    if (it.sectionId !== detailSectionId) return false;
                  }
                  if (detailTagFilter && !(it.tags ?? []).includes(detailTagFilter)) {
                    return false;
                  }
                  if (detailFilter === 'all') return true;
                  if (detailFilter === 'audio') return isAudioItem(it);
                  if (detailFilter === 'file') return it.type === 'file' && !isAudioItem(it);
                  return it.type === detailFilter;
                };

                const boardVisibleItems = selectedBoard.items.filter(matchesBoardFilters);

                return (
              <div>
                {/* Board Subfolders / Sections Bar */}
                <div className="mb-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDetailSectionId('all')}
                      className={`px-3 py-1.5 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 border transition-all ${
                        detailSectionId === 'all'
                          ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                          : 'bg-white/[0.04] border-white/10 text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      <Folder className="w-3.5 h-3.5" />
                      ทุกหมวด
                      <span className="text-[10.5px] opacity-75 tabular-nums">
                        {selectedBoard.items.length}
                      </span>
                    </button>

                    {boardSections.map((sec) => {
                      const secCount = selectedBoard.items.filter((it) => it.sectionId === sec.id).length;
                      const isActive = detailSectionId === sec.id;
                      return (
                        <div
                          key={sec.id}
                          className={`inline-flex items-center rounded-xl border transition-all ${
                            isActive
                              ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                              : 'bg-white/[0.04] border-white/10 text-zinc-300 hover:bg-white/10'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setDetailSectionId(sec.id)}
                            className="px-3 py-1.5 text-[12px] font-medium inline-flex items-center gap-1.5"
                          >
                            <Folder className="w-3.5 h-3.5 shrink-0" />
                            <span className="max-w-[140px] truncate">{sec.name}</span>
                            <span className="text-[10.5px] opacity-75 tabular-nums">{secCount}</span>
                          </button>
                          {isActive && (
                            <button
                              type="button"
                              aria-label={`ลบหมวด ${sec.name}`}
                              title="ลบหมวดย่อยนี้ (รายการข้างในไม่หาย)"
                              onClick={() =>
                                setConfirmDelete({
                                  title: `ลบหมวดย่อย "${sec.name}"?`,
                                  description:
                                    'รายการในหมวดนี้จะไม่ถูกลบ แต่จะถูกย้ายกลับไปอยู่ที่ระดับหลักของบอร์ด',
                                  confirmLabel: 'ลบหมวดย่อย',
                                  onConfirm: () => deleteBoardSection(selectedBoard.id, sec.id),
                                })
                              }
                              className="pr-2 pl-0.5 py-1.5 text-sky-200/70 hover:text-rose-300 transition-colors"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}

                    {boardSections.length > 0 && unsectionedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setDetailSectionId('__unsectioned__')}
                        className={`px-3 py-1.5 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 border transition-all ${
                          detailSectionId === '__unsectioned__'
                            ? 'bg-white/15 border-white/30 text-white'
                            : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:bg-white/10 hover:text-zinc-200'
                        }`}
                      >
                        ไม่มีหมวด
                        <span className="text-[10.5px] opacity-75 tabular-nums">{unsectionedCount}</span>
                      </button>
                    )}

                    {showAddSectionInput ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          addBoardSection(selectedBoard.id, newSectionName);
                        }}
                        className="inline-flex items-center gap-1"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={newSectionName}
                          onChange={(e) => setNewSectionName(e.target.value)}
                          placeholder="ชื่อหมวดย่อย..."
                          className="w-36 px-2.5 py-1 rounded-xl bg-zinc-950 border border-white/25 text-[12px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-400"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1 rounded-xl bg-white text-zinc-950 text-[11.5px] font-semibold hover:bg-zinc-200"
                        >
                          สร้าง
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddSectionInput(false);
                            setNewSectionName('');
                          }}
                          className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowAddSectionInput(true)}
                        className="px-2.5 py-1.5 rounded-xl border border-dashed border-white/20 text-[12px] text-zinc-400 hover:text-white hover:border-white/40 hover:bg-white/[0.05] inline-flex items-center gap-1 transition-colors"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        เพิ่มหมวดย่อย
                      </button>
                    )}
                  </div>

                  {/* Tag Filter Chips inside Board */}
                  {boardAllTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-zinc-500 mr-0.5">แท็ก:</span>
                      {detailTagFilter && (
                        <button
                          type="button"
                          onClick={() => setDetailTagFilter(null)}
                          className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/30 text-rose-300 text-[11px] inline-flex items-center gap-1 hover:bg-rose-500/25"
                        >
                          <X className="w-3 h-3" /> ล้างแท็ก
                        </button>
                      )}
                      {boardAllTags.map((tag) => {
                        const active = detailTagFilter === tag;
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setDetailTagFilter(active ? null : tag)}
                            className={`px-2.5 py-0.5 rounded-full text-[11px] border transition-colors ${
                              active
                                ? 'bg-white text-zinc-950 border-white font-semibold'
                                : 'bg-white/[0.05] border-white/10 text-zinc-300 hover:bg-white/10'
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['all', 'link', 'image', 'video', 'audio', 'file', 'note'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setDetailFilter(t)}
                        className={`px-3 py-1 rounded-full text-[12px] font-medium transition-all ${
                          detailFilter === t
                            ? 'bg-white text-zinc-950'
                            : 'bg-white/[0.07] text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {t === 'all'
                          ? 'ทั้งหมด'
                          : {
                              link: 'ลิงก์',
                              image: 'รูปภาพ',
                              video: 'วิดีโอ',
                              audio: 'เสียง',
                              file: 'ไฟล์',
                              note: 'โน้ต',
                            }[t]}
                      </button>
                    ))}
                  </div>

                  {selectedBoard.items.length > 0 && (
                    <div className="flex items-center gap-2">
                      <ViewModeToggle mode={itemViewMode} onChange={handleChangeItemViewMode} />
                      <button
                        type="button"
                        onClick={() => {
                          setSelectMode((prev) => {
                            if (prev) setSelectedItemIds([]);
                            return !prev;
                          });
                        }}
                        className={`px-3 py-1.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 border transition-colors ${
                          selectMode
                            ? 'bg-white text-zinc-950 border-white'
                            : 'bg-white/[0.06] border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {selectMode ? 'เสร็จสิ้นการเลือก' : 'เลือกหลายรายการ'}
                      </button>
                    </div>
                  )}
                </div>

                {selectMode && (() => {
                  const selectedObjects = selectedBoard.items.filter((it) =>
                    selectedItemIds.includes(it.id)
                  );
                  const allVisibleSelected =
                    boardVisibleItems.length > 0 &&
                    boardVisibleItems.every((it) => selectedItemIds.includes(it.id));
                  const boardMoveOptions: CustomSelectOption[] = [
                    {
                      value: LOOSE_BOARD_ID,
                      label: 'หน้าหลัก (นอกบอร์ด)',
                      sublabel: 'วางเป็นการ์ดเดี่ยวบนหน้าหลัก',
                    },
                    ...(privateUnlocked
                      ? [
                          {
                            value: PRIVATE_LOOSE_BOARD_ID,
                            label: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
                            sublabel: 'ซ่อนไว้ในพื้นที่ส่วนตัว',
                          },
                        ]
                      : []),
                    ...selectableBoards
                      .filter((b) => b.id !== selectedBoard.id)
                      .map((b) => ({
                        value: b.id,
                        label: b.title,
                        sublabel: `${b.isPrivate ? 'ส่วนตัว • ' : ''}${b.items.length} รายการ`,
                      })),
                  ];
                  const effectiveBoardMoveTarget = boardMoveOptions.some(
                    (o) => o.value === bulkBoardItemMoveTarget
                  )
                    ? bulkBoardItemMoveTarget
                    : boardMoveOptions[0]?.value || LOOSE_BOARD_ID;
                  return (
                    <div className="mb-3.5 px-3.5 py-2.5 rounded-2xl bg-white/[0.06] border border-white/15 flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[12.5px]">
                          <span className="font-semibold text-white tabular-nums">
                            เลือกแล้ว {selectedObjects.length} รายการ
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (allVisibleSelected) {
                                setSelectedItemIds([]);
                              } else {
                                setSelectedItemIds(boardVisibleItems.map((it) => it.id));
                              }
                            }}
                            className="text-[12px] text-zinc-300 hover:text-white underline underline-offset-2"
                          >
                            {allVisibleSelected ? 'ล้างที่เลือก' : `เลือกทั้งหมด (${boardVisibleItems.length})`}
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={selectedObjects.length === 0}
                            onClick={() => {
                              const count = selectedItemIds.length;
                              const ids = [...selectedItemIds];
                              const fromPrivate = Boolean(selectedBoard.isPrivate);
                              setConfirmDelete({
                                title: fromPrivate
                                  ? `นำ ${count} รายการออกจากพื้นที่ส่วนตัว?`
                                  : `ย้าย ${count} รายการเข้าพื้นที่ส่วนตัว?`,
                                description: fromPrivate
                                  ? 'รายการที่เลือกจะถูกย้ายกลับไปแสดงในพื้นที่ปกติ'
                                  : 'รายการที่เลือกจะถูกซ่อนไว้ในพื้นที่ส่วนตัวและต้องใช้รหัสผ่านในการเข้าดู',
                                confirmLabel: fromPrivate ? 'นำออกจากส่วนตัว' : 'ย้ายเข้าส่วนตัว',
                                variant: 'primary',
                                icon: fromPrivate ? 'unlock' : 'lock',
                                onConfirm: () =>
                                  handleBulkMoveBoardItems(
                                    selectedBoard.id,
                                    ids,
                                    fromPrivate ? LOOSE_BOARD_ID : PRIVATE_LOOSE_BOARD_ID,
                                    { restoreOriginBoard: fromPrivate }
                                  ),
                              });
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-zinc-100 text-[12px] font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
                          >
                            {selectedBoard.isPrivate ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" /> นำออกจากส่วนตัว
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5" /> ย้ายเข้าส่วนตัว
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={selectedObjects.length === 0 || Boolean(bulkDownload)}
                            onClick={() =>
                              handleDownloadItems(
                                selectedObjects,
                                `${selectedBoard.title}-เลือก-${selectedObjects.length}-รายการ`
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                          >
                            <Download className="w-3.5 h-3.5" />
                            ดาวน์โหลด{selectedObjects.length > 1 ? ' (.zip)' : ''}
                          </button>
                          <button
                            type="button"
                            disabled={selectedObjects.length === 0 || Boolean(bulkDownload)}
                            onClick={() =>
                              openShareDialogForItems(
                                selectedObjects,
                                selectedObjects.length === 1
                                  ? selectedObjects[0].title
                                  : `${selectedBoard.title} (${selectedObjects.length} รายการ)`,
                                selectedObjects.length === 1 ? 'item' : 'multi'
                              )
                            }
                            className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-zinc-100 text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            แชร์
                          </button>
                          <button
                            type="button"
                            disabled={selectedObjects.length === 0 || Boolean(bulkDownload)}
                            onClick={() =>
                              void handleSendItemsToMps(selectedObjects, 'ask', {
                                sourceBoardId: selectedBoard.id,
                                sourceItemId: selectedObjects.length === 1 ? selectedObjects[0].id : undefined,
                                sourceTitle: selectedObjects.length === 1 ? selectedObjects[0].title : selectedBoard.title,
                              })
                            }
                            className="px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-cyan-300 text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            เปิดใน Studio OS
                          </button>
                          <button
                            type="button"
                            disabled={selectedObjects.length === 0}
                            onClick={() =>
                              setConfirmDelete({
                                title: `ย้าย ${selectedObjects.length} รายการไปถังขยะ?`,
                                description:
                                  'รายการที่เลือกจะถูกย้ายไปยังถังขยะก่อน คุณสามารถเข้าไปกู้คืนหรือลบถาวรได้ภายหลัง',
                                confirmLabel: `ย้าย ${selectedObjects.length} รายการไปถังขยะ`,
                                onConfirm: () => handleDeleteSelectedItems(selectedBoard.id),
                              })
                            }
                            className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-[12px] font-medium inline-flex items-center gap-1 disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> ลบ
                          </button>
                        </div>
                      </div>
                      {boardSections.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/10">
                          <span className="text-[11.5px] text-zinc-400 shrink-0">จัดเข้าหมวดย่อย:</span>
                          {boardSections.map((sec) => (
                            <button
                              key={sec.id}
                              type="button"
                              disabled={selectedObjects.length === 0}
                              onClick={() => {
                                assignItemsToSection(selectedBoard.id, selectedItemIds, sec.id);
                                setSelectedItemIds([]);
                                setSelectMode(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-200 text-[11.5px] font-medium disabled:opacity-40"
                            >
                              {sec.name}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={selectedObjects.length === 0}
                            onClick={() => {
                              assignItemsToSection(selectedBoard.id, selectedItemIds, undefined);
                              setSelectedItemIds([]);
                              setSelectMode(false);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/15 text-zinc-300 text-[11.5px] disabled:opacity-40"
                          >
                            นำออกจากหมวด
                          </button>
                        </div>
                      )}
                      {boardMoveOptions.length > 0 && (
                        <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                          <span className="text-[11.5px] text-zinc-400 shrink-0">ย้ายไปที่:</span>
                          <div className="flex-1 min-w-0">
                            <CustomSelect
                              value={effectiveBoardMoveTarget}
                              onChange={setBulkBoardItemMoveTarget}
                              options={boardMoveOptions}
                            />
                          </div>
                          <button
                            type="button"
                            disabled={selectedObjects.length === 0}
                            onClick={() =>
                              handleBulkMoveBoardItems(
                                selectedBoard.id,
                                selectedItemIds,
                                effectiveBoardMoveTarget
                              )
                            }
                            className="px-3 py-2 rounded-xl bg-white/[0.12] hover:bg-white/20 text-zinc-100 text-[12px] font-semibold disabled:opacity-40 shrink-0 transition-colors"
                          >
                            ย้าย
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {boardVisibleItems.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-[13px] text-zinc-500">
                    {selectedBoard.items.length === 0
                      ? 'ยังไม่มีรายการในบอร์ดนี้ กดปุ่ม "+ เพิ่มรายการ" ด้านบนได้เลย'
                      : 'ไม่พบรายการที่ตรงกับหมวดย่อย / ตัวกรองที่เลือก'}
                  </div>
                ) : (
                  <div
                    onPointerDown={(e) => startMarqueeSelection('detail', e)}
                    className={`${
                      itemViewMode === 'list'
                        ? 'flex flex-col gap-2.5'
                        : 'grid grid-cols-1 sm:grid-cols-2 gap-3.5'
                    } ${marqueeBox?.zone === 'detail' ? 'select-none' : ''}`}
                  >
                    {boardVisibleItems.map((item) => {
                        const isSelected = selectedItemIds.includes(item.id);
                        const canDownload = itemHasRealFile(item);
                        const studioSend = getItemStudioSendInfo(item);
                        const audioCard = isAudioItem(item);
                        const sectionLabel = item.sectionId ? sectionNameById.get(item.sectionId) : undefined;
                        return (
                        <div
                          key={item.id}
                          data-select-zone="detail"
                          data-select-id={item.id}
                          draggable={!selectMode}
                          onDragStart={(e) => {
                            if (selectMode) return;
                            e.stopPropagation();
                            setDraggingItemId(item.id);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/pinora-item', item.id);
                          }}
                          onDragOver={(e) => {
                            if (selectMode || !draggingItemId || draggingItemId === item.id) return;
                            e.preventDefault();
                            setDragOverItemId(item.id);
                          }}
                          onDragLeave={() => {
                            if (dragOverItemId === item.id) setDragOverItemId(null);
                          }}
                          onDrop={(e) => {
                            if (selectMode) return;
                            e.preventDefault();
                            e.stopPropagation();
                            if (draggingItemId && draggingItemId !== item.id) {
                              reorderItemsInBoard(selectedBoard.id, draggingItemId, item.id);
                            }
                            setDraggingItemId(null);
                            setDragOverItemId(null);
                          }}
                          onDragEnd={() => {
                            setDraggingItemId(null);
                            setDragOverItemId(null);
                            setDockHoverTargetId(null);
                          }}
                          onClick={(e) => {
                            if (Date.now() - marqueeJustFinishedRef.current < 150) return;
                            if (
                              handleDetailCardMultiSelect(
                                item.id,
                                boardVisibleItems.map((x) => x.id),
                                e
                              )
                            ) {
                              return;
                            }
                            openItemViewer(item, boardVisibleItems);
                          }}
                          className={`group relative rounded-2xl border bg-[#16181F] shadow-sm cursor-pointer transition-all ${
                            itemViewMode === 'list'
                              ? 'p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5'
                              : 'p-3.5 flex flex-col justify-between gap-2'
                          } ${
                            isSelected
                              ? 'border-white ring-2 ring-white/50 bg-white/[0.06]'
                              : draggingItemId === item.id
                              ? 'opacity-45 border-white/30 scale-[0.98]'
                              : dragOverItemId === item.id
                              ? 'border-white ring-2 ring-white/40 scale-[1.01]'
                              : 'border-white/10 hover:border-white/25'
                          }`}
                        >
                          {selectMode && (
                            <button
                              type="button"
                              aria-label={isSelected ? 'ยกเลิกการเลือก' : 'เลือกรายการนี้'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelectItem(item.id);
                              }}
                              className={`absolute top-2.5 left-2.5 z-20 w-6 h-6 rounded-full border-2 flex items-center justify-center shadow-md transition-all ${
                                isSelected
                                  ? 'bg-white border-white text-zinc-950 scale-105'
                                  : 'bg-black/60 border-white/60 text-transparent hover:border-white'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </button>
                          )}
                          <div className={itemViewMode === 'list' ? 'flex items-center gap-3 min-w-0 flex-1' : ''}>
                            {item.thumbnail && (
                              <div
                                className={
                                  itemViewMode === 'list'
                                    ? 'relative rounded-xl overflow-hidden w-20 h-14 shrink-0 bg-zinc-950 border border-white/10'
                                    : 'relative rounded-xl overflow-hidden aspect-[16/9] mb-2.5 bg-zinc-950 border border-white/10'
                                }
                              >
                                <SmartThumb
                                  src={item.thumbnail}
                                  referer={item.mediaReferer || item.url}
                                  driveFileId={item.driveFileId}
                                  userId={authUser?.id}
                                  alt={item.title}
                                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                                  fallback={
                                    <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-zinc-500 bg-zinc-950">
                                      {item.type === 'video' ? <Video className="w-6 h-6" /> : item.type === 'image' ? <ImageIcon className="w-6 h-6" /> : item.type === 'file' ? <FileText className="w-6 h-6" /> : <Link2 className="w-6 h-6" />}
                                    </div>
                                  }
                                />
                                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center pointer-events-none">
                                  {item.type === 'video' ? (
                                    <span className="w-10 h-10 rounded-full bg-white/90 text-zinc-950 flex items-center justify-center shadow-lg">
                                      <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
                                    </span>
                                  ) : (
                                    <span className="opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-1 rounded-full bg-black/75 text-white text-[11px] font-medium inline-flex items-center gap-1 border border-white/20">
                                      <Maximize2 className="w-3 h-3" /> เปิดดู / ซูม
                                    </span>
                                  )}
                                </div>
                                {item.mediaItems && item.mediaItems.length > 1 && (
                                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-white text-[10.5px] font-semibold inline-flex items-center gap-1">
                                    <Layers className="w-3 h-3" /> {item.mediaItems.length} สื่อ
                                  </span>
                                )}
                                {item.type === 'video' && item.duration && (
                                  <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-white text-[10.5px] font-medium">
                                    {item.duration}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className={itemViewMode === 'list' ? 'min-w-0 flex-1' : ''}>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span
                                  className={`inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-0.5 rounded-full ${
                                    audioCard
                                      ? 'bg-sky-500/15 text-sky-300'
                                      : 'bg-white/[0.08] text-zinc-100'
                                  }`}
                                >
                                  {item.type === 'link' && <Link2 className="w-3 h-3" />}
                                  {item.type === 'image' && <ImageIcon className="w-3 h-3" />}
                                  {item.type === 'video' && <Video className="w-3 h-3" />}
                                  {audioCard && <Music className="w-3 h-3" />}
                                  {!audioCard && item.type === 'file' && <FileText className="w-3 h-3" />}
                                  {item.type === 'note' && <StickyNote className="w-3 h-3" />}
                                  {audioCard
                                    ? 'เสียง'
                                    : {
                                        link: 'ลิงก์',
                                        image: 'รูปภาพ',
                                        video: 'วิดีโอ',
                                        audio: 'เสียง',
                                        file: 'ไฟล์',
                                        note: 'โน้ต',
                                      }[item.type]}
                                </span>
                                {sectionLabel && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-zinc-300 max-w-[120px] truncate">
                                    <Folder className="w-2.5 h-2.5 shrink-0 text-sky-300" />
                                    <span className="truncate">{sectionLabel}</span>
                                  </span>
                                )}
                              </div>
                              {item.uploadStatus === 'uploading' ? (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-sky-300 shrink-0">
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  กำลังซิงค์ Drive...
                                </span>
                              ) : driveBgProgress?.active && driveBgProgress.itemId === item.id ? (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-sky-300 tabular-nums shrink-0">
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  {driveBgProgress.phase === 'downloading'
                                    ? 'กำลังดึงสื่อ...'
                                    : `ขึ้น Drive ${driveBgProgress.pct}%`}
                                </span>
                              ) : getAllItemDriveFileIds(item).length > 0 ? (
                                <span className="text-[11px] text-emerald-400/90 font-medium shrink-0">
                                  Google Drive{item.fileSizeMB ? ` • ${formatStorageMB(item.fileSizeMB)}` : ''}
                                </span>
                              ) : (
                                <span className="text-[11px] text-zinc-500 shrink-0">
                                  {item.storagePath
                                    ? `คลาวด์${item.fileSizeMB ? ` • ${formatStorageMB(item.fileSizeMB)}` : ''}`
                                    : item.localMediaId
                                      ? `ในเครื่อง${item.fileSizeMB ? ` • ${formatStorageMB(item.fileSizeMB)}` : ''}`
                                      : item.url && /^https?:\/\//i.test(item.url)
                                        ? `ลิงก์ • ${item.createdAt}`
                                        : `${item.type === 'note' ? 'โน้ต • ' : ''}${item.createdAt}`}
                                </span>
                              )}
                            </div>
                            <h4 className="font-semibold text-[13.5px] text-zinc-100 break-words">{item.title}</h4>
                            {item.content && (
                              <p className="text-[12.5px] text-zinc-300 mt-1 whitespace-pre-wrap line-clamp-3">
                                {item.content}
                              </p>
                            )}
                            {item.subtitle && !item.content && (
                              <p className="text-[12px] text-zinc-400 mt-0.5 truncate">{item.subtitle}</p>
                            )}
                            {item.tags && item.tags.length > 0 && itemViewMode !== 'list' && (
                              <div className="flex flex-wrap gap-1 mt-2">
                                {item.tags.map((tag) => (
                                  <button
                                    key={tag}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDetailTagFilter((prev) => (prev === tag ? null : tag));
                                    }}
                                    className={`px-2 py-0.5 rounded-full text-[10.5px] transition-colors ${
                                      detailTagFilter === tag
                                        ? 'bg-white text-zinc-950 font-semibold'
                                        : 'bg-white/[0.07] text-zinc-300 hover:bg-white/15'
                                    }`}
                                  >
                                    #{tag}
                                  </button>
                                ))}
                              </div>
                            )}
                            </div>
                          </div>

                          <ItemCardActions
                            item={item}
                            canDownload={canDownload}
                            canArchiveToDrive={
                              !item.driveFileId &&
                              !isItemArchivedToDrive(item) &&
                              Boolean(
                                (item.url && isCloudDownloadableMediaUrl(item.url) && (item.type === 'video' || item.type === 'audio' || item.type === 'image' || item.type === 'link')) ||
                                (item.mediaItems && item.mediaItems.some((m) => Boolean(m.url) && !m.driveFileId))
                              )
                            }
                            isArchivingToDrive={
                              archivingIds.includes(item.id) ||
                              Boolean(driveBgProgress?.active && driveBgProgress.itemId === item.id)
                            }
                            studioSend={studioSend}
                            disabledBusy={Boolean(bulkDownload)}
                            compact={itemViewMode === 'list'}
                            onOpenViewer={() => openItemViewer(item, boardVisibleItems)}
                            onShare={() => openShareDialogForItems([item], item.title, 'item')}
                            onDownload={() => handleDownloadItems([item], item.title)}
                            onArchiveToDrive={() => void handleArchiveItemToDrive(item)}
                            onSendStudioOs={() =>
                              void handleSendItemsToMps([item], 'ask', {
                                sourceBoardId: selectedBoard.id,
                                sourceItemId: item.id,
                                sourceTitle: item.title,
                              })
                            }
                            onEdit={() => openEditItem(selectedBoard.id, item)}
                            onCopy={() => {
                              if (item.url) {
                                handleCopyText(item.url);
                              } else if (item.content) {
                                handleCopyText(item.content, 'คัดลอกเนื้อหาแล้ว');
                              } else {
                                handleCopyText(item.title, 'คัดลอกชื่อรายการแล้ว');
                              }
                            }}
                            onDelete={() =>
                              setConfirmDelete({
                                title: `ย้าย "${item.title}" ไปถังขยะ?`,
                                description:
                                  'รายการนี้จะถูกย้ายไปยังถังขยะก่อน คุณสามารถเข้าไปกู้คืนหรือลบถาวรได้ภายหลัง',
                                confirmLabel: 'ย้ายไปถังขยะ',
                                onConfirm: () => deleteItemFromBoard(selectedBoard.id, item.id),
                              })
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
                );
              })()}
            </div>
            {/* Smart Drop Dock — appears automatically while dragging an item inside a board */}
            {draggingItemId && (
              <div className="px-4 py-2.5 border-t border-white/15 bg-zinc-950/95 backdrop-blur-md flex items-center gap-2 overflow-x-auto shrink-0">
                <span className="text-[11px] font-semibold text-zinc-400 whitespace-nowrap shrink-0">
                  ปล่อยเพื่อย้ายไปที่:
                </span>
                {[
                  { id: LOOSE_BOARD_ID, label: 'หน้าหลัก (นอกบอร์ด)', isPrivate: false },
                  ...(privateUnlocked || Boolean(state.privatePasscodeHash)
                    ? [{ id: PRIVATE_LOOSE_BOARD_ID, label: 'พื้นที่ส่วนตัว (นอกบอร์ด)', isPrivate: true }]
                    : []),
                  ...selectableBoards
                    .filter((b) => b.id !== selectedBoard.id)
                    .map((b) => ({ id: b.id, label: b.title, isPrivate: Boolean(b.isPrivate) })),
                ].map((dest) => {
                  const isOver = dockHoverTargetId === dest.id;
                  return (
                    <div
                      key={dest.id}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDockHoverTargetId(dest.id);
                      }}
                      onDragLeave={() => {
                        if (dockHoverTargetId === dest.id) setDockHoverTargetId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const itemId = draggingItemId;
                        setDraggingItemId(null);
                        setDragOverItemId(null);
                        setDockHoverTargetId(null);
                        if (!itemId) return;
                        const crossingPrivate = Boolean(selectedBoard.isPrivate) !== dest.isPrivate;
                        if (crossingPrivate) {
                          setConfirmDelete({
                            title: dest.isPrivate
                              ? `ย้ายรายการเข้าพื้นที่ส่วนตัว ("${dest.label}")?`
                              : `นำรายการออกจากพื้นที่ส่วนตัวไปที่ "${dest.label}"?`,
                            description: dest.isPrivate
                              ? 'รายการนี้จะถูกซ่อนไว้ในพื้นที่ส่วนตัวและต้องใช้รหัสผ่านในการเข้าดู'
                              : 'รายการนี้จะกลับมาแสดงในพื้นที่ปกติ',
                            confirmLabel: dest.isPrivate ? 'ย้ายเข้าส่วนตัว' : 'นำออกจากส่วนตัว',
                            variant: 'primary',
                            icon: dest.isPrivate ? 'lock' : 'unlock',
                            onConfirm: () =>
                              handleBulkMoveBoardItems(selectedBoard.id, [itemId], dest.id),
                          });
                        } else {
                          handleBulkMoveBoardItems(selectedBoard.id, [itemId], dest.id);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-xl border text-[11.5px] font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-all ${
                        isOver
                          ? 'bg-emerald-500 text-zinc-950 border-emerald-300 scale-105 font-bold shadow-lg'
                          : 'bg-white/[0.07] border-white/15 text-zinc-200'
                      }`}
                    >
                      {dest.isPrivate && <Lock className="w-3 h-3 shrink-0" />}
                      {dest.label}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1B: MULTI-BOARD SNAP LAYOUT WORKSPACE */}
      <BoardWorkspaceModal
        open={workspaceOpen}
        layout={workspaceLayout}
        paneTargets={workspacePanes}
        looseBoardId={LOOSE_BOARD_ID}
        privateLooseBoardId={PRIVATE_LOOSE_BOARD_ID}
        boards={selectableBoards}
        looseItems={looseItems}
        privateLooseItems={privateLooseItems}
        privateUnlocked={privateUnlocked}
        hasPrivatePasscode={Boolean(state.privatePasscodeHash)}
        onChangeLayout={setWorkspaceLayout}
        onChangePaneTarget={(paneIdx, targetId) => {
          setWorkspacePanes((prev) => {
            const next = [...prev];
            next[paneIdx] = targetId;
            return next;
          });
        }}
        onSwitchToSingle={(boardId) => {
          setWorkspaceOpen(false);
          if (boardId) {
            setSelectedBoardId(boardId);
            setDetailFilter('all');
          }
        }}
        onClose={() => setWorkspaceOpen(false)}
        onMoveItem={(sourceBoardId, itemId, targetBoardId) => {
          const srcBoard = state.boards.find((b) => b.id === sourceBoardId);
          const dstBoard = state.boards.find((b) => b.id === targetBoardId);
          const srcPrivate = sourceBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(srcBoard?.isPrivate);
          const dstPrivate = targetBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(dstBoard?.isPrivate);
          if (srcPrivate !== dstPrivate) {
            const dstName =
              targetBoardId === LOOSE_BOARD_ID
                ? 'หน้าหลัก (นอกบอร์ด)'
                : targetBoardId === PRIVATE_LOOSE_BOARD_ID
                ? 'พื้นที่ส่วนตัว (นอกบอร์ด)'
                : dstBoard?.title || 'บอร์ดปลายทาง';
            setConfirmDelete({
              title: dstPrivate
                ? `ย้ายรายการเข้าพื้นที่ส่วนตัว ("${dstName}")?`
                : `นำรายการออกจากพื้นที่ส่วนตัวไปที่ "${dstName}"?`,
              description: dstPrivate
                ? 'รายการนี้จะถูกซ่อนไว้ในพื้นที่ส่วนตัวและต้องใช้รหัสผ่านในการเข้าดู'
                : 'รายการนี้จะกลับมาแสดงในพื้นที่ปกติ',
              confirmLabel: dstPrivate ? 'ย้ายเข้าส่วนตัว' : 'นำออกจากส่วนตัว',
              variant: 'primary',
              icon: dstPrivate ? 'lock' : 'unlock',
              onConfirm: () => handleBulkMoveBoardItems(sourceBoardId, [itemId], targetBoardId),
            });
          } else {
            handleBulkMoveBoardItems(sourceBoardId, [itemId], targetBoardId);
          }
        }}
        onOpenViewer={(item, list) => openItemViewer(item, list)}
        onOpenEdit={(boardId, item) => openEditItem(boardId, item)}
        onAddItem={(boardId) => openUniversalSave(boardId)}
        onUnlockPrivateInPlace={openPrivateUnlockInPlace}
      />



      {/* MODAL 2: CREATE NEW BOARD */}
      {createBoardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
            onClick={() => setCreateBoardOpen(false)}
          />
          <form
            onSubmit={handleCreateBoard}
            className="relative z-10 w-full max-w-md bg-[#121318]/95 backdrop-blur-xl rounded-[24px] shadow-2xl border border-white/10 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-white">สร้างบอร์ดใหม่</h3>
              <button
                type="button"
                onClick={() => setCreateBoardOpen(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-white/[0.07]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">ชื่อบอร์ด</label>
              <input
                type="text"
                required
                value={newBoardTitle}
                onChange={(e) => setNewBoardTitle(e.target.value)}
                placeholder="เช่น เครื่องมือ AI, ลิงก์สำคัญ, แพลนเที่ยว..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-white/30"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">หมวดหมู่</label>
                <CustomSelect
                  value={newBoardIcon}
                  onChange={(val) => setNewBoardIcon(val as Board['iconKey'])}
                  options={BOARD_ICON_OPTIONS}
                />
              </div>

              <div>
                <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">รูปแบบการ์ด</label>
                <CustomSelect
                  value={newBoardLayout}
                  onChange={(val) => setNewBoardLayout(val as BoardLayout)}
                  options={BOARD_LAYOUT_OPTIONS}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[12.5px] font-medium text-zinc-300">สีของบอร์ด (ไม่บังคับ)</label>
                {newBoardColor && (
                  <button
                    type="button"
                    onClick={() => setNewBoardColor('')}
                    className="text-[11px] text-zinc-400 hover:text-white underline"
                  >
                    ใช้สีเริ่มต้น
                  </button>
                )}
              </div>
              <div className="grid grid-cols-8 gap-2 p-2.5 rounded-xl bg-zinc-950/90 border border-white/10">
                {BOARD_COLOR_PALETTE.map((swatch) => {
                  const active = newBoardColor.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.name}
                      onClick={() => setNewBoardColor(active ? '' : swatch.hex)}
                      style={{ backgroundColor: swatch.hex }}
                      className={`w-6 h-6 rounded-full mx-auto transition-transform hover:scale-110 flex items-center justify-center ${
                        active ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950 scale-110' : ''
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5 text-zinc-950 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">
                รายการที่ต้องทำเริ่มต้น (ไม่บังคับ — 1 บรรทัดต่อ 1 งาน)
              </label>
              <textarea
                rows={3}
                value={newBoardTasks}
                onChange={(e) => setNewBoardTasks(e.target.value)}
                placeholder="เช่น รวบรวมลิงก์อ้างอิง&#10;สรุปประเด็นสำคัญ"
                className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateBoardOpen(false)}
                className="px-4 py-2 rounded-xl text-[13px] font-medium text-zinc-300 hover:bg-white/10"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[13px] font-semibold shadow-md"
              >
                สร้างบอร์ด
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: UNIVERSAL SAVE (Multi-file Drag & Drop + Thumbnails + Upload Progress) */}
      {universalSaveOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center px-3 sm:px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          onDragOver={(e) => {
            e.preventDefault();
            setModalDragging(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setModalDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setModalDragging(false);
            const files = e.dataTransfer.files;
            const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
            void processDroppedFilesOrText(files, text, true);
          }}
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !uploadProgress?.active && setUniversalSaveOpen(false)}
          />
          <form
            onSubmit={handleUniversalSaveSubmit}
            onPaste={(e) => {
              const files = e.clipboardData?.files;
              if (files && files.length > 0) {
                e.preventDefault();
                void processDroppedFilesOrText(files, undefined, true);
              }
            }}
            className={`relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[#121318] rounded-[24px] shadow-2xl border p-6 space-y-4 transition-all ${
              modalDragging ? 'border-white ring-2 ring-white/40' : 'border-white/10'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-lg text-white">บันทึกด่วน</h3>
                <p className="text-[12px] text-zinc-400">
                  ลากหลายไฟล์มาวางในหน้าต่างนี้ กด Ctrl+V วางรูป หรือวางลิงก์ได้เลย
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingUniversal || uploadProgress?.active}
                onClick={() => setUniversalSaveOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/[0.08] disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {queuedFiles.length === 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {(
                  [
                    { id: 'link', label: 'ลิงก์', icon: Link2 },
                    { id: 'image', label: 'รูปภาพ', icon: ImageIcon },
                    { id: 'video', label: 'วิดีโอ', icon: Video },
                    { id: 'audio', label: 'เสียง', icon: Music },
                    { id: 'file', label: 'ไฟล์', icon: FileText },
                    { id: 'note', label: 'โน้ต', icon: StickyNote },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = saveType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSaveType(t.id)}
                      className={`py-2 rounded-xl text-[12px] font-medium flex flex-col items-center gap-1 border transition-all ${
                        active
                          ? 'bg-white text-zinc-950 border-white font-semibold shadow-sm'
                          : 'bg-zinc-900/80 border-white/10 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">
                ตำแหน่งที่บันทึก
              </label>
              <CustomSelect
                value={saveTargetBoardId}
                onChange={(val) => {
                  setSaveTargetBoardId(val);
                  setSaveTargetSectionId('');
                }}
                options={
                  nav === 'private' && privateUnlocked
                    ? [
                        {
                          value: PRIVATE_LOOSE_BOARD_ID,
                          label: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
                          sublabel: 'วางเป็นการ์ดเดี่ยวในพื้นที่ส่วนตัว',
                        },
                        ...selectableBoards
                          .filter((b) => b.isPrivate)
                          .map((b) => ({
                            value: b.id,
                            label: b.title,
                            sublabel: `ส่วนตัว • ${b.items.length} รายการ`,
                          })),
                        {
                          value: '__new__',
                          label: '+ สร้างบอร์ดส่วนตัวใหม่ตรงนี้...',
                          accent: true,
                        },
                      ]
                    : [
                        {
                          value: LOOSE_BOARD_ID,
                          label: 'หน้าหลัก (นอกบอร์ด)',
                          sublabel: 'วางเป็นการ์ดเดี่ยวบนหน้าหลัก',
                        },
                        ...selectableBoards
                          .filter((b) => !b.isPrivate)
                          .map((b) => ({
                            value: b.id,
                            label: b.title,
                            sublabel: `${b.items.length} รายการ`,
                          })),
                        {
                          value: '__new__',
                          label: '+ สร้างบอร์ดใหม่ตรงนี้...',
                          accent: true,
                        },
                      ]
                }
              />
              {saveTargetBoardId === '__new__' && (
                <input
                  type="text"
                  required
                  value={inlineNewBoardName}
                  onChange={(e) => setInlineNewBoardName(e.target.value)}
                  placeholder="พิมพ์ชื่อบอร์ดใหม่ เช่น คลิปหน้าจอ, งานด่วน..."
                  className="mt-2 w-full px-3.5 py-2.5 rounded-2xl bg-zinc-950/90 border border-white/25 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                />
              )}
              {(() => {
                const targetBoardForSec = state.boards.find((b) => b.id === saveTargetBoardId);
                const secs = targetBoardForSec?.sections ?? [];
                if (secs.length === 0) return null;
                return (
                  <div className="mt-2.5">
                    <label className="block text-[12px] font-medium text-zinc-400 mb-1">
                      หมวดหมู่ย่อยในบอร์ด (ไม่บังคับ)
                    </label>
                    <CustomSelect
                      value={saveTargetSectionId}
                      onChange={setSaveTargetSectionId}
                      options={[
                        { value: '', label: 'ระดับหลักของบอร์ด (ไม่ระบุหมวด)' },
                        ...secs.map((s) => ({
                          value: s.id,
                          label: s.name,
                          sublabel: 'หมวดหมู่ย่อย',
                        })),
                      ]}
                    />
                  </div>
                );
              })()}
            </div>

            {/* Hidden File Inputs placed OUTSIDE clickable dropzone so mobile buttons never bubble */}
            <input
              ref={galleryFileInputRef}
              type="file"
              multiple
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                void processDroppedFilesOrText(e.target.files, undefined, true);
                e.target.value = '';
              }}
            />
            <input
              ref={universalFileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void processDroppedFilesOrText(e.target.files, undefined, true);
                e.target.value = '';
              }}
            />

            {/* Drag & Drop Multi-file Zone */}
            <div
              onClick={() => !uploadProgress?.active && universalFileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-4 text-center cursor-pointer transition-all ${
                modalDragging
                  ? 'border-white bg-white/10'
                  : 'border-white/15 bg-zinc-950/60 hover:border-white/30 hover:bg-white/[0.04]'
              }`}
            >
              <div className="flex flex-col items-center gap-1.5">
                <div className="w-10 h-10 rounded-xl bg-white/10 text-zinc-100 flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <p className="text-[13px] font-medium text-zinc-100">
                  {modalDragging
                    ? 'ปล่อยไฟล์ที่นี่ได้เลย!'
                    : 'คลิกเลือกไฟล์ หรือลากไฟล์มาวางที่นี่ (เลือกได้หลายไฟล์พร้อมกัน)'}
                </p>
                <p className="text-[11.5px] text-zinc-500">
                  รองรับรูปภาพ วิดีโอ (.mp4/.webm) PDF และไฟล์ทั่วไป — กดที่ภาพปกในคิวเพื่อพรีวิวเล่นได้เลย
                </p>
              </div>
            </div>

            {/* Mobile-only direct Photo Picker & All-Files buttons (hidden on desktop) */}
            <div className="grid grid-cols-2 gap-2 md:hidden">
              <button
                type="button"
                disabled={Boolean(uploadProgress?.active)}
                onClick={(e) => {
                  e.stopPropagation();
                  galleryFileInputRef.current?.click();
                }}
                className="py-2.5 px-3 rounded-xl bg-white text-zinc-950 font-semibold text-[12.5px] flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] disabled:opacity-50"
              >
                <ImageIcon className="w-4 h-4" />
                รูป / วิดีโอ (แกลเลอรี)
              </button>
              <button
                type="button"
                disabled={Boolean(uploadProgress?.active)}
                onClick={(e) => {
                  e.stopPropagation();
                  universalFileInputRef.current?.click();
                }}
                className="py-2.5 px-3 rounded-xl bg-white/[0.08] border border-white/15 text-zinc-100 font-medium text-[12.5px] flex items-center justify-center gap-1.5 active:scale-[0.98] disabled:opacity-50"
              >
                <FileText className="w-4 h-4" />
                ไฟล์อื่น
              </button>
            </div>

            {/* Queued Multi-File Preview List */}
            {queuedFiles.length > 0 && (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                <div className="flex items-center justify-between text-[12px] text-zinc-400">
                  <span>ไฟล์ที่รออัปโหลด ({queuedFiles.length} ไฟล์) • กดที่ปกเพื่อเล่น/ดูตัวอย่าง</span>
                  <button
                    type="button"
                    disabled={uploadProgress?.active}
                    onClick={() => setQueuedFiles([])}
                    className="text-rose-400 hover:text-rose-300 text-[11.5px] shrink-0 ml-2"
                  >
                    ล้างทั้งหมด
                  </button>
                </div>
                {queuedFiles.map((q) => (
                  <div
                    key={q.id}
                    className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-900/90 border border-white/10"
                  >
                    <button
                      type="button"
                      title="กดเพื่อเปิดดู / เล่นตัวอย่าง"
                      onClick={() =>
                        openItemViewer(
                          {
                            id: q.id,
                            type: q.type,
                            title: q.title || q.file.name,
                            subtitle: `${q.sizeMB.toFixed(2)} MB`,
                            thumbnail: q.thumbnail || undefined,
                            fileSizeMB: q.sizeMB,
                            duration: q.duration,
                            mimeType: q.file.type || undefined,
                            fileName: q.file.name,
                            createdAt: 'ตัวอย่างก่อนบันทึก',
                          },
                          [],
                          q.file
                        )
                      }
                      className="group relative w-16 h-11 rounded-lg overflow-hidden bg-zinc-950 border border-white/15 hover:border-white/50 flex items-center justify-center shrink-0 transition-all"
                    >
                      {q.thumbnail ? (
                        <>
                          <img
                            src={q.thumbnail}
                            alt={q.title}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute inset-0 bg-black/35 group-hover:bg-black/50 flex items-center justify-center transition-colors">
                            {q.type === 'video' ? (
                              <Play className="w-4 h-4 text-white fill-white" />
                            ) : (
                              <Maximize2 className="w-3.5 h-3.5 text-white" />
                            )}
                          </span>
                        </>
                      ) : q.type === 'video' ? (
                        <Play className="w-4 h-4 text-white fill-white" />
                      ) : q.type === 'image' ? (
                        <ImageIcon className="w-4 h-4 text-zinc-300" />
                      ) : q.convertedUrl ? (
                        <Link2 className="w-4 h-4 text-emerald-300" />
                      ) : (
                        <FileText className="w-4 h-4 text-zinc-300" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <input
                        type="text"
                        value={q.title}
                        disabled={uploadProgress?.active}
                        onChange={(e) => {
                          const v = e.target.value;
                          setQueuedFiles((prev) =>
                            prev.map((item) => (item.id === q.id ? { ...item, title: v } : item))
                          );
                        }}
                        className="w-full bg-transparent text-[13px] font-medium text-zinc-100 focus:outline-none border-b border-transparent focus:border-white/30 truncate"
                      />
                      <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                        {q.convertedUrl ? (
                          <span className="text-emerald-300 font-medium">
                            ช็อตคัต → ลิงก์เว็บ • {q.convertedUrl}
                          </span>
                        ) : (
                          <>
                            {q.sizeMB.toFixed(2)} MB
                            {q.duration ? ` • ${q.duration}` : ''}
                            {driveConnected
                              ? ' • ซิงค์ขึ้น Google Drive'
                              : q.sizeMB > 48
                              ? ' • เก็บในเครื่อง (เชื่อมต่อ Drive เพื่อซิงค์)'
                              : ''}
                            {q.status === 'uploading' && ' • กำลังอัปโหลด...'}
                            {q.status === 'done' && ' • เสร็จแล้ว'}
                          </>
                        )}
                      </p>
                    </div>
                    {q.status === 'uploading' ? (
                      <Loader2 className="w-4 h-4 text-white animate-spin shrink-0" />
                    ) : (
                      <button
                        type="button"
                        disabled={uploadProgress?.active}
                        aria-label="เอาไฟล์ออก"
                        onClick={() =>
                          setQueuedFiles((prev) => prev.filter((item) => item.id !== q.id))
                        }
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/10 shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Optional Tags Input */}
            <div>
              <label className="block text-[12px] font-medium text-zinc-400 mb-1">
                แท็ก <span className="text-zinc-500 font-normal">(ไม่บังคับ — คั่นด้วยเว้นวรรค เช่น งาน สำคัญ)</span>
              </label>
              <input
                type="text"
                value={saveTagsInput}
                onChange={(e) => setSaveTagsInput(e.target.value)}
                placeholder="เช่น คลิปสอน ไอเดีย ดูทีหลัง"
                className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-white/30"
              />
            </div>

            {/* URL / Note Inputs (shown when not uploading queued files) */}
            {queuedFiles.length === 0 && (
              <>
                <div>
                  <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">
                    ชื่อรายการ <span className="text-zinc-500 font-normal">(ไม่บังคับ — ดึงจากลิงก์ให้อัตโนมัติ)</span>
                  </label>
                  <input
                    type="text"
                    value={saveTitle}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSaveTitle(v);
                      userEditedTitleRef.current = v.trim().length > 0;
                    }}
                    placeholder="เช่น เว็บหาฟอนต์ฟรี หรือปล่อยว่างให้ดึงจากลิงก์/โน้ต"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                </div>

                <div>
                  <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">
                    {saveType === 'note'
                      ? 'เนื้อหาโน้ต'
                      : 'วางลิงก์ (ดึงชื่อโพสต์ คำอธิบาย และรูปปกอัตโนมัติ)'}
                  </label>
                  {saveType === 'note' ? (
                    <textarea
                      rows={3}
                      value={saveUrlOrContent}
                      onChange={(e) => setSaveUrlOrContent(e.target.value)}
                      placeholder="พิมพ์โน้ตสำคัญที่อยากจำ..."
                      className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                    />
                  ) : (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={saveUrlOrContent}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSaveUrlOrContent(val);
                          if (/^https?:\/\//i.test(val.trim())) {
                            setSaveType(detectItemTypeFromInput(val));
                            const yt = getYouTubeThumbnail(val.trim());
                            if (yt) setSaveThumbnail(yt);
                          }
                        }}
                        placeholder="https://..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                      />
                      {linkPreviewLoading && (
                        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-[12px] text-zinc-400">
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-zinc-300" />
                          <span>กำลังดึงชื่อโพสต์ คำอธิบาย และรูปปกจากลิงก์...</span>
                        </div>
                      )}
                      {!linkPreviewLoading && linkPreview && (
                        <div className="rounded-xl bg-white/[0.04] border border-white/15 p-2.5 space-y-2.5">
                          <div className="flex items-start gap-2.5">
                            {linkPreview.image && !linkPreviewImgError ? (
                              <SmartThumb
                                src={linkPreview.image}
                                referer={linkPreview.finalUrl || linkPreview.url}
                                alt=""
                                className="w-16 h-16 rounded-lg object-cover shrink-0 bg-zinc-900 border border-white/10"
                                fallback={
                                  <div className="w-16 h-16 rounded-lg shrink-0 bg-white/[0.06] border border-white/10 flex items-center justify-center text-zinc-400">
                                    <Link2 className="w-5 h-5" />
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-16 h-16 rounded-lg shrink-0 bg-white/[0.06] border border-white/10 flex items-center justify-center text-zinc-400">
                                <Link2 className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10.5px] font-medium px-1.5 py-0.5 rounded bg-white/10 text-zinc-200">
                                    {linkPreview.siteName || getPlatformDisplayName(linkPreview.platform, linkPreview.url)}
                                  </span>
                                  {linkPreview.mediaItems && linkPreview.mediaItems.length > 0 && (
                                    <span className="text-[10.5px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 inline-flex items-center gap-1">
                                      <Layers className="w-2.5 h-2.5" />
                                      พบ {linkPreview.mediaItems.length} สื่อ
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const u = extractFirstUrl(saveUrlOrContent);
                                    if (u) {
                                      userEditedTitleRef.current = false;
                                      userEditedDescriptionRef.current = false;
                                      setSaveDescription('');
                                      void runLinkPreviewLookup(u, true);
                                    }
                                  }}
                                  className="text-[11px] text-zinc-400 hover:text-white underline underline-offset-2 shrink-0"
                                >
                                  ดึงใหม่
                                </button>
                              </div>
                              <p className="text-[12.5px] font-medium text-zinc-100 line-clamp-1">
                                {linkPreview.title || 'พร้อมบันทึก'}
                              </p>
                              {linkPreview.description && (
                                <p className="text-[11.5px] text-zinc-400 line-clamp-2">
                                  {linkPreview.description}
                                </p>
                              )}
                            </div>
                          </div>

                          {linkPreview.mediaItems && linkPreview.mediaItems.length > 1 && (
                            <div className="space-y-2 pt-1.5 border-t border-white/10">
                              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                                {linkPreview.mediaItems.slice(0, 12).map((m, idx) => (
                                  <div
                                    key={`${m.url}-${idx}`}
                                    className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-zinc-900 border border-white/10"
                                  >
                                    <SmartThumb
                                      src={m.kind === 'image' ? m.url : m.thumb}
                                      referer={linkPreview.finalUrl || linkPreview.url}
                                      alt=""
                                      className="w-full h-full object-cover"
                                      fallback={
                                        <div className="w-full h-full flex items-center justify-center text-zinc-400">
                                          {m.kind === 'video' ? <Video className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
                                        </div>
                                      }
                                    />
                                    {m.kind === 'video' && (
                                      <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[8px] font-bold text-white">
                                        MP4
                                      </span>
                                    )}
                                  </div>
                                ))}
                                {linkPreview.mediaItems.length > 12 && (
                                  <span className="text-[11px] text-zinc-400 px-1.5 shrink-0">
                                    +{linkPreview.mediaItems.length - 12}
                                  </span>
                                )}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSaveMultiMediaMode('bundle')}
                                  className={`px-2.5 py-2 sm:py-1.5 rounded-lg text-[11.5px] sm:text-[11px] font-medium border transition-colors ${
                                    saveMultiMediaMode === 'bundle'
                                      ? 'bg-white text-zinc-950 border-white'
                                      : 'bg-white/[0.04] text-zinc-300 border-white/10 hover:bg-white/[0.08]'
                                  }`}
                                >
                                  รวมเป็น 1 โพสต์ (ดูแบบสไลด์)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSaveMultiMediaMode('split')}
                                  className={`px-2.5 py-2 sm:py-1.5 rounded-lg text-[11.5px] sm:text-[11px] font-medium border transition-colors ${
                                    saveMultiMediaMode === 'split'
                                      ? 'bg-white text-zinc-950 border-white'
                                      : 'bg-white/[0.04] text-zinc-300 border-white/10 hover:bg-white/[0.08]'
                                  }`}
                                >
                                  แยกเก็บเป็น {linkPreview.mediaItems.length} รายการ
                                </button>
                              </div>
                            </div>
                          )}

                          {linkPreview.mediaItems && linkPreview.mediaItems.length > 0 && (
                            <div className="pt-1.5 border-t border-white/10">
                              {driveConnected ? (
                                <label className="flex items-start gap-2.5 cursor-pointer select-none py-0.5">
                                  <input
                                    type="checkbox"
                                    checked={saveArchiveLinkToDrive}
                                    onChange={(e) => setSaveArchiveLinkToDrive(e.target.checked)}
                                    className="mt-0.5 w-4 h-4 rounded border-white/25 bg-zinc-900 accent-sky-400 cursor-pointer shrink-0"
                                  />
                                  <span className="text-[11.5px] leading-snug text-zinc-200">
                                    เก็บสำเนาสื่อจริงลง Google Drive ({linkPreview.mediaItems.length} ไฟล์)
                                    <span className="block text-[10.5px] text-zinc-400">
                                      กันลิงก์หมดอายุหรือโพสต์ถูกลบ เปิดดูและโหลดได้ถาวร
                                    </span>
                                  </span>
                                </label>
                              ) : (
                                <p className="text-[11px] text-zinc-400">
                                  บันทึกเป็นลิงก์ (เชื่อมต่อ Google Drive ในหน้าตั้งค่าหากต้องการเก็บสำเนาไฟล์จริงถาวร)
                                </p>
                              )}
                            </div>
                          )}

                          {linkPreview.warning && (
                            <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-400/20 rounded-lg px-2.5 py-1.5">
                              {linkPreview.warning}
                            </p>
                          )}
                        </div>
                      )}
                      {extractFirstUrl(saveUrlOrContent) && (
                        <div>
                          <label className="block text-[12px] font-medium text-zinc-400 mb-1">
                            คำอธิบาย / แคปชัน <span className="text-zinc-500 font-normal">(แก้ไขเพิ่มเติมได้)</span>
                          </label>
                          <textarea
                            rows={2}
                            value={saveDescription}
                            onChange={(e) => {
                              userEditedDescriptionRef.current = true;
                              setSaveDescription(e.target.value);
                            }}
                            placeholder="ดึงจากโพสต์ให้อัตโนมัติ หรือพิมพ์สรุปสั้นๆ เพื่อให้ค้นหาง่ายขึ้น..."
                            className="w-full px-3 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-white/30"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Upload Progress Bar */}
            {uploadProgress?.active && (
              <div className="rounded-xl bg-white/[0.06] border border-white/15 p-3 space-y-2">
                <div className="flex items-center justify-between text-[12px] text-zinc-200">
                  <span className="flex items-center gap-2 truncate">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span className="truncate">{uploadProgress.label}</span>
                  </span>
                  <span className="font-semibold tabular-nums shrink-0 ml-2">
                    {uploadProgress.percent !== undefined
                      ? `${uploadProgress.percent}%`
                      : uploadProgress.total > 0
                      ? `${Math.round((uploadProgress.current / uploadProgress.total) * 100)}%`
                      : ''}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-white transition-all duration-200"
                    style={{
                      width: `${
                        uploadProgress.percent !== undefined
                          ? Math.max(4, uploadProgress.percent)
                          : uploadProgress.total > 0
                          ? Math.max(12, Math.round((uploadProgress.current / uploadProgress.total) * 100))
                          : 35
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="sticky bottom-0 z-10 -mx-5 sm:-mx-6 px-5 sm:px-6 pt-3 pb-1 mt-2 bg-[#121318]/95 backdrop-blur-md border-t border-white/10 flex justify-end gap-2">
              <button
                type="button"
                disabled={isSavingUniversal || uploadProgress?.active}
                onClick={() => setUniversalSaveOpen(false)}
                className="px-4 py-2 rounded-xl text-[13px] font-medium text-zinc-300 hover:bg-white/10 disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={
                  isSavingUniversal ||
                  uploadProgress?.active ||
                  (queuedFiles.length === 0 && !saveUrlOrContent.trim() && !saveTitle.trim())
                }
                className="px-5 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[13px] font-semibold shadow-md disabled:opacity-40 inline-flex items-center gap-2"
              >
                {(isSavingUniversal || uploadProgress?.active) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isSavingUniversal || uploadProgress?.active
                  ? 'กำลังบันทึก...'
                  : queuedFiles.length > 1
                  ? `บันทึกทั้งหมด (${queuedFiles.length} ไฟล์)`
                  : 'บันทึกเลย'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 4: GOOGLE LOGIN & CROSS-DEVICE SYNC */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
            onClick={() => setAuthModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-[#121318]/95 backdrop-blur-xl rounded-[24px] shadow-2xl border border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GoogleIcon className="w-5 h-5" />
                <h3 className="font-bold text-lg text-white">ล็อกอินด้วย Google</h3>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-white/[0.07]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isCloudConfigured ? (
              <div className="space-y-3 text-[13px] text-zinc-300 leading-relaxed">
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-900">
                  ยังไม่ได้เชื่อมต่อคีย์ <strong>Supabase</strong> ในไฟล์ <code className="px-1 bg-white rounded">.env</code> (ตอนนี้ข้อมูลยังบันทึกในเครื่องให้ตามปกติ)
                </div>
                <p className="font-medium text-zinc-200">เปิดใช้งานล็อกอินด้วย Google ฟรี (ดูวิธีละเอียดใน README.md):</p>
                <ol className="list-decimal list-inside space-y-1 text-[12.5px] text-zinc-300">
                  <li>สร้างโปรเจกต์ฟรีที่ <strong>supabase.com</strong> แล้วรัน <code className="px-1 bg-white/[0.07] rounded">supabase-schema.sql</code></li>
                  <li>เปิด <strong>Google Provider</strong> ใน Supabase Authentication</li>
                  <li>ใส่ <code className="px-1 bg-white/[0.07] rounded">VITE_SUPABASE_URL</code> และ <code className="px-1 bg-white/[0.07] rounded">VITE_SUPABASE_ANON_KEY</code> ลงไฟล์ <code className="px-1 bg-white/[0.07] rounded">.env</code> แล้วรีสตาร์ตแอป</li>
                </ol>
              </div>
            ) : authUser ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-[13px] text-emerald-100 flex items-center gap-3">
                  {displayAvatarUrl && !avatarError && (
                    <img
                      src={displayAvatarUrl}
                      alt={displayAccountName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                      className="w-10 h-10 rounded-full object-cover border border-emerald-400/40"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{displayAccountName}</p>
                    <p className="text-[12px] text-emerald-300 truncate">{authUser.email}</p>
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-zinc-900/90 border border-white/10 text-[12.5px] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-100">พื้นที่เก็บไฟล์ Google Drive</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        driveConnected
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {driveConnected ? 'เชื่อมต่อแล้ว' : 'ยังไม่เชื่อมต่อ'}
                    </span>
                  </div>
                  <p className="text-zinc-400 text-[12px]">
                    {driveConnected
                      ? driveQuota
                        ? `ใช้ไป ${formatStorageMB(driveQuota.usageMB)} / ${driveQuota.isUnlimited ? 'ไม่จำกัด' : formatStorageMB(driveQuota.limitMB)} • เก็บในโฟลเดอร์ "Pinora Media" ไม่จำกัดขนาดต่อไฟล์`
                        : 'พร้อมอัปโหลดรูปและวิดีโอขนาดใหญ่ลงโฟลเดอร์ "Pinora Media" ใน Google Drive ของคุณ'
                      : 'กดเชื่อมต่อสิทธิ์ Google Drive เพื่ออัปโหลดคลิป 200 MB+ / หลาย GB ซิงค์ข้ามมือถือและคอมได้ทันที'}
                  </p>
                  {!driveConnected ? (
                    <button
                      type="button"
                      disabled={authLoading}
                      onClick={() => void handleGoogleLogin('basic')}
                      className="w-full py-2 px-3 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 font-semibold text-[12.5px] flex items-center justify-center gap-2"
                    >
                      <GoogleIcon className="w-4 h-4" />
                      เชื่อมต่อ Google Drive (ไม่จำกัดขนาดไฟล์)
                    </button>
                  ) : null}
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <label className="block text-[11.5px] font-medium text-zinc-300">
                      ตั้งเพดานกันเต็มสำหรับ Pinora
                    </label>
                    <CustomSelect
                      value={String(state.driveCapMB || 0)}
                      onChange={(val) => {
                        const nextCap = Number(val) || 0;
                        updateState((prev) => ({ ...prev, driveCapMB: nextCap }));
                        showToast(
                          nextCap === 0
                            ? 'ปรับเป็นใช้ตามพื้นที่จริงของ Google Drive แล้ว'
                            : `ตั้งเพดานกันเต็มไว้ที่ ${formatStorageMB(nextCap)} แล้ว`
                        );
                      }}
                      options={DRIVE_CAP_OPTIONS}
                    />
                    <p className="text-[11px] text-zinc-500">
                      เมื่อกดออกจากระบบ แอปจะล้างแคชไฟล์รูปและวิดีโอในเครื่องนี้ให้เกลี้ยงอัตโนมัติ
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleManualSync}
                    className="flex-1 py-2.5 rounded-xl bg-white text-zinc-950 text-[13px] font-semibold hover:bg-zinc-200"
                  >
                    ซิงค์ข้อมูลตอนนี้
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthModalOpen(false);
                      setConfirmDelete({
                        title: 'ยืนยันออกจากระบบ?',
                        description:
                          'ข้อมูลที่ซิงค์บนคลาวด์และ Google Drive จะยังปลอดภัยเหมือนเดิม และระบบจะล้างแคชรูป/วิดีโอในเครื่องนี้ให้อัตโนมัติ',
                        confirmLabel: 'ออกจากระบบ',
                        onConfirm: () => {
                          void handleSignOut();
                        },
                      });
                    }}
                    className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-300 text-[13px] font-medium hover:bg-rose-500/25"
                  >
                    ออกจากระบบ
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-[13px] text-zinc-400">
                  เข้าสู่ระบบด้วยบัญชี Google เพื่อซิงค์บอร์ด ลิงก์ รูปภาพ และโน้ตทั้งหมดข้ามมือถือและคอมพิวเตอร์อัตโนมัติ
                </p>

                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void handleGoogleLogin('basic')}
                  className="w-full py-3 px-4 rounded-xl bg-white border border-white/20 hover:bg-zinc-200 text-zinc-950 font-semibold text-[14px] flex items-center justify-center gap-2.5 shadow-sm transition-all"
                >
                  <GoogleIcon className="w-5 h-5" />
                  {authLoading ? 'กำลังเปิดหน้าล็อกอิน Google...' : 'ดำเนินการต่อด้วย Google'}
                </button>

                {authError && (
                  <p className="text-[12.5px] text-rose-300 bg-rose-500/15 border border-rose-400/30 p-3 rounded-xl">{authError}</p>
                )}

                <p className="text-[11.5px] text-zinc-500 text-center pt-1">
                  การเข้าสู่ระบบแสดงว่าคุณยอมรับ{' '}
                  <a
                    href="./privacy.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-zinc-300 hover:text-white underline underline-offset-2"
                  >
                    Privacy Policy
                  </a>{' '}
                  และ{' '}
                  <a
                    href="./terms.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-zinc-300 hover:text-white underline underline-offset-2"
                  >
                    Terms of Service
                  </a>
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 5: EDIT LOCAL PROFILE NAME */}
      {profileEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
            onClick={() => setProfileEditOpen(false)}
          />
          <form
            onSubmit={handleSaveProfileName}
            className="relative z-10 w-full max-w-sm bg-[#121318]/95 backdrop-blur-xl rounded-[24px] shadow-2xl border border-white/10 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-white">แก้ไขชื่อโปรไฟล์</h3>
              <button
                type="button"
                onClick={() => setProfileEditOpen(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-white/[0.07]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">ชื่อที่แสดง</label>
              <input
                type="text"
                required
                value={editProfileName}
                onChange={(e) => setEditProfileName(e.target.value)}
                placeholder="เช่น ชื่อเล่นของคุณ"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-white/30"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setProfileEditOpen(false)}
                className="px-4 py-2 rounded-xl text-[13px] text-zinc-300 hover:bg-white/10"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[13px] font-semibold"
              >
                บันทึก
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 6: EDIT & MOVE ITEM */}
      {editingItem && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setEditingItem(null)}
          />
          <form
            onSubmit={handleSaveEditedItem}
            className="relative z-10 w-full max-w-md bg-[#121318] rounded-[24px] shadow-2xl border border-white/15 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-white">แก้ไข / ย้ายบอร์ด</h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/[0.08]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">ชื่อรายการ</label>
              <input
                type="text"
                required
                value={editItemTitle}
                onChange={(e) => setEditItemTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-white/30"
              />
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">
                ตำแหน่ง / บอร์ด
              </label>
              <CustomSelect
                value={editItemTargetBoardId}
                onChange={(val) => {
                  if (val === '__unlock_private__') {
                    openPrivateUnlockInPlace();
                    return;
                  }
                  setEditItemTargetBoardId(val);
                  setEditItemSectionId('');
                }}
                options={[
                  {
                    value: LOOSE_BOARD_ID,
                    label: 'หน้าหลัก (นอกบอร์ด)',
                    sublabel: 'วางเป็นการ์ดเดี่ยวบนหน้าหลัก',
                  },
                  ...(privateUnlocked || Boolean(state.privatePasscodeHash)
                    ? [
                        {
                          value: PRIVATE_LOOSE_BOARD_ID,
                          label: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
                          sublabel: privateUnlocked
                            ? 'วางเป็นการ์ดเดี่ยวในพื้นที่ส่วนตัว'
                            : 'ย้ายเข้าพื้นที่ส่วนตัวทันที (ไม่ต้องปลดล็อก)',
                        },
                      ]
                    : []),
                  ...selectableBoards.map((b) => ({
                    value: b.id,
                    label: b.title,
                    sublabel: `${b.isPrivate ? 'ส่วนตัว • ' : ''}${b.items.length} รายการ`,
                  })),
                  ...(!privateUnlocked
                    ? [
                        {
                          value: '__unlock_private__',
                          label: state.privatePasscodeHash
                            ? 'ปลดล็อกเพื่อเลือกบอร์ดส่วนตัว...'
                            : 'ตั้งรหัสเพื่อใช้พื้นที่ส่วนตัว...',
                          sublabel: state.privatePasscodeHash
                            ? 'ใส่รหัสผ่านเพื่อแสดงรายชื่อบอร์ดที่ซ่อนไว้'
                            : 'ตั้งรหัสผ่านสำหรับพื้นที่ส่วนตัว',
                          accent: true,
                        },
                      ]
                    : []),
                ]}
              />
              {(() => {
                const editBoardObj = state.boards.find((b) => b.id === editItemTargetBoardId);
                const editSecs = editBoardObj?.sections ?? [];
                if (editSecs.length === 0) return null;
                return (
                  <div className="mt-2.5">
                    <label className="block text-[12px] font-medium text-zinc-400 mb-1">
                      หมวดหมู่ย่อยในบอร์ด
                    </label>
                    <CustomSelect
                      value={editItemSectionId}
                      onChange={setEditItemSectionId}
                      options={[
                        { value: '', label: 'ระดับหลักของบอร์ด (ไม่ระบุหมวด)' },
                        ...editSecs.map((s) => ({
                          value: s.id,
                          label: s.name,
                          sublabel: 'หมวดหมู่ย่อย',
                        })),
                      ]}
                    />
                  </div>
                );
              })()}
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">
                แท็ก <span className="text-zinc-500 font-normal">(คั่นด้วยเว้นวรรคหรือจุลภาค เช่น งาน, สำคัญ)</span>
              </label>
              <input
                type="text"
                value={editItemTags}
                onChange={(e) => setEditItemTags(e.target.value)}
                placeholder="เช่น คลิปสอน, โปรเจกต์, ดูทีหลัง"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
              />
            </div>

            {(editingItem.item.type === 'note' || editingItem.item.type === 'link') && (
              <div>
                <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">
                  {editingItem.item.type === 'note' ? 'เนื้อหาโน้ต' : 'ลิงก์'}
                </label>
                {editingItem.item.type === 'note' ? (
                  <textarea
                    rows={3}
                    value={editItemUrlOrContent}
                    onChange={(e) => setEditItemUrlOrContent(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                ) : (
                  <input
                    type="text"
                    value={editItemUrlOrContent}
                    onChange={(e) => setEditItemUrlOrContent(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-4 py-2 rounded-xl text-[13px] text-zinc-300 hover:bg-white/10"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[13px] font-semibold"
              >
                บันทึกการเปลี่ยนแปลง
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 7: EDIT BOARD */}
      {editingBoard && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setEditingBoard(null)}
          />
          <form
            onSubmit={handleSaveEditedBoard}
            className="relative z-10 w-full max-w-md bg-[#121318] rounded-[24px] shadow-2xl border border-white/15 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-white">แก้ไขบอร์ด</h3>
              <button
                type="button"
                onClick={() => setEditingBoard(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/[0.08]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">ชื่อบอร์ด</label>
              <input
                type="text"
                required
                value={editBoardTitle}
                onChange={(e) => setEditBoardTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-white/30"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">หมวดหมู่</label>
                <CustomSelect
                  value={editBoardIcon}
                  onChange={(val) => setEditBoardIcon(val as Board['iconKey'])}
                  options={BOARD_ICON_OPTIONS}
                />
              </div>
              <div>
                <label className="block text-[12.5px] font-medium text-zinc-300 mb-1">รูปแบบการ์ด</label>
                <CustomSelect
                  value={editBoardLayout}
                  onChange={(val) => setEditBoardLayout(val as BoardLayout)}
                  options={BOARD_LAYOUT_OPTIONS}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[12.5px] font-medium text-zinc-300">สีของบอร์ด</label>
                {editBoardColor && (
                  <button
                    type="button"
                    onClick={() => setEditBoardColor('')}
                    className="text-[11px] text-zinc-400 hover:text-white underline"
                  >
                    ใช้สีเริ่มต้น
                  </button>
                )}
              </div>
              <div className="grid grid-cols-8 gap-2 p-2.5 rounded-xl bg-zinc-950/90 border border-white/10">
                {BOARD_COLOR_PALETTE.map((swatch) => {
                  const active = editBoardColor.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.name}
                      onClick={() => setEditBoardColor(active ? '' : swatch.hex)}
                      style={{ backgroundColor: swatch.hex }}
                      className={`w-6 h-6 rounded-full mx-auto transition-transform hover:scale-110 flex items-center justify-center ${
                        active ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950 scale-110' : ''
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5 text-zinc-950 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingBoard(null)}
                className="px-4 py-2 rounded-xl text-[13px] text-zinc-300 hover:bg-white/10"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[13px] font-semibold"
              >
                บันทึกบอร์ด
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 8: STORAGE BREAKDOWN */}
      {storageModalOpen && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
            onClick={() => setStorageModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-xl max-h-[88vh] bg-[#121318] rounded-[26px] shadow-2xl border border-white/15 flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-zinc-900/90">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/10 text-zinc-100 flex items-center justify-center">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-[16px] text-white">สรุปพื้นที่เก็บข้อมูล</h3>
                  <p className="text-[11.5px] text-zinc-400">
                    แยกดูตามประเภทไฟล์ บอร์ด และไฟล์ขนาดใหญ่ที่สุด
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStorageModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/[0.08]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
              {/* Overview Card */}
              <div className="rounded-2xl bg-zinc-900/90 border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[12px] text-zinc-400">
                      {driveQuota ? 'พื้นที่ Google Drive ทั้งบัญชี' : 'พื้นที่คลาวด์'}
                    </p>
                    <p className="text-[18px] font-bold text-white tabular-nums">
                      {driveQuota
                        ? `${formatStorageMB(driveQuota.usageMB)} / ${driveQuota.isUnlimited ? 'ไม่จำกัด' : formatStorageMB(driveQuota.limitMB)}`
                        : `${heroStats.cloudLabel} / 1 GB`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStorageModalOpen(false);
                      setAuthModalOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-100 text-[12px] font-medium"
                  >
                    ตั้งเพดานกันเต็ม
                  </button>
                </div>

                <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-white transition-all duration-300"
                    style={{ width: `${Math.max(heroStats.storagePct, heroStats.storagePct > 0 ? 3 : 0)}%` }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-[11.5px]">
                  <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5">
                    <p className="text-zinc-400">ใน Google Drive</p>
                    <p className="font-semibold text-zinc-100 mt-0.5 tabular-nums">
                      {formatStorageMB(storageBreakdown.gdriveMB)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5">
                    <p className="text-zinc-400">คลาวด์เดิม</p>
                    <p className="font-semibold text-zinc-100 mt-0.5 tabular-nums">
                      {formatStorageMB(storageBreakdown.supabaseMB)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5">
                    <p className="text-zinc-400">เก็บในเครื่อง</p>
                    <p className="font-semibold text-zinc-100 mt-0.5 tabular-nums">
                      {formatStorageMB(storageBreakdown.localOnlyMB)}
                    </p>
                  </div>
                </div>

                {storageBreakdown.localMigratableItems.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-2">
                    {migratingDrive?.active ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[12px] text-zinc-200">
                          <span className="flex items-center gap-2 truncate">
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span className="truncate">{migratingDrive.label}</span>
                          </span>
                          <span className="font-semibold tabular-nums shrink-0 ml-2">
                            {migratingDrive.percent}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-white transition-all duration-200"
                            style={{ width: `${Math.max(4, migratingDrive.percent)}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleMigrateLocalToDrive}
                        className="w-full py-2.5 px-4 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12.5px] font-semibold flex items-center justify-center gap-2 transition-all"
                      >
                        <Upload className="w-4 h-4" />
                        ย้าย {storageBreakdown.localMigratableItems.length} ไฟล์ในเครื่อง ({formatStorageMB(storageBreakdown.localOnlyMB)}) ขึ้น Google Drive
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* By File Type */}
              <div className="space-y-2.5">
                <h4 className="text-[13px] font-semibold text-zinc-200">แยกตามประเภทไฟล์ใน Pinora</h4>
                <div className="space-y-2">
                  {([
                    { id: 'video', label: 'วิดีโอ', icon: Video },
                    { id: 'image', label: 'รูปภาพ', icon: ImageIcon },
                    { id: 'file', label: 'ไฟล์เอกสาร', icon: FileText },
                    { id: 'link', label: 'ลิงก์', icon: Link2 },
                    { id: 'note', label: 'โน้ต', icon: StickyNote },
                  ] as const).map((cat) => {
                    const Icon = cat.icon;
                    const stat = storageBreakdown.byType[cat.id];
                    const pct =
                      storageBreakdown.totalMB > 0
                        ? Math.round((stat.mb / storageBreakdown.totalMB) * 100)
                        : 0;
                    return (
                      <div key={cat.id} className="space-y-1">
                        <div className="flex items-center justify-between text-[12.5px]">
                          <span className="flex items-center gap-2 text-zinc-200">
                            <Icon className="w-3.5 h-3.5 text-zinc-400" />
                            {cat.label}
                            <span className="text-zinc-500 text-[11.5px]">({stat.count} รายการ)</span>
                          </span>
                          <span className="font-semibold text-zinc-100 tabular-nums">
                            {formatStorageMB(stat.mb)} <span className="text-zinc-500 font-normal">({pct}%)</span>
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-zinc-200"
                            style={{ width: `${stat.mb > 0 ? Math.max(3, pct) : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* By Board */}
              {storageBreakdown.byBoard.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[13px] font-semibold text-zinc-200">แยกตามบอร์ด (เรียงจากใหญ่สุด)</h4>
                  <div className="space-y-1.5">
                    {storageBreakdown.byBoard.map(({ board, mb, count }) => (
                      <button
                        key={board.id}
                        type="button"
                        onClick={() => {
                          setStorageModalOpen(false);
                          if (board.id === LOOSE_BOARD_ID) {
                            setNav('home');
                            setQuickFilter('all');
                          } else {
                            setSelectedBoardId(board.id);
                          }
                        }}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-zinc-900/80 hover:bg-white/[0.07] border border-white/[0.08] text-left transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                            {renderBoardIcon(board.iconKey)}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-zinc-100 truncate">{board.title}</p>
                            <p className="text-[11px] text-zinc-500">{count} รายการ</p>
                          </div>
                        </div>
                        <span className="text-[12.5px] font-semibold text-zinc-200 tabular-nums shrink-0 ml-2">
                          {formatStorageMB(mb)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Largest Files */}
              {storageBreakdown.largestFiles.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[13px] font-semibold text-zinc-200">ไฟล์ขนาดใหญ่ที่สุด</h4>
                  <div className="space-y-1.5">
                    {storageBreakdown.largestFiles.map(({ board, item, mb }) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-zinc-900/80 border border-white/[0.08]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setStorageModalOpen(false);
                            openItemViewer(item, board.items);
                          }}
                          className="min-w-0 flex-1 text-left hover:opacity-85"
                        >
                          <p className="text-[12.5px] font-medium text-zinc-100 truncate">{item.title}</p>
                          <p className="text-[11px] text-zinc-500 truncate">
                            {board.title} • {getAllItemDriveFileIds(item).length > 0 ? 'Google Drive' : item.storagePath ? 'คลาวด์' : 'ในเครื่อง'}
                          </p>
                        </button>
                        <span className="text-[12px] font-semibold text-zinc-200 tabular-nums shrink-0">
                          {formatStorageMB(mb)}
                        </span>
                        <button
                          type="button"
                          aria-label="ลบไฟล์นี้"
                          title="ลบไฟล์นี้"
                          onClick={() =>
                            setConfirmDelete({
                              title: `ย้าย "${item.title}" ไปถังขยะ?`,
                              description:
                                'รายการนี้จะถูกย้ายไปยังถังขยะก่อน คุณสามารถเข้าไปกู้คืนหรือลบถาวรได้ภายหลัง',
                              confirmLabel: 'ย้ายไปถังขยะ',
                              onConfirm: () =>
                                board.id === LOOSE_BOARD_ID
                                  ? deleteLooseItem(item.id)
                                  : deleteItemFromBoard(board.id, item.id),
                            })
                          }
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/15 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <VersionChangelogModal
        open={versionModalOpen}
        onClose={() => setVersionModalOpen(false)}
      />

      <AiSettingsModal
        open={aiSettingsOpen}
        onClose={() => setAiSettingsOpen(false)}
        onSaved={() => setHasGeminiKey(Boolean(getGeminiApiKey()))}
      />

      <CloudShareModal
        open={cloudShareModal.open}
        initialTab={cloudShareModal.tab}
        target={cloudShareModal.target}
        authUserId={authUser?.id}
        authUserName={state.profile.displayName || authUser?.email || 'ผู้ใช้ Pinora'}
        onRequireLogin={() => {
          setCloudShareModal((prev) => ({ ...prev, open: false }));
          setAuthModalOpen(true);
        }}
        onNativeShare={async (draft) => {
          if (draft.items.length === 1) {
            await handleShareItemNative(draft.items[0]);
          } else {
            await handleShareItemsBulkNative(draft.items, draft.title);
          }
        }}
        onExtractItemFiles={async (item) => {
          const { files } = await extractFilesFromItems([item], authUser?.id);
          return files;
        }}
        onToast={showToast}
        onClose={() => setCloudShareModal((prev) => ({ ...prev, open: false }))}
      />

      <SharedLinkViewerModal
        token={incomingShareToken}
        authUserId={authUser?.id}
        onGoogleLogin={() => void handleGoogleLogin()}
        onClose={() => {
          setIncomingShareToken(null);
          if (typeof window !== 'undefined' && window.location.hash.startsWith('#share=')) {
            window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
          }
        }}
      />

      {studioPopup && (
        <div
          className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-lg p-0 sm:p-4 overscroll-none"
          role="dialog"
          aria-modal="true"
          aria-label="My-Personal-Space (Studio OS)"
          onClick={() => setStudioPopup(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              transform: studioPopupDragY > 0 ? `translateY(${studioPopupDragY}px)` : undefined,
              transition: studioPopupTouchStartYRef.current !== null ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="relative w-full max-w-[1440px] h-[93dvh] sm:h-[92vh] rounded-t-3xl sm:rounded-2xl border-t sm:border border-white/15 bg-zinc-950 shadow-[0_24px_80px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden overscroll-contain"
          >
            <div
              className="touch-none select-none shrink-0"
              onTouchStart={(e) => {
                if (e.touches.length !== 1) return;
                studioPopupTouchStartYRef.current = e.touches[0].clientY;
              }}
              onTouchMove={(e) => {
                if (studioPopupTouchStartYRef.current === null || e.touches.length !== 1) return;
                const dy = e.touches[0].clientY - studioPopupTouchStartYRef.current;
                if (dy > 0) {
                  e.preventDefault();
                  setStudioPopupDragY(dy);
                }
              }}
              onTouchEnd={() => {
                const dy = studioPopupDragY;
                studioPopupTouchStartYRef.current = null;
                if (dy > 90) {
                  setStudioPopup(null);
                } else {
                  setStudioPopupDragY(0);
                }
              }}
              onTouchCancel={() => {
                studioPopupTouchStartYRef.current = null;
                setStudioPopupDragY(0);
              }}
            >
              <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-zinc-900/95 cursor-grab active:cursor-grabbing">
                <div className="w-11 h-1.5 rounded-full bg-white/30" />
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-white/10 bg-zinc-900/95">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 shrink-0">
                    Studio OS
                  </span>
                  <span className="text-[12.5px] text-zinc-200 truncate">
                    {studioPopup.sourceItemId && studioPopup.sourceTitle
                      ? `บันทึกกลับเข้าอัลบั้ม: ${studioPopup.sourceTitle}`
                      : studioPopup.sourceTitle
                        ? `กำลังทำงานกับ: ${studioPopup.sourceTitle}`
                        : 'My-Personal-Space — ส่งไฟล์กลับเก็บใน Pinora ได้ต่อเนื่อง'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {studioPopup.saving ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-amber-500/15 border border-amber-400/30 text-amber-300">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      กำลังบันทึกเข้า Pinora...
                    </span>
                  ) : studioPopup.savedCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      บันทึกแล้ว {studioPopup.savedCount} ไฟล์
                    </span>
                  ) : null}
                  <a
                    href={studioPopup.url}
                    target="mps_app"
                    rel="noopener"
                    title="เปิดในแท็บเต็ม"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-zinc-300 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">เปิดแท็บเต็ม</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setStudioPopup(null)}
                    title="ปิดหน้าต่าง Studio OS"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-zinc-300 hover:text-white bg-white/[0.06] hover:bg-rose-500/20 hover:text-rose-200 border border-white/10 transition-colors"
                  >
                    <X className="w-4 h-4" />
                    <span className="hidden sm:inline">ปิด</span>
                  </button>
                </div>
              </div>
            </div>
            <iframe
              src={studioPopup.url}
              title="My-Personal-Space Studio OS"
              className="w-full flex-1 border-0 bg-zinc-950 overscroll-contain"
              allow="clipboard-read; clipboard-write"
            />
          </div>
        </div>
      )}

      {marqueeBox && (
        <div
          aria-hidden="true"
          className="fixed z-[90] pointer-events-none rounded border border-sky-400 bg-sky-400/20 shadow-[0_0_0_1px_rgba(56,189,248,0.25)]"
          style={{
            left: marqueeBox.left,
            top: marqueeBox.top,
            width: marqueeBox.width,
            height: marqueeBox.height,
          }}
        />
      )}

      {(() => {
        const currentIdx = viewerItem ? viewerList.findIndex((x) => x.id === viewerItem.id) : -1;
        const hasPrev = currentIdx > 0;
        const hasNext = currentIdx >= 0 && currentIdx < viewerList.length - 1;
        return (
          <MediaViewerModal
            item={viewerItem}
            userId={authUser?.id}
            previewFile={viewerPreviewFile}
            driveConnected={driveConnected}
            onReconnectGoogle={() => void handleGoogleLogin('workspace')}
            archivingProgress={
              archivingItemProgress ||
              (viewerItem && driveBgProgress?.active && driveBgProgress.itemId === viewerItem.id
                ? {
                    current: driveBgProgress.slideCurrent,
                    total: driveBgProgress.slideTotal,
                    pct: driveBgProgress.pct,
                    phase: driveBgProgress.phase,
                  }
                : null)
            }
            onArchiveToDrive={handleArchiveItemToDrive}
            onClose={closeItemViewer}
            onCopy={handleCopyText}
            onEdit={(it) => {
              const ownerBoard = state.boards.find((b) => b.items.some((x) => x.id === it.id));
              if (ownerBoard) {
                openEditItem(ownerBoard.id, it);
              } else if (looseItems.some((x) => x.id === it.id)) {
                openEditItem(LOOSE_BOARD_ID, it);
              } else if (privateLooseItems.some((x) => x.id === it.id)) {
                openEditItem(PRIVATE_LOOSE_BOARD_ID, it);
              }
            }}
            onDelete={(it) => {
              const ownerBoard = state.boards.find((b) => b.items.some((x) => x.id === it.id));
              const inLoose = looseItems.some((x) => x.id === it.id);
              const inPrivateLoose = privateLooseItems.some((x) => x.id === it.id);
              if (!ownerBoard && !inLoose && !inPrivateLoose) return;
              setConfirmDelete({
                title: `ย้าย "${it.title}" ไปถังขยะ?`,
                description:
                  'รายการนี้จะถูกย้ายไปยังถังขยะก่อน คุณสามารถเข้าไปกู้คืนหรือลบถาวรได้ภายหลัง',
                confirmLabel: 'ย้ายไปถังขยะ',
                onConfirm: () => {
                  if (ownerBoard) {
                    deleteItemFromBoard(ownerBoard.id, it.id);
                  } else if (inPrivateLoose) {
                    deletePrivateLooseItem(it.id);
                  } else {
                    deleteLooseItem(it.id);
                  }
                  closeItemViewer();
                },
              });
            }}
            onUpdateItem={(updated) => {
              setViewerItem(updated);
              setViewerList((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
              updateState((prev) => ({
                ...prev,
                boards: prev.boards.map((b) =>
                  b.items.some((x) => x.id === updated.id)
                    ? { ...b, items: b.items.map((x) => (x.id === updated.id ? updated : x)) }
                    : b
                ),
                looseItems: (prev.looseItems ?? []).map((x) => (x.id === updated.id ? updated : x)),
                privateLooseItems: (prev.privateLooseItems ?? []).map((x) =>
                  x.id === updated.id ? updated : x
                ),
              }));
            }}
            onOpenAiSettings={() => setAiSettingsOpen(true)}
            onSaveAiMarkdown={async (mdFileName, markdownText, sourceItem) => {
              const ownerBoard = stateRef.current.boards.find((b) =>
                b.items.some((x) => x.id === sourceItem.id)
              );
              const targetBoardId = ownerBoard
                ? ownerBoard.id
                : (stateRef.current.privateLooseItems ?? []).some((x) => x.id === sourceItem.id)
                ? PRIVATE_LOOSE_BOARD_ID
                : LOOSE_BOARD_ID;
              const mdBlob = new Blob([markdownText], { type: 'text/markdown;charset=utf-8' });
              const mdFile = new File([mdBlob], mdFileName, { type: 'text/markdown' });
              const newItemId = uid('item');
              await saveLocalBlob(newItemId, mdFile);
              const sizeMB = Math.max(0.01, +(mdFile.size / (1024 * 1024)).toFixed(2));
              const titleWithoutExt = mdFileName.replace(/\.md$/i, '');
              const targetSectionObj =
                ownerBoard && sourceItem.sectionId
                  ? (ownerBoard.sections ?? []).find((s) => s.id === sourceItem.sectionId)
                  : undefined;

              const newMdItem: SavedItem = {
                id: newItemId,
                type: 'file',
                title: titleWithoutExt,
                subtitle: `${sizeMB.toFixed(2)} MB • สรุปโดย Pinora AI`,
                tags: Array.from(new Set([...(sourceItem.tags ?? []), 'AI'])),
                fileSizeMB: sizeMB,
                mimeType: 'text/markdown',
                fileName: mdFileName,
                localMediaId: newItemId,
                sectionId: targetSectionObj?.id,
                uploadStatus: authUser?.id && (driveConnected || supabase) ? 'uploading' : undefined,
                createdAt: 'เมื่อสักครู่',
              };

              appendItemsToBoard([newMdItem], targetBoardId, undefined, ownerBoard?.driveFolderId);
              showToast(`บันทึก "${mdFileName}" ลงบอร์ดแล้ว!`);

              if (authUser?.id && (driveConnected || supabase)) {
                void (async () => {
                  let explicitParentFolderId = targetSectionObj?.driveFolderId;
                  const token = getDriveToken(authUser.id);
                  if (token && ownerBoard && targetSectionObj && !explicitParentFolderId) {
                    try {
                      const boardFolderId = await getOrCreatePinoraSubfolder(
                        token,
                        authUser.id,
                        ownerBoard.title,
                        ownerBoard.driveFolderId,
                        Boolean(ownerBoard.isPrivate)
                      );
                      explicitParentFolderId = await getOrCreateChildFolder(
                        token,
                        boardFolderId,
                        targetSectionObj.name
                      );
                    } catch {
                      // fallback to board folder
                    }
                  }
                  const res = await uploadMediaFile(mdFile, newItemId, authUser.id, undefined, {
                    folderName: ownerBoard?.title,
                    folderId: ownerBoard?.driveFolderId,
                    isPrivate:
                      targetBoardId === PRIVATE_LOOSE_BOARD_ID || Boolean(ownerBoard?.isPrivate),
                    explicitParentFolderId,
                  });
                  updateState((prev) => {
                    const patchItem = (it: SavedItem) =>
                      it.id === newItemId
                        ? {
                            ...it,
                            driveFileId: res.driveFileId,
                            storagePath: res.storagePath,
                            localOnlyReason: res.localOnlyReason,
                            isEncrypted: res.isEncrypted,
                            uploadStatus: undefined,
                          }
                        : it;
                    if (targetBoardId === LOOSE_BOARD_ID) {
                      return { ...prev, looseItems: (prev.looseItems ?? []).map(patchItem) };
                    }
                    if (targetBoardId === PRIVATE_LOOSE_BOARD_ID) {
                      return {
                        ...prev,
                        privateLooseItems: (prev.privateLooseItems ?? []).map(patchItem),
                      };
                    }
                    return {
                      ...prev,
                      boards: prev.boards.map((b) =>
                        b.id === targetBoardId ? { ...b, items: b.items.map(patchItem) } : b
                      ),
                    };
                  });
                })();
              }
            }}
            hasPrev={hasPrev}
            hasNext={hasNext}
            onPrev={hasPrev ? () => setViewerItem(viewerList[currentIdx - 1]) : undefined}
            onNext={hasNext ? () => setViewerItem(viewerList[currentIdx + 1]) : undefined}
          />
        );
      })()}

      {/* Mobile Floating Action Button (Quick Upload / Save from anywhere) */}
      {!selectedBoardId &&
        !universalSaveOpen &&
        !createBoardOpen &&
        !viewerItem &&
        !openMenuBoardId &&
        !privateModalMode &&
        !looseSelectMode &&
        !boardSelectMode && (
        <button
          type="button"
          aria-label="อัปโหลดหรือบันทึกด่วน"
          onClick={() => openUniversalSave()}
          className="sm:hidden fixed bottom-5 right-5 z-30 w-14 h-14 rounded-full bg-white text-zinc-950 shadow-[0_8px_28px_rgba(255,255,255,0.28)] flex items-center justify-center active:scale-95 transition-transform"
        >
          <Plus className="w-7 h-7 stroke-[2.5]" />
        </button>
      )}

      <PullToRefresh
        disabled={Boolean(
          confirmDelete ||
            privateModalMode ||
            viewerItem ||
            editingItem ||
            editingBoard ||
            universalSaveOpen ||
            createBoardOpen ||
            storageModalOpen ||
            authModalOpen ||
            profileEditOpen ||
            selectedBoardId ||
            mobileMenuOpen ||
            notifOpen ||
            themeMenuOpen ||
            profileMenuOpen ||
            openMenuBoardId ||
            aiSettingsOpen
        )}
        onRefresh={async () => {
          const swCheck =
            'serviceWorker' in navigator
              ? navigator.serviceWorker
                  .getRegistration()
                  .then((reg) => reg?.update())
                  .catch(() => {})
              : Promise.resolve();
          if (authUser && supabase) {
            await handleManualSync();
          } else if (driveConnected) {
            driveAutoSyncedRef.current = null;
            setDriveSyncTick((t) => t + 1);
          }
          await swCheck;
        }}
      />

      <UpdateBanner />

      {bulkDownload && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[80] w-[92vw] max-w-sm px-4 py-3 rounded-2xl bg-[#121318] border border-white/15 shadow-2xl space-y-2">
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="flex items-center gap-2 text-zinc-100 font-medium truncate">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              กำลังเตรียมดาวน์โหลด ({bulkDownload.current}/{bulkDownload.total})
            </span>
            <span className="text-[11.5px] text-zinc-400 tabular-nums shrink-0">
              {Math.round((bulkDownload.current / Math.max(1, bulkDownload.total)) * 100)}%
            </span>
          </div>
          <p className="text-[11px] text-zinc-400 truncate">{bulkDownload.label}</p>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-white transition-all duration-200"
              style={{
                width: `${Math.round((bulkDownload.current / Math.max(1, bulkDownload.total)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {bgUploadState?.active && !bulkDownload && (
        <div
          className={`fixed right-4 sm:right-6 z-[79] w-[calc(100vw-2rem)] sm:w-80 px-4 py-3 rounded-2xl bg-[#121318]/95 border border-emerald-400/30 shadow-2xl backdrop-blur-md space-y-2 ${
            driveBgProgress?.active ? 'bottom-28' : 'bottom-5'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="flex items-center gap-2 text-emerald-200 font-semibold truncate">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-emerald-400" />
              กำลังอัปโหลดเบื้องหลัง
            </span>
            <span className="text-[12px] font-bold text-white tabular-nums shrink-0">
              {bgUploadState.pct}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span className="truncate">{bgUploadState.label}</span>
            <span className="shrink-0 tabular-nums text-zinc-500">
              {bgUploadState.loadedMB} / {bgUploadState.totalMB} MB
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all duration-200"
              style={{ width: `${Math.max(4, bgUploadState.pct)}%` }}
            />
          </div>
        </div>
      )}

      {driveBgProgress?.active && !bulkDownload && (
        <div className="fixed bottom-5 right-4 sm:right-6 z-[78] w-[calc(100vw-2rem)] sm:w-80 px-4 py-3 rounded-2xl bg-[#121318]/95 border border-sky-400/25 shadow-2xl backdrop-blur-md space-y-2">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="flex items-center gap-2 text-sky-200 font-semibold truncate">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-sky-400" />
              {driveBgProgress.phase === 'downloading'
                ? 'กำลังดึงสื่อเพื่อเก็บลง Drive'
                : 'กำลังอัปขึ้น Google Drive'}
            </span>
            <span className="text-[12px] font-bold text-white tabular-nums shrink-0">
              {driveBgProgress.pct}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span className="truncate">
              {driveBgProgress.isPrivate && !privateUnlocked
                ? 'รายการในพื้นที่ส่วนตัว'
                : driveBgProgress.fileName || driveBgProgress.itemTitle}
            </span>
            <span className="shrink-0 tabular-nums text-zinc-500">
              {driveBgProgress.itemTotal > 1
                ? `รายการ ${driveBgProgress.itemIndex}/${driveBgProgress.itemTotal}`
                : ''}
              {driveBgProgress.slideTotal > 1
                ? `${driveBgProgress.itemTotal > 1 ? ' • ' : ''}ไฟล์ ${driveBgProgress.slideCurrent}/${driveBgProgress.slideTotal}`
                : ''}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                driveBgProgress.phase === 'downloading' ? 'bg-sky-400/75' : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.max(4, driveBgProgress.pct)}%` }}
            />
          </div>
        </div>
      )}

      {privateModalMode && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={closePrivateModal}
          />
          <div className="relative z-10 w-full max-w-sm bg-[#121318] rounded-[24px] shadow-2xl border border-white/15 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/[0.08] border border-white/10 flex items-center justify-center text-zinc-100">
                  {privateModalMode === 'settings' ? (
                    <KeyRound className="w-4 h-4" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3 className="text-[15.5px] font-bold text-zinc-100">
                    {privateModalMode === 'setup'
                      ? 'ตั้งรหัสพื้นที่ส่วนตัว'
                      : privateModalMode === 'unlock'
                      ? 'ปลดล็อกพื้นที่ส่วนตัว'
                      : privateModalMode === 'recovery'
                      ? 'กู้คืนพื้นที่ส่วนตัวด้วยคีย์สำรอง'
                      : 'ตั้งค่าพื้นที่ส่วนตัว'}
                  </h3>
                  <p className="text-[11.5px] text-zinc-400">
                    {privateModalMode === 'setup'
                      ? 'เข้ารหัสไฟล์ AES-256 อัตโนมัติ (รหัสอย่างน้อย 4 ตัว)'
                      : privateModalMode === 'unlock'
                      ? 'ใส่รหัสเพื่อถอดรหัสและเข้าดูบอร์ดส่วนตัว'
                      : privateModalMode === 'recovery'
                      ? 'ใส่คีย์สำรอง (PNR-...) เพื่อตั้งรหัสผ่านใหม่โดยไม่เสียไฟล์'
                      : 'เวลาล็อกอัตโนมัติ คีย์สำรอง AES-256 และรหัสผ่าน'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closePrivateModal}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {privateModalMode === 'unlock' && (
              <form onSubmit={handlePrivateUnlockSubmit} className="space-y-3">
                <div className="relative">
                  <input
                    type={showPrivatePass ? 'text' : 'password'}
                    autoFocus
                    value={privatePassInput}
                    onChange={(e) => {
                      setPrivatePassInput(e.target.value);
                      setPrivatePassError(null);
                    }}
                    placeholder="กรอกรหัสผ่าน..."
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPrivatePass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-100"
                    aria-label="แสดงหรือซ่อนรหัสผ่าน"
                  >
                    {showPrivatePass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {privatePassError && (
                  <p className="text-[12px] text-rose-400">{privatePassError}</p>
                )}
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-semibold text-[13px] transition-colors"
                >
                  ปลดล็อก
                </button>
                {state.privateVaultCrypto && (
                  <button
                    type="button"
                    onClick={() => {
                      setPrivatePassInput('');
                      setPrivatePassConfirm('');
                      setPrivateRecoveryKeyInput('');
                      setPrivatePassError(null);
                      setPrivateModalMode('recovery');
                    }}
                    className="w-full text-center text-[11.5px] text-zinc-400 hover:text-zinc-200 transition-colors pt-0.5"
                  >
                    ลืมรหัสผ่าน? ใช้คีย์สำรองกู้คืน
                  </button>
                )}
              </form>
            )}

            {privateModalMode === 'recovery' && (
              <form onSubmit={handlePrivateRecoverySubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-zinc-300 font-medium">คีย์สำรอง (Recovery Key)</label>
                  <input
                    type="text"
                    autoFocus
                    value={privateRecoveryKeyInput}
                    onChange={(e) => {
                      setPrivateRecoveryKeyInput(e.target.value);
                      setPrivatePassError(null);
                    }}
                    placeholder="PNR-XXXX-XXXX-XXXX-XXXX-XXXX"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[12.5px] font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-zinc-300 font-medium">ตั้งรหัสผ่านใหม่ (อย่างน้อย 4 ตัว)</label>
                  <input
                    type={showPrivatePass ? 'text' : 'password'}
                    value={privatePassInput}
                    onChange={(e) => {
                      setPrivatePassInput(e.target.value);
                      setPrivatePassError(null);
                    }}
                    placeholder="รหัสผ่านใหม่"
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                </div>
                <input
                  type={showPrivatePass ? 'text' : 'password'}
                  value={privatePassConfirm}
                  onChange={(e) => {
                    setPrivatePassConfirm(e.target.value);
                    setPrivatePassError(null);
                  }}
                  placeholder="ยืนยันรหัสผ่านใหม่"
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                />
                {privatePassError && (
                  <p className="text-[12px] text-rose-400">{privatePassError}</p>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPrivatePassError(null);
                      setPrivateModalMode('unlock');
                    }}
                    className="px-3.5 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-zinc-200 text-[12.5px] font-medium"
                  >
                    ย้อนกลับ
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-semibold text-[13px] transition-colors"
                  >
                    กู้คืนและตั้งรหัสใหม่
                  </button>
                </div>
              </form>
            )}

            {privateModalMode === 'setup' && (
              <form onSubmit={handlePrivateSetupSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-zinc-300 font-medium">
                    รหัสผ่านใหม่ (อย่างน้อย 4 ตัวอักษรหรือตัวเลข)
                  </label>
                  <div className="relative">
                    <input
                      type={showPrivatePass ? 'text' : 'password'}
                      autoFocus
                      value={privatePassInput}
                      onChange={(e) => {
                        setPrivatePassInput(e.target.value);
                        setPrivatePassError(null);
                      }}
                      placeholder="เช่น 1234 หรือรหัสผ่านของคุณ"
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPrivatePass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-100"
                    >
                      {showPrivatePass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-zinc-300 font-medium">ยืนยันรหัสผ่าน</label>
                  <input
                    type={showPrivatePass ? 'text' : 'password'}
                    value={privatePassConfirm}
                    onChange={(e) => {
                      setPrivatePassConfirm(e.target.value);
                      setPrivatePassError(null);
                    }}
                    placeholder="กรอกรหัสผ่านอีกครั้ง"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-zinc-300 font-medium">
                    ล็อกอัตโนมัติเมื่อไม่ได้ใช้งาน / พับแอป
                  </label>
                  <CustomSelect
                    value={String(privateAutoLockDraft)}
                    onChange={(val) => setPrivateAutoLockDraft(Number(val))}
                    options={PRIVATE_AUTOLOCK_OPTIONS}
                  />
                </div>
                {privatePassError && (
                  <p className="text-[12px] text-rose-400">{privatePassError}</p>
                )}
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-semibold text-[13px] transition-colors"
                >
                  ตั้งรหัสและเปิดพื้นที่ส่วนตัว
                </button>
              </form>
            )}

            {privateModalMode === 'settings' && (
              <form onSubmit={handlePrivateSettingsSubmit} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label className="block text-[12px] text-zinc-300 font-medium">
                    เวลาล็อกอัตโนมัติ (และล็อกทันทีเมื่อปิดแอป/รีเฟรชเสมอ)
                  </label>
                  <CustomSelect
                    value={String(privateAutoLockDraft)}
                    onChange={(val) => setPrivateAutoLockDraft(Number(val))}
                    options={PRIVATE_AUTOLOCK_OPTIONS}
                  />
                </div>
                {privateRecoveryKeyDisplay && (
                  <div className="p-3 rounded-xl bg-emerald-500/[0.07] border border-emerald-400/20 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-semibold text-emerald-300">
                        เข้ารหัส AES-256 เปิดใช้งานอยู่
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(privateRecoveryKeyDisplay);
                          setPrivateRecoveryCopied(true);
                          showToast('คัดลอกคีย์สำรองแล้ว — แนะนำเก็บไว้ในที่ปลอดภัย');
                          window.setTimeout(() => setPrivateRecoveryCopied(false), 2500);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[11px] font-medium transition-colors"
                      >
                        {privateRecoveryCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {privateRecoveryCopied ? 'คัดลอกแล้ว' : 'คัดลอกคีย์สำรอง'}
                      </button>
                    </div>
                    <p className="text-[11px] font-mono text-zinc-200 bg-black/40 px-2.5 py-1.5 rounded-lg select-all break-all">
                      {privateRecoveryKeyDisplay}
                    </p>
                    <p className="text-[10.5px] text-zinc-400 leading-relaxed">
                      ไฟล์ในพื้นที่ส่วนตัวถูกเข้ารหัสเป็น .pvault บน Google Drive ไม่มีใครเปิดดูได้หากไม่มีรหัสผ่าน — เก็บคีย์นี้ไว้กู้คืนหากลืมรหัส
                    </p>
                  </div>
                )}
                <div className="pt-2 border-t border-white/10 space-y-2.5">
                  <p className="text-[12px] font-medium text-zinc-300">
                    เปลี่ยนรหัสผ่าน (เว้นว่างไว้ถ้าไม่ต้องการเปลี่ยน)
                  </p>
                  <input
                    type={showPrivatePass ? 'text' : 'password'}
                    value={privateCurrentPassInput}
                    onChange={(e) => {
                      setPrivateCurrentPassInput(e.target.value);
                      setPrivatePassError(null);
                    }}
                    placeholder="รหัสผ่านปัจจุบัน"
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                  <input
                    type={showPrivatePass ? 'text' : 'password'}
                    value={privatePassInput}
                    onChange={(e) => {
                      setPrivatePassInput(e.target.value);
                      setPrivatePassError(null);
                    }}
                    placeholder="รหัสผ่านใหม่ (อย่างน้อย 4 ตัว)"
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                  <input
                    type={showPrivatePass ? 'text' : 'password'}
                    value={privatePassConfirm}
                    onChange={(e) => {
                      setPrivatePassConfirm(e.target.value);
                      setPrivatePassError(null);
                    }}
                    placeholder="ยืนยันรหัสผ่านใหม่"
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-white/30"
                  />
                  <label className="inline-flex items-center gap-2 text-[11.5px] text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showPrivatePass}
                      onChange={(e) => setShowPrivatePass(e.target.checked)}
                      className="rounded border-white/20 bg-zinc-900"
                    />
                    แสดงรหัสผ่านที่พิมพ์
                  </label>
                </div>
                {privatePassError && (
                  <p className="text-[12px] text-rose-400">{privatePassError}</p>
                )}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={closePrivateModal}
                    className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 text-zinc-200 text-[12.5px] font-medium"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-[12.5px] font-semibold"
                  >
                    บันทึกการตั้งค่า
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setConfirmDelete(null)}
          />
          <div className="relative z-10 w-full max-w-sm bg-[#121318] rounded-[24px] shadow-2xl border border-white/15 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                  confirmDelete.variant === 'primary'
                    ? 'bg-white/10 border-white/15 text-white'
                    : 'bg-rose-500/15 border-rose-500/25 text-rose-400'
                }`}
              >
                {confirmDelete.icon === 'lock' ? (
                  <Lock className="w-5 h-5" />
                ) : confirmDelete.icon === 'unlock' ? (
                  <Unlock className="w-5 h-5" />
                ) : confirmDelete.variant === 'primary' ? (
                  <Download className="w-5 h-5" />
                ) : (
                  <Trash2 className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-[15px] text-white leading-snug break-words">
                  {confirmDelete.title}
                </h3>
                <p className="text-[12.5px] text-zinc-400 mt-1 leading-relaxed">
                  {confirmDelete.description}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/15 text-zinc-200 text-[13px] font-medium"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => {
                  const fn = confirmDelete.onConfirm;
                  setConfirmDelete(null);
                  fn();
                }}
                className={`px-4 py-2 rounded-xl text-[13px] font-semibold shadow-sm ${
                  confirmDelete.variant === 'primary'
                    ? 'bg-white hover:bg-zinc-200 text-zinc-950'
                    : 'bg-rose-500 hover:bg-rose-600 text-white'
                }`}
              >
                {confirmDelete.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-[110] px-4 py-2.5 rounded-2xl bg-white text-zinc-950 backdrop-blur-md text-[13px] font-medium shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-zinc-900" />
          {toast}
        </div>
      )}
    </div>
  );
}

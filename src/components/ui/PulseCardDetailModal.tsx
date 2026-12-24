import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Cloud,
  CloudOff,
  CornerDownRight,
  Image as ImageIcon,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_SCOPES,
  ASSIGNED_DEPARTMENT,
  EscalatedBlocker,
  Initiative,
  KpiMetric,
  ProjectA3,
  ProjectTask,
  PulseCard,
  StrategicGoal,
} from '../../types/safeqms';
import { useLanguage } from '../../context/LanguageContext';
import {
  AttachmentAuthContext,
  AttachmentOperationResult,
  authorizePulseCardAttachmentAccess,
  getDefaultLocalAttachmentAdapter,
  MAX_ATTACHMENTS_PER_CARD,
  PulseCardAttachmentAdapter,
  PulseCardAttachmentMeta,
  toAttachmentParentCardRef,
} from '../../domain/pulseCardAttachments';
import {
  isLocalMigrationConfirmedOnServer,
  SharedAttachmentErrorCode,
  SharedAttachmentHealth,
  SharedAttachmentRecord,
  SharedAttachmentsClient,
} from '../../domain/sharedAttachmentsClient';
import {
  DEFAULT_EVENT_PAGE_SIZE,
  evaluateLegacyCommentCapacity,
  generateIdempotencyKey,
  PulseCardEventAuthContext,
  PulseCardEventErrorCode,
  PulseCardEventHistoryAdapter,
  PulseCardEventRecord,
  PulseCardEventType,
} from '../../domain/pulseCardEvents';
import { StatusBadge } from './Badge';

export const MAX_LOCAL_PREVIEW_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_LOCAL_PREVIEW_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export interface LocalPreviewImageValidationResult {
  ok: boolean;
  code?: 'invalid_type' | 'file_too_large';
}

/**
 * Pure validation helper for local-only test image preview.
 * Strictly allows raster image types (PNG, JPEG, WebP, GIF) and rejects SVG/HTML/oversized files.
 */
export function validateLocalPreviewImageFile(file: Pick<File, 'type' | 'size' | 'name'>): LocalPreviewImageValidationResult {
  const mime = (file.type || '').toLowerCase().trim();
  if (!ALLOWED_LOCAL_PREVIEW_IMAGE_TYPES.has(mime)) {
    return { ok: false, code: 'invalid_type' };
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_LOCAL_PREVIEW_IMAGE_BYTES) {
    return { ok: false, code: 'file_too_large' };
  }
  return { ok: true };
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isSystemEventComment(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.startsWith('✓') ||
    trimmed.startsWith('↑') ||
    trimmed.startsWith('↳') ||
    trimmed.startsWith('Moved to ') ||
    trimmed === 'Reopened card'
  );
}

interface LocalPreviewState {
  url: string;
  name: string;
  size: number;
  type: string;
}

interface SavedAttachmentDisplay {
  meta: PulseCardAttachmentMeta;
  url: string;
  blob: Blob;
}

interface SharedAttachmentDisplay {
  meta: SharedAttachmentRecord;
  url: string;
}

interface PendingUploadRetry {
  file: File;
  pendingAttachmentId?: string;
}

export interface PulseCardDetailModalProps {
  card: PulseCard;
  readOnly: boolean;
  kpis: KpiMetric[];
  goals: StrategicGoal[];
  initiatives: Initiative[];
  projects: ProjectA3[];
  blockers: EscalatedBlocker[];
  tasks: ProjectTask[];
  /** Optional isolated attachment authorization context (enables local IndexedDB pilot persistence per card). */
  attachmentAuth?: AttachmentAuthContext;
  /** Optional isolated attachment storage adapter override (defaults to browser IndexedDB pilot adapter). */
  attachmentAdapter?: PulseCardAttachmentAdapter;
  /** Optional shared backend attachment client (/api/attachments/*). */
  sharedAttachmentClient?: SharedAttachmentsClient;
  /** Optional append-only subcollection event history adapter (UX-Iteration 7). */
  eventHistoryAdapter?: PulseCardEventHistoryAdapter;
  /** Real authenticated actor context for append-only event history (never rolePreview). */
  eventHistoryAuth?: PulseCardEventAuthContext;
  onClose: () => void;
  onSaveDetails: (
    cardId: string,
    patch: { title: string; details: string; due: string; routeType: PulseCard['routeType']; kpi: string }
  ) => Promise<void>;
  onToggleDone: (cardId: string) => Promise<void>;
  onEscalate: (cardId: string) => Promise<void>;
  onDelegate: (cardId: string, scope: string, owner: string, note: string) => Promise<void>;
  onAddComment: (cardId: string, text: string) => Promise<void>;
  onNavigate: (route: 'kpis' | 'goal' | 'initiative' | 'project' | 'reviews', id?: string) => void;
}

export const PulseCardDetailModal: React.FC<PulseCardDetailModalProps> = ({
  card,
  readOnly,
  kpis,
  goals,
  initiatives,
  projects,
  blockers,
  tasks,
  attachmentAuth,
  attachmentAdapter,
  sharedAttachmentClient,
  eventHistoryAdapter,
  eventHistoryAuth,
  onClose,
  onSaveDetails,
  onToggleDone,
  onEscalate,
  onDelegate,
  onAddComment,
  onNavigate,
}) => {
  const { t, tScope } = useLanguage();

  const persistentPilotEnabled = Boolean(attachmentAuth);
  const resolvedAdapter = useMemo(
    () => (persistentPilotEnabled ? attachmentAdapter ?? getDefaultLocalAttachmentAdapter() : null),
    [persistentPilotEnabled, attachmentAdapter]
  );

  const parentCardRef = useMemo(
    () => toAttachmentParentCardRef(card, attachmentAuth?.activeWorkspaceId),
    [card.id, card.workspaceId, card.scope, card.ownerUid, card.memberUids, attachmentAuth?.activeWorkspaceId]
  );

  const readAuthDecision = useMemo(
    () => (attachmentAuth ? authorizePulseCardAttachmentAccess(attachmentAuth, parentCardRef, 'read') : null),
    [attachmentAuth, parentCardRef]
  );
  const uploadAuthDecision = useMemo(
    () => (attachmentAuth ? authorizePulseCardAttachmentAccess(attachmentAuth, parentCardRef, 'upload') : null),
    [attachmentAuth, parentCardRef]
  );
  const canUploadAttachments = persistentPilotEnabled
    ? !readOnly && Boolean(uploadAuthDecision?.allowed)
    : !readOnly;

  // Editable form state synced to the currently opened card
  const [editTitle, setEditTitle] = useState(card.title);
  const [editDetails, setEditDetails] = useState(card.details || '');
  const [editDue, setEditDue] = useState(card.due || '');
  const [editRoute, setEditRoute] = useState<PulseCard['routeType']>(card.routeType);
  const [editKpi, setEditKpi] = useState(card.kpi || '');
  const [savingCard, setSavingCard] = useState(false);

  // Card-specific chat/note input
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);

  // Append-only subcollection event history state (active when eventHistoryAdapter + eventHistoryAuth are provided)
  const subcollectionMode = Boolean(eventHistoryAdapter && eventHistoryAuth && parentCardRef.workspaceId);
  const [subcollectionEvents, setSubcollectionEvents] = useState<PulseCardEventRecord[]>([]);
  const [historyTotalCount, setHistoryTotalCount] = useState<number | null>(null);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyNextBeforeSeq, setHistoryNextBeforeSeq] = useState<number | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingOlderHistory, setLoadingOlderHistory] = useState(false);
  const [historyReadDenied, setHistoryReadDenied] = useState(false);
  const [legacyVisibleCount, setLegacyVisibleCount] = useState(DEFAULT_EVENT_PAGE_SIZE);
  const pendingCommentIdemKeyRef = useRef<string | null>(null);

  const legacyCapacity = useMemo(() => evaluateLegacyCommentCapacity(card.comments), [card.comments]);

  // Inline delegation drawer inside modal header
  const [showDelegateForm, setShowDelegateForm] = useState(false);
  const [delegateScope, setDelegateScope] = useState<string>(card.scope || ASSIGNED_DEPARTMENT);
  const [delegateOwner, setDelegateOwner] = useState<string>(card.owner || 'Team Leader');
  const [delegateNote, setDelegateNote] = useState<string>('');
  const [delegating, setDelegating] = useState(false);

  // Session-only fallback preview (used only when attachmentAuth is omitted)
  const [localPreview, setLocalPreview] = useState<LocalPreviewState | null>(null);
  // Isolated local pilot attachments (persisted per workspaceId + cardId in IndexedDB / isolated adapter)
  const [savedAttachments, setSavedAttachments] = useState<SavedAttachmentDisplay[]>([]);
  const [activeAttachmentId, setActiveAttachmentId] = useState<string | null>(null);
  const [loadingAttachments, setLoadingAttachments] = useState(false);

  // Shared server-side attachments state (active only when backend reports sharedStorageEnabled === true)
  const [sharedHealth, setSharedHealth] = useState<SharedAttachmentHealth | null>(null);
  const [sharedAttachments, setSharedAttachments] = useState<SharedAttachmentDisplay[]>([]);
  const [activeSharedId, setActiveSharedId] = useState<string | null>(null);
  const [loadingShared, setLoadingShared] = useState(false);
  const [sharedReadDenied, setSharedReadDenied] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<PendingUploadRetry | null>(null);
  const [migratingLocalId, setMigratingLocalId] = useState<string | null>(null);
  const [removingLocalId, setRemovingLocalId] = useState<string | null>(null);
  const [confirmedLocalMigrations, setConfirmedLocalMigrations] = useState<Record<string, SharedAttachmentRecord>>({});

  const [uploadingImage, setUploadingImage] = useState(false);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  const sharedActive = Boolean(persistentPilotEnabled && sharedHealth?.sharedStorageEnabled);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const commentEndRef = useRef<HTMLDivElement | null>(null);
  const localPreviewUrlRef = useRef<string | null>(null);
  const savedAttachmentUrlsRef = useRef<string[]>([]);
  const sharedAttachmentUrlsRef = useRef<string[]>([]);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const revokeAllSavedUrls = () => {
    for (const u of savedAttachmentUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    savedAttachmentUrlsRef.current = [];
  };

  const revokeAllSharedUrls = () => {
    for (const u of sharedAttachmentUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    sharedAttachmentUrlsRef.current = [];
  };

  // Sync controlled inputs whenever the opened card or server fields change
  useEffect(() => {
    setEditTitle(card.title);
    setEditDetails(card.details || '');
    setEditDue(card.due || '');
    setEditRoute(card.routeType);
    setEditKpi(card.kpi || '');
    setDelegateScope(card.scope || ASSIGNED_DEPARTMENT);
    setDelegateOwner(card.owner || 'Team Leader');
    setDelegateNote('');
    setShowDelegateForm(false);
  }, [card.id, card.title, card.details, card.due, card.routeType, card.kpi, card.scope, card.owner]);

  // Reset comment draft and revoke any local preview object URL only when switching to a different card
  useEffect(() => {
    setCommentText('');
    setCommentError(null);
    pendingCommentIdemKeyRef.current = null;
    setLegacyVisibleCount(DEFAULT_EVENT_PAGE_SIZE);
    setImageError(null);
    setImageLoadFailed(false);
    setPendingRetry(null);
    setConfirmedLocalMigrations({});
    if (localPreviewUrlRef.current) {
      URL.revokeObjectURL(localPreviewUrlRef.current);
      localPreviewUrlRef.current = null;
    }
    setLocalPreview(null);
  }, [card.id]);

  // Load latest 25 append-only events when subcollection history adapter is enabled
  useEffect(() => {
    if (!subcollectionMode || !eventHistoryAdapter || !eventHistoryAuth) {
      setSubcollectionEvents([]);
      setHistoryTotalCount(null);
      setHistoryHasMore(false);
      setHistoryNextBeforeSeq(null);
      setHistoryReadDenied(false);
      setLoadingHistory(false);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    setHistoryReadDenied(false);
    setCommentError(null);
    eventHistoryAdapter
      .listEventsPage(eventHistoryAuth, {
        workspaceId: parentCardRef.workspaceId,
        cardId: card.id,
        pageSize: DEFAULT_EVENT_PAGE_SIZE,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.data) {
          setSubcollectionEvents(res.data.events);
          setHistoryTotalCount(res.data.totalCount);
          setHistoryHasMore(res.data.hasMore);
          setHistoryNextBeforeSeq(res.data.nextBeforeSequence);
          setHistoryReadDenied(false);
        } else {
          setSubcollectionEvents([]);
          setHistoryTotalCount(null);
          setHistoryHasMore(false);
          setHistoryNextBeforeSeq(null);
          const deniedCodes = new Set<PulseCardEventErrorCode>([
            'unauthenticated',
            'email_not_verified',
            'cross_tenant_denied',
            'not_workspace_member',
            'not_card_member',
            'scope_out_of_bounds',
          ]);
          if (res.errorCode && deniedCodes.has(res.errorCode)) {
            setHistoryReadDenied(true);
          } else {
            setCommentError(
              t(
                'Could not load event history for this card.',
                'Kunde inte läsa in händelsehistoriken för detta kort.'
              )
            );
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCommentError(
            t(
              'Could not load event history for this card.',
              'Kunde inte läsa in händelsehistoriken för detta kort.'
            )
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subcollectionMode, eventHistoryAdapter, eventHistoryAuth, parentCardRef.workspaceId, card.id]);

  // Probe shared backend health when a shared client is wired
  useEffect(() => {
    if (!persistentPilotEnabled || !sharedAttachmentClient) {
      setSharedHealth(null);
      return;
    }
    let cancelled = false;
    sharedAttachmentClient.getHealth().then((info) => {
      if (!cancelled) {
        setSharedHealth(info);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [persistentPilotEnabled, sharedAttachmentClient]);

  // Load saved isolated pilot attachments for the active (workspaceId, cardId)
  useEffect(() => {
    if (!persistentPilotEnabled || !resolvedAdapter || !attachmentAuth) {
      revokeAllSavedUrls();
      setSavedAttachments([]);
      setActiveAttachmentId(null);
      return;
    }

    let cancelled = false;
    setLoadingAttachments(true);
    setImageError(null);
    setImageLoadFailed(false);

    resolvedAdapter
      .listAttachments(attachmentAuth, parentCardRef)
      .then((res) => {
        if (cancelled) return;
        revokeAllSavedUrls();
        if (!res.ok || !res.data) {
          setSavedAttachments([]);
          setActiveAttachmentId(null);
          return;
        }
        const displays: SavedAttachmentDisplay[] = res.data.map((item) => {
          const url = URL.createObjectURL(item.blob);
          savedAttachmentUrlsRef.current.push(url);
          return { meta: item.meta, url, blob: item.blob };
        });
        setSavedAttachments(displays);
        setActiveAttachmentId((prev) =>
          prev && displays.some((d) => d.meta.attachmentId === prev)
            ? prev
            : displays[displays.length - 1]?.meta.attachmentId ?? null
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingAttachments(false);
      });

    return () => {
      cancelled = true;
      revokeAllSavedUrls();
    };
  }, [
    persistentPilotEnabled,
    resolvedAdapter,
    attachmentAuth?.uid,
    attachmentAuth?.activeWorkspaceId,
    attachmentAuth?.activeRole,
    attachmentAuth?.assignedSite,
    attachmentAuth?.assignedDepartment,
    parentCardRef.id,
    parentCardRef.workspaceId,
    parentCardRef.scope,
  ]);

  // Load shared server-stored attachments when shared backend is active
  useEffect(() => {
    if (!sharedActive || !sharedAttachmentClient || !attachmentAuth) {
      revokeAllSharedUrls();
      setSharedAttachments([]);
      setActiveSharedId(null);
      setSharedReadDenied(false);
      return;
    }

    let cancelled = false;
    setLoadingShared(true);
    setSharedReadDenied(false);
    setImageLoadFailed(false);

    sharedAttachmentClient
      .listAttachments(parentCardRef.workspaceId, parentCardRef.id)
      .then(async (listRes) => {
        if (cancelled) return;
        revokeAllSharedUrls();
        if (!listRes.ok || !listRes.data) {
          if (listRes.httpStatus === 403 || listRes.httpStatus === 401) {
            setSharedReadDenied(true);
          }
          setSharedAttachments([]);
          setActiveSharedId(null);
          return;
        }

        const displays: SharedAttachmentDisplay[] = [];
        for (const meta of listRes.data) {
          const blobRes = await sharedAttachmentClient.fetchAttachmentBlob(
            parentCardRef.workspaceId,
            parentCardRef.id,
            meta.attachmentId
          );
          if (cancelled) {
            revokeAllSharedUrls();
            return;
          }
          if (blobRes.ok && blobRes.data) {
            const url = URL.createObjectURL(blobRes.data);
            sharedAttachmentUrlsRef.current.push(url);
            displays.push({ meta, url });
          }
        }

        setSharedAttachments(displays);
        setActiveSharedId((prev) =>
          prev && displays.some((d) => d.meta.attachmentId === prev)
            ? prev
            : displays[displays.length - 1]?.meta.attachmentId ?? null
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingShared(false);
      });

    return () => {
      cancelled = true;
      revokeAllSharedUrls();
    };
  }, [
    sharedActive,
    sharedAttachmentClient,
    attachmentAuth?.uid,
    attachmentAuth?.activeWorkspaceId,
    parentCardRef.id,
    parentCardRef.workspaceId,
  ]);

  // Revoke all object URLs on unmount to guarantee zero memory leaks
  useEffect(() => {
    return () => {
      if (localPreviewUrlRef.current) {
        URL.revokeObjectURL(localPreviewUrlRef.current);
        localPreviewUrlRef.current = null;
      }
      revokeAllSavedUrls();
      revokeAllSharedUrls();
    };
  }, []);

  // Keyboard accessibility: focus close button on mount, restore focus on unmount, Escape to close
  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (showDelegateForm) {
          setShowDelegateForm(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [onClose, showDelegateForm]);

  // Scroll latest comment into view smoothly when new comments arrive
  useEffect(() => {
    commentEndRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [card.comments.length]);

  // Resolve existing governance links read-only for rich compact context
  const linkedKpi = useMemo(
    () => (card.kpi ? kpis.find((k) => k.id === card.kpi) : undefined),
    [kpis, card.kpi]
  );
  const linkedInitiative = useMemo(
    () => (card.initiative ? initiatives.find((i) => i.id === card.initiative) : undefined),
    [initiatives, card.initiative]
  );
  const linkedProject = useMemo(
    () => (card.project ? projects.find((p) => p.id === card.project) : undefined),
    [projects, card.project]
  );
  const linkedBlocker = useMemo(
    () => (card.blockerId ? blockers.find((b) => b.id === card.blockerId) : undefined),
    [blockers, card.blockerId]
  );
  const linkedGoal = useMemo(() => {
    if (linkedInitiative?.goal) {
      const byInit = goals.find((g) => g.id === linkedInitiative.goal);
      if (byInit) return byInit;
    }
    if (card.kpi) {
      return goals.find((g) => g.kpi === card.kpi);
    }
    return undefined;
  }, [goals, linkedInitiative, card.kpi]);

  const linkedProjectTasks = useMemo(
    () => (card.project ? tasks.filter((item) => item.project === card.project) : []),
    [tasks, card.project]
  );

  const hasUnsavedChanges =
    editTitle !== card.title ||
    editDetails !== (card.details || '') ||
    editDue !== (card.due || '') ||
    editRoute !== card.routeType ||
    editKpi !== (card.kpi || '');

  const hasGovernanceLinks = Boolean(
    card.kpi || card.initiative || card.project || card.blockerId || linkedGoal
  );

  const activeSavedAttachment = useMemo(
    () =>
      savedAttachments.find((item) => item.meta.attachmentId === activeAttachmentId) ||
      savedAttachments[savedAttachments.length - 1] ||
      null,
    [savedAttachments, activeAttachmentId]
  );

  const activeSharedAttachment = useMemo(
    () =>
      sharedAttachments.find((item) => item.meta.attachmentId === activeSharedId) ||
      sharedAttachments[sharedAttachments.length - 1] ||
      null,
    [sharedAttachments, activeSharedId]
  );

  const formatAttachmentError = (
    code: AttachmentOperationResult<unknown>['errorCode'] | SharedAttachmentErrorCode
  ): string => {
    switch (code) {
      case 'file_too_large':
        return t(
          'Image is too large (max 5 MB).',
          'Bilden är för stor (max 5 MB).'
        );
      case 'empty_file':
        return t('Selected file is empty.', 'Den valda filen är tom.');
      case 'invalid_mime':
        return t(
          'Unsupported file format. Choose PNG, JPG, WebP, or GIF.',
          'Filformatet stöds inte. Välj PNG, JPG, WebP eller GIF.'
        );
      case 'signature_mismatch':
        return t(
          'File contents do not match a valid PNG, JPG, WebP, or GIF image signature.',
          'Filens innehåll matchar inte en giltig PNG-, JPG-, WebP- eller GIF-signatur.'
        );
      case 'invalid_extension':
        return t(
          'File extension does not match the image type.',
          'Filändelsen matchar inte bildtypen.'
        );
      case 'invalid_filename':
        return t(
          'Filename contains disallowed characters or path segments.',
          'Filnamnet innehåller otillåtna tecken eller sökvägssegment.'
        );
      case 'max_attachments_reached':
        return t(
          `Maximum ${MAX_ATTACHMENTS_PER_CARD} saved images per card reached.`,
          `Max ${MAX_ATTACHMENTS_PER_CARD} sparade bilder per kort uppnått.`
        );
      case 'readonly_role_denied':
        return t(
          'Read-only Auditor role cannot upload or delete images.',
          'Skrivskyddad revisor kan inte ladda upp eller ta bort bilder.'
        );
      case 'unauthenticated':
      case 'email_not_verified':
        return t(
          'Sign in with a verified account to access shared card attachments.',
          'Logga in med ett verifierat konto för att använda delade kortbilder.'
        );
      case 'shared_storage_unavailable':
        return t(
          'Shared cloud storage is not active in this environment.',
          'Delad molnlagring är inte aktiv i denna miljö.'
        );
      case 'checksum_mismatch':
        return t(
          'File integrity checksum verification failed on the server. Please retry.',
          'Serverns kontrollsumma matchade inte bildfilen. Försök igen.'
        );
      case 'binary_missing':
      case 'network_error':
        return t(
          'Upload did not complete. You can safely retry without duplicating the attachment.',
          'Uppladdningen slutfördes inte. Du kan försöka igen utan att skapa dubbletter.'
        );
      case 'cross_tenant_denied':
      case 'not_workspace_member':
      case 'not_card_member':
      case 'scope_out_of_bounds':
        return t(
          'You do not have permission to attach images to this card scope or workspace.',
          'Du saknar behörighet att spara bilder för detta korts organisationsenhet eller arbetsyta.'
        );
      default:
        return sharedActive
          ? t(
              'Could not save image in shared server storage.',
              'Kunde inte spara bilden i delad serverlagring.'
            )
          : t(
              'Could not save image in local pilot storage.',
              'Kunde inte spara bilden i lokal pilotlagring.'
            );
    }
  };

  const executeSharedUpload = async (file: File, resumePendingAttachmentId?: string) => {
    if (!sharedAttachmentClient || !attachmentAuth) return;
    setUploadingImage(true);
    setImageError(null);
    setImageLoadFailed(false);
    try {
      const res = await sharedAttachmentClient.uploadAttachment(parentCardRef.workspaceId, parentCardRef.id, {
        file,
        fileName: file.name,
        resumePendingAttachmentId,
      });
      if (!res.ok || !res.data) {
        setImageError(formatAttachmentError(res.errorCode));
        if (res.pendingAttachmentId || res.errorCode === 'network_error' || res.errorCode === 'binary_missing') {
          setPendingRetry({ file, pendingAttachmentId: res.pendingAttachmentId });
        } else {
          setPendingRetry(null);
        }
        return;
      }

      setPendingRetry(null);
      const blobRes = await sharedAttachmentClient.fetchAttachmentBlob(
        parentCardRef.workspaceId,
        parentCardRef.id,
        res.data.attachmentId
      );
      const displayBlob = blobRes.ok && blobRes.data ? blobRes.data : file;
      const objectUrl = URL.createObjectURL(displayBlob);
      sharedAttachmentUrlsRef.current.push(objectUrl);
      const created: SharedAttachmentDisplay = { meta: res.data, url: objectUrl };
      setSharedAttachments((prev) => [
        ...prev.filter((item) => item.meta.attachmentId !== created.meta.attachmentId),
        created,
      ]);
      setActiveSharedId(created.meta.attachmentId);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleMigrateLocalAttachment = async (localItem: SavedAttachmentDisplay) => {
    if (!sharedActive || !sharedAttachmentClient || !canUploadAttachments || migratingLocalId) return;
    setMigratingLocalId(localItem.meta.attachmentId);
    setImageError(null);
    try {
      const res = await sharedAttachmentClient.uploadAttachment(parentCardRef.workspaceId, parentCardRef.id, {
        file: localItem.blob,
        fileName: localItem.meta.safeFileName,
        expectedSha256Hex: localItem.meta.sha256Hex,
      });
      if (!res.ok || !isLocalMigrationConfirmedOnServer(localItem.meta, res.data)) {
        setImageError(formatAttachmentError(res.errorCode || 'checksum_mismatch'));
        return;
      }
      const confirmed = res.data!;
      const blobRes = await sharedAttachmentClient.fetchAttachmentBlob(
        parentCardRef.workspaceId,
        parentCardRef.id,
        confirmed.attachmentId
      );
      const objectUrl = URL.createObjectURL(blobRes.ok && blobRes.data ? blobRes.data : localItem.blob);
      sharedAttachmentUrlsRef.current.push(objectUrl);
      setSharedAttachments((prev) => [
        ...prev.filter((item) => item.meta.attachmentId !== confirmed.attachmentId),
        { meta: confirmed, url: objectUrl },
      ]);
      setActiveSharedId(confirmed.attachmentId);
      setConfirmedLocalMigrations((prev) => ({
        ...prev,
        [localItem.meta.attachmentId]: confirmed,
      }));
    } finally {
      setMigratingLocalId(null);
    }
  };

  const handleRemoveConfirmedLocalCopy = async (localItem: SavedAttachmentDisplay) => {
    if (!resolvedAdapter || !attachmentAuth || !canUploadAttachments || removingLocalId) return;
    // Strict guard: NEVER remove a local copy unless confirmed ready on the server with matching SHA-256
    const confirmedServerRecord =
      confirmedLocalMigrations[localItem.meta.attachmentId] ||
      sharedAttachments.find((s) => isLocalMigrationConfirmedOnServer(localItem.meta, s.meta))?.meta;
    if (!isLocalMigrationConfirmedOnServer(localItem.meta, confirmedServerRecord)) {
      return;
    }

    setRemovingLocalId(localItem.meta.attachmentId);
    setImageError(null);
    try {
      const delRes = await resolvedAdapter.deleteAttachment(
        attachmentAuth,
        parentCardRef,
        localItem.meta.attachmentId
      );
      if (!delRes.ok) {
        setImageError(formatAttachmentError(delRes.errorCode));
        return;
      }
      URL.revokeObjectURL(localItem.url);
      savedAttachmentUrlsRef.current = savedAttachmentUrlsRef.current.filter((u) => u !== localItem.url);
      setSavedAttachments((prev) => prev.filter((item) => item.meta.attachmentId !== localItem.meta.attachmentId));
    } finally {
      setRemovingLocalId(null);
    }
  };

  const clearLocalPreview = async () => {
    if (sharedActive && sharedAttachmentClient && attachmentAuth) {
      if (!canUploadAttachments || !activeSharedAttachment || deletingAttachmentId) return;
      const targetId = activeSharedAttachment.meta.attachmentId;
      setDeletingAttachmentId(targetId);
      setImageError(null);
      try {
        const res = await sharedAttachmentClient.deleteAttachment(
          parentCardRef.workspaceId,
          parentCardRef.id,
          targetId
        );
        if (!res.ok) {
          setImageError(formatAttachmentError(res.errorCode));
          return;
        }
        URL.revokeObjectURL(activeSharedAttachment.url);
        sharedAttachmentUrlsRef.current = sharedAttachmentUrlsRef.current.filter(
          (u) => u !== activeSharedAttachment.url
        );
        setSharedAttachments((prev) => {
          const remaining = prev.filter((item) => item.meta.attachmentId !== targetId);
          setActiveSharedId(remaining[remaining.length - 1]?.meta.attachmentId ?? null);
          return remaining;
        });
        setImageLoadFailed(false);
      } finally {
        setDeletingAttachmentId(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
      return;
    }

    if (persistentPilotEnabled && resolvedAdapter && attachmentAuth) {
      if (!canUploadAttachments || !activeSavedAttachment || deletingAttachmentId) return;
      const targetId = activeSavedAttachment.meta.attachmentId;
      setDeletingAttachmentId(targetId);
      setImageError(null);
      try {
        const res = await resolvedAdapter.deleteAttachment(attachmentAuth, parentCardRef, targetId);
        if (!res.ok) {
          setImageError(formatAttachmentError(res.errorCode));
          return;
        }
        URL.revokeObjectURL(activeSavedAttachment.url);
        savedAttachmentUrlsRef.current = savedAttachmentUrlsRef.current.filter(
          (u) => u !== activeSavedAttachment.url
        );
        setSavedAttachments((prev) => {
          const remaining = prev.filter((item) => item.meta.attachmentId !== targetId);
          setActiveAttachmentId(remaining[remaining.length - 1]?.meta.attachmentId ?? null);
          return remaining;
        });
        setImageLoadFailed(false);
      } finally {
        setDeletingAttachmentId(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
      return;
    }

    if (localPreviewUrlRef.current) {
      URL.revokeObjectURL(localPreviewUrlRef.current);
      localPreviewUrlRef.current = null;
    }
    setLocalPreview(null);
    setImageError(null);
    setImageLoadFailed(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSelectLocalImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (sharedActive && sharedAttachmentClient && attachmentAuth) {
      if (!canUploadAttachments || uploadingImage) {
        e.target.value = '';
        return;
      }
      await executeSharedUpload(file);
      e.target.value = '';
      return;
    }

    if (persistentPilotEnabled && resolvedAdapter && attachmentAuth) {
      if (!canUploadAttachments || uploadingImage) {
        e.target.value = '';
        return;
      }
      setUploadingImage(true);
      setImageError(null);
      setImageLoadFailed(false);
      try {
        const res = await resolvedAdapter.uploadAttachment(attachmentAuth, parentCardRef, file);
        if (!res.ok || !res.data) {
          setImageError(formatAttachmentError(res.errorCode));
          return;
        }
        const objectUrl = URL.createObjectURL(res.data.blob);
        savedAttachmentUrlsRef.current.push(objectUrl);
        const created: SavedAttachmentDisplay = { meta: res.data.meta, url: objectUrl, blob: res.data.blob };
        setSavedAttachments((prev) => [...prev, created]);
        setActiveAttachmentId(created.meta.attachmentId);
      } finally {
        setUploadingImage(false);
        e.target.value = '';
      }
      return;
    }

    if (readOnly) return;
    const validation = validateLocalPreviewImageFile(file);
    if (!validation.ok) {
      if (validation.code === 'invalid_type') {
        setImageError(
          t(
            'Unsupported file format. Choose PNG, JPG, WebP, or GIF.',
            'Filformatet stöds inte. Välj PNG, JPG, WebP eller GIF.'
          )
        );
      } else {
        setImageError(
          t(
            'Image is too large (max 5 MB for local test preview).',
            'Bilden är för stor (max 5 MB för lokal testförhandsvisning).'
          )
        );
      }
      e.target.value = '';
      return;
    }

    if (localPreviewUrlRef.current) {
      URL.revokeObjectURL(localPreviewUrlRef.current);
    }
    const objectUrl = URL.createObjectURL(file);
    localPreviewUrlRef.current = objectUrl;
    setImageError(null);
    setImageLoadFailed(false);
    setLocalPreview({
      url: objectUrl,
      name: file.name,
      size: file.size,
      type: file.type,
    });
    e.target.value = '';
  };

  const handleSaveDetails = async () => {
    if (readOnly || savingCard) return;
    setSavingCard(true);
    try {
      await onSaveDetails(card.id, {
        title: editTitle,
        details: editDetails,
        due: editDue,
        routeType: editRoute,
        kpi: editKpi,
      });
    } catch {
      // failMutation in WorkspaceContext already handles error feedback
    } finally {
      setSavingCard(false);
    }
  };

  const handleConfirmDelegate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || delegating) return;
    setDelegating(true);
    try {
      await onDelegate(card.id, delegateScope, delegateOwner, delegateNote);
      setShowDelegateForm(false);
      setDelegateNote('');
    } finally {
      setDelegating(false);
    }
  };

  const formatEventError = (code?: PulseCardEventErrorCode): string => {
    switch (code) {
      case 'legacy_cap_reached':
        return t(
          'This card has reached the current 50-entry history limit. New notes are paused so older history is never deleted. Your draft is preserved.',
          'Kortet har nått nuvarande gräns på 50 loggposter. Nya poster pausas så att äldre historik aldrig raderas. Ditt utkast finns kvar.'
        );
      case 'readonly_role_denied':
        return t(
          'Read-only Auditor access cannot post notes or modify card history.',
          'Skrivskyddad revisorsroll kan inte skicka anteckningar eller ändra korthistorik.'
        );
      case 'scope_out_of_bounds':
      case 'cross_tenant_denied':
      case 'not_workspace_member':
      case 'not_card_member':
        return t(
          'You do not have permission to write to this card or unit.',
          'Du saknar behörighet att skriva till detta kort eller denna enhet.'
        );
      case 'unauthenticated':
      case 'email_not_verified':
        return t(
          'Please sign in with a verified account before posting.',
          'Logga in med ett verifierat konto innan du skickar en anteckning.'
        );
      default:
        return t(
          'Could not save your note right now. Your draft was preserved — please try again.',
          'Kunde inte spara anteckningen just nu. Ditt utkast finns kvar — försök igen.'
        );
    }
  };

  const formatEventTypeLabel = (eventType: PulseCardEventType): string => {
    switch (eventType) {
      case 'comment':
        return t('Note', 'Anteckning');
      case 'status_change':
        return t('Status', 'Status');
      case 'completed':
        return t('Done', 'Klar');
      case 'reopened':
        return t('Reopened', 'Återöppnad');
      case 'escalated':
        return t('Escalated', 'Eskalerad');
      case 'delegated':
        return t('Delegated', 'Delegerad');
      case 'blocker_sync':
        return t('Blocker sync', 'Hindersynk');
      case 'legacy_unclassified':
      default:
        return t('Legacy entry', 'Äldre post');
    }
  };

  const handleLoadOlderEvents = async () => {
    if (subcollectionMode && eventHistoryAdapter && eventHistoryAuth) {
      if (loadingOlderHistory || !historyHasMore || historyNextBeforeSeq === null) return;
      setLoadingOlderHistory(true);
      try {
        const res = await eventHistoryAdapter.listEventsPage(eventHistoryAuth, {
          workspaceId: parentCardRef.workspaceId,
          cardId: card.id,
          pageSize: DEFAULT_EVENT_PAGE_SIZE,
          beforeSequence: historyNextBeforeSeq,
        });
        if (res.ok && res.data) {
          const olderEvents = res.data.events;
          setSubcollectionEvents((prev) => {
            const seen = new Set(prev.map((item) => item.eventId));
            const uniqueOlder = olderEvents.filter((item) => !seen.has(item.eventId));
            return [...uniqueOlder, ...prev];
          });
          setHistoryHasMore(res.data.hasMore);
          setHistoryNextBeforeSeq(res.data.nextBeforeSequence);
          setHistoryTotalCount(res.data.totalCount);
        }
      } finally {
        setLoadingOlderHistory(false);
      }
      return;
    }
    setLegacyVisibleCount((prev) => prev + DEFAULT_EVENT_PAGE_SIZE);
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (readOnly || postingComment || !trimmed) return;
    setCommentError(null);

    if (subcollectionMode && eventHistoryAdapter && eventHistoryAuth) {
      if (!pendingCommentIdemKeyRef.current) {
        pendingCommentIdemKeyRef.current = generateIdempotencyKey('cmt');
      }
      const idempotencyKey = pendingCommentIdemKeyRef.current;
      setPostingComment(true);
      try {
        const res = await eventHistoryAdapter.appendComment(eventHistoryAuth, {
          workspaceId: parentCardRef.workspaceId,
          cardId: card.id,
          text: trimmed,
          idempotencyKey,
        });
        if (!res.ok || !res.data) {
          // Preserve draft AND idempotency key so retrying never creates duplicates
          setCommentError(formatEventError(res.errorCode));
          return;
        }
        const savedEvent = res.data;
        setSubcollectionEvents((prev) => {
          if (prev.some((item) => item.eventId === savedEvent.eventId)) return prev;
          return [...prev, savedEvent];
        });
        if (!res.idempotent) {
          setHistoryTotalCount((prev) => (typeof prev === 'number' ? prev + 1 : 1));
        }
        pendingCommentIdemKeyRef.current = null;
        setCommentText('');
      } catch {
        // Preserve draft and idempotency key on unexpected network/runtime error
        setCommentError(formatEventError('storage_error'));
      } finally {
        setPostingComment(false);
      }
      return;
    }

    // Legacy guarded path: never silently truncate oldest entries when 50/50 is reached
    if (legacyCapacity.isAtOrOverCap) {
      setCommentError(formatEventError('legacy_cap_reached'));
      return;
    }

    setPostingComment(true);
    try {
      await onAddComment(card.id, trimmed);
      setCommentText('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('legacy_cap_reached')) {
        setCommentError(formatEventError('legacy_cap_reached'));
      } else {
        setCommentError(formatEventError('storage_error'));
      }
      // Unsaved draft intentionally preserved in commentText on failure
    } finally {
      setPostingComment(false);
    }
  };

  const handleLinkNavigate = (
    route: 'kpis' | 'goal' | 'initiative' | 'project' | 'reviews',
    id?: string
  ) => {
    onClose();
    onNavigate(route, id);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pulse-card-detail-title"
      data-testid="pulse-card-detail-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] sm:p-4 lg:p-6 no-print overflow-hidden"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[95vh] sm:max-h-[90vh] bg-[var(--surface)] border border-[var(--border-strong)] sm:rounded-2xl rounded-t-2xl flex flex-col shadow-2xl overflow-hidden min-w-0">
        {/* Top Header: Card ID, Title, Status, Scope, Owner, Due Date, and Existing Action Controls */}
        <header className="px-4 sm:px-6 py-4 border-b border-[var(--border)] bg-[var(--surface)] shrink-0 space-y-3 min-w-0">
          <div className="flex items-start justify-between gap-3 min-w-0">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  data-testid="pulse-detail-id"
                  className="font-mono font-bold tabular-nums text-[var(--muted)]"
                >
                  {card.id}
                </span>
                <StatusBadge label={card.status} />
                <StatusBadge label={card.routeType} />
                {card.blockerId && <StatusBadge label={card.blockerId} tone="red" />}
                {readOnly && (
                  <span
                    data-testid="pulse-detail-readonly-notice"
                    className="text-[11px] font-medium text-[var(--muted)]"
                  >
                    · {t('Read-only (Auditor)', 'Skrivskyddad (Revisor)')}
                  </span>
                )}
              </div>

              <h2
                id="pulse-card-detail-title"
                className="text-base sm:text-lg font-bold tracking-[-0.01em] text-[var(--ink)] leading-snug break-words"
              >
                {card.title}
              </h2>

              {/* Clean unboxed metadata strip with typographic separators */}
              <div
                data-testid="pulse-detail-meta"
                className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]"
              >
                <span className="font-medium text-[var(--ink)]">{tScope(card.scope)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('Owner', 'Ansvarig')}:{' '}
                  <strong className="font-semibold text-[var(--ink)]">{card.owner}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {t('Due', 'Slutdatum')}:{' '}
                  <strong className="font-mono font-semibold text-[var(--ink)]">
                    {card.due || t('Not set', 'Ej satt')}
                  </strong>
                </span>
                {card.createdDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {t('Logged', 'Skapad')}: <span className="font-mono">{card.createdDate}</span>
                    </span>
                  </>
                )}
              </div>

              {card.delegatedBy && (
                <p className="text-xs text-sky-800 dark:text-sky-300">
                  {t('Delegated by', 'Delegerad av')} {card.delegatedBy}
                  {card.delegatedAt ? ` (${card.delegatedAt})` : ''}
                  {card.delegationNote ? ` — ${card.delegationNote}` : ''}
                </p>
              )}
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label={t('Close card details', 'Stäng kortdetaljer')}
              data-testid="pulse-detail-close"
              className="shrink-0 inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Existing Top Action Bar (exact same handlers, hidden for read-only Auditor) */}
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2 pt-1 min-w-0">
              <button
                type="button"
                data-testid="pulse-detail-toggle-done"
                onClick={() => onToggleDone(card.id)}
                className={`inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-[34px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  card.status === 'Done'
                    ? 'border-[var(--border-strong)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                    : 'border-emerald-700/30 bg-emerald-600/10 text-emerald-800 hover:bg-emerald-600/15 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-300'
                }`}
              >
                {card.status === 'Done' ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t('Reopen', 'Återöppna')}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('Mark Done', 'Klar')}</span>
                  </>
                )}
              </button>

              {card.status !== 'Escalated' && (
                <button
                  type="button"
                  data-testid="pulse-detail-escalate"
                  onClick={() => onEscalate(card.id)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-[34px] rounded-lg border border-rose-600/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-500/15 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{t('Escalate', 'Eskalera')}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="pulse-detail-delegate-toggle"
                aria-expanded={showDelegateForm}
                onClick={() => {
                  setShowDelegateForm((prev) => !prev);
                  setDelegateScope(card.scope || ASSIGNED_DEPARTMENT);
                  setDelegateOwner(card.owner || 'Team Leader');
                  setDelegateNote('');
                }}
                className={`inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-[34px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  showDelegateForm
                    ? 'border-teal-600 bg-teal-600/10 text-teal-800 dark:border-teal-400 dark:text-teal-300'
                    : 'border-[var(--border-strong)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <CornerDownRight className="w-3.5 h-3.5" />
                <span>{t('Delegate', 'Delegera')}</span>
              </button>
            </div>
          )}

          {/* Inline Delegation Form inside Detail View (uses existing delegatePulseCard handler) */}
          {!readOnly && showDelegateForm && (
            <form
              onSubmit={handleConfirmDelegate}
              data-testid="pulse-detail-delegate-form"
              className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] p-3 space-y-2.5"
            >
              <div className="text-xs font-semibold text-[var(--ink)]">
                {t('Delegate to Team / Owner', 'Delegera till team / ansvarig')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label={t('Target organization scope', 'Organisationsnivå')}
                  value={delegateScope}
                  onChange={(e) => setDelegateScope(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                >
                  {ALL_SCOPES.map((s) => (
                    <option key={s} value={s}>
                      {tScope(s)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label={t('New accountable owner', 'Ny ansvarig')}
                  value={delegateOwner}
                  onChange={(e) => setDelegateOwner(e.target.value)}
                  placeholder={t('New accountable owner', 'Ny ansvarig ägare')}
                  className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                />
                <input
                  type="text"
                  aria-label={t('Delegation instruction', 'Instruktion')}
                  value={delegateNote}
                  onChange={(e) => setDelegateNote(e.target.value)}
                  placeholder={t('Instruction (optional)', 'Instruktion (valfritt)')}
                  className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                />
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDelegateForm(false)}
                  className="min-h-[36px] rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  {t('Cancel', 'Avbryt')}
                </button>
                <button
                  type="submit"
                  disabled={delegating}
                  data-testid="pulse-detail-delegate-confirm"
                  className="min-h-[36px] rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 cursor-pointer"
                >
                  {t('Confirm Delegate', 'Bekräfta delegering')}
                </button>
              </div>
            </form>
          )}
        </header>

        {/* Main Content: 2 Columns on Desktop (Left: Context + Image Preview + Links, Right: Card Chat), Stacked on Mobile */}
        <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT COLUMN: Description/Context, Large Inline Image Preview, Compact Governance Links */}
          <div className="lg:col-span-7 lg:overflow-y-auto px-4 sm:px-6 py-5 space-y-6 min-w-0">
            {/* 1. Operational Description & Editable Controls */}
            <section className="space-y-3.5" aria-label={t('Card context and details', 'Beskrivning och kontext')}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[var(--ink)]">
                  {t('Description & Operational Context', 'Beskrivning & operativ kontext')}
                </h3>
                {!readOnly && hasUnsavedChanges && (
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    {t('Unsaved edits', 'Osparade ändringar')}
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="pulse-detail-title-input"
                    className="block text-[11px] font-semibold text-[var(--muted)] mb-1"
                  >
                    {t('Card Title', 'Kortrubrik')}
                  </label>
                  <input
                    id="pulse-detail-title-input"
                    type="text"
                    disabled={readOnly}
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] disabled:opacity-75"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pulse-detail-details-input"
                    className="block text-[11px] font-semibold text-[var(--muted)] mb-1"
                  >
                    {t('Operational Details / Countermeasure Context', 'Detaljer / Kontext för motåtgärd')}
                  </label>
                  <textarea
                    id="pulse-detail-details-input"
                    rows={3}
                    disabled={readOnly}
                    value={editDetails}
                    onChange={(e) => setEditDetails(e.target.value)}
                    placeholder={t(
                      'Add machine line, shift observations, or immediate containment steps...',
                      'Ange linje, skiftobservationer eller omedelbara åtgärder...'
                    )}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs sm:text-sm leading-relaxed text-[var(--ink)] disabled:opacity-75"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="min-w-0">
                    <label
                      htmlFor="pulse-detail-route-select"
                      className="block text-[11px] font-semibold text-[var(--muted)] mb-1"
                    >
                      {t('Routing Path', 'Hanteringsspår')}
                    </label>
                    <select
                      id="pulse-detail-route-select"
                      disabled={readOnly}
                      value={editRoute}
                      onChange={(e) => setEditRoute(e.target.value as PulseCard['routeType'])}
                      className="w-full min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--ink)] disabled:opacity-75"
                    >
                      <option value="Direct fix">{t('Direct fix', 'Snabbåtgärd')}</option>
                      <option value="A3">A3</option>
                      <option value="Escalate">{t('Escalate', 'Eskalera')}</option>
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="pulse-detail-due-input"
                      className="block text-[11px] font-semibold text-[var(--muted)] mb-1"
                    >
                      {t('Due Date', 'Slutdatum')}
                    </label>
                    <input
                      id="pulse-detail-due-input"
                      type="date"
                      disabled={readOnly}
                      value={editDue}
                      onChange={(e) => setEditDue(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2 text-xs font-mono tabular-nums text-[var(--ink)] disabled:opacity-75"
                    />
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="pulse-detail-kpi-select"
                      className="block text-[11px] font-semibold text-[var(--muted)] mb-1"
                    >
                      {t('Linked KPI', 'Kopplad KPI')}
                    </label>
                    <select
                      id="pulse-detail-kpi-select"
                      disabled={readOnly}
                      value={editKpi}
                      onChange={(e) => setEditKpi(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--ink)] disabled:opacity-75"
                    >
                      <option value="">{t('None', 'Ingen')}</option>
                      {kpis.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.id} · {k.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!readOnly && (
                  <div className="flex justify-end pt-0.5">
                    <button
                      type="button"
                      data-testid="pulse-detail-save"
                      disabled={savingCard || !hasUnsavedChanges}
                      onClick={handleSaveDetails}
                      className="min-h-[38px] rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer disabled:opacity-45"
                    >
                      {savingCard ? t('Saving...', 'Sparar...') : t('Save Card Details', 'Spara kortdetaljer')}
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* 2. Card Images: Shared Server Storage (when enabled), Local IndexedDB Pilot (fallback), or Session-Only */}
            <section
              className="pt-5 border-t border-[var(--border)] space-y-2.5"
              aria-label={
                sharedActive
                  ? t('Shared card image attachments', 'Delade kortbilder')
                  : persistentPilotEnabled
                    ? t('Card image attachments (local pilot)', 'Kortbilder (lokal pilotlagring)')
                    : t('Local test image preview', 'Lokal testbildförhandsvisning')
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xs font-bold text-[var(--ink)] inline-flex items-center gap-1.5">
                      {sharedActive ? (
                        <Cloud className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                      ) : persistentPilotEnabled && sharedHealth && !sharedHealth.sharedStorageEnabled ? (
                        <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      ) : null}
                      <span>
                        {sharedActive
                          ? t('Card Images (Shared Storage)', 'Kortbilder (delad lagring)')
                          : persistentPilotEnabled
                            ? t('Card Images (Local Pilot Storage)', 'Kortbilder (lokal pilotlagring)')
                            : t('Visual Preview (Local Test Only)', 'Bildförhandsvisning (endast lokalt test)')}
                      </span>
                    </h3>
                    {sharedActive && sharedAttachments.length > 0 && (
                      <span
                        data-testid="pulse-detail-image-count"
                        className="font-mono text-[11px] font-semibold tabular-nums text-[var(--muted)]"
                      >
                        {sharedAttachments.length}/{MAX_ATTACHMENTS_PER_CARD}
                      </span>
                    )}
                    {!sharedActive && persistentPilotEnabled && savedAttachments.length > 0 && (
                      <span
                        data-testid="pulse-detail-image-count"
                        className="font-mono text-[11px] font-semibold tabular-nums text-[var(--muted)]"
                      >
                        {savedAttachments.length}/{MAX_ATTACHMENTS_PER_CARD}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--muted)]">
                    {sharedActive
                      ? sharedHealth?.mode === 'firebase_staging_cloud'
                        ? t(
                            'Saved permanently on the server in isolated staging storage — visible across devices for authorized users on this card.',
                            'Sparas permanent på servern i isolerad staging-lagring — visas mellan enheter för behöriga användare på detta kort.'
                          )
                        : t(
                            'Saved on the active shared attachment server (isolated emulator) — visible across sessions for authorized users on this card.',
                            'Sparas på aktiv delad bilageserver (isolerad emulator) — visas mellan sessioner för behöriga användare på detta kort.'
                          )
                      : persistentPilotEnabled
                        ? t(
                            'Saved on this card in this browser’s isolated IndexedDB pilot — persists across close/reload locally (not synced to live cloud storage).',
                            'Sparas på detta kort i webbläsarens isolerade IndexedDB-pilot — finns kvar efter stängning och omladdning lokalt (ej molnsynkad produktionslagring).'
                          )
                        : t(
                            'Preview stays in this browser session only — never saved to the database or uploaded.',
                            'Förhandsvisningen ligger bara lokalt i webbläsaren — sparas inte i databasen och skickas inte vidare.'
                          )}
                  </p>
                </div>

                {canUploadAttachments && (
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleSelectLocalImage}
                      data-testid="pulse-detail-image-input"
                      aria-label={
                        sharedActive
                          ? t('Upload card image to shared storage', 'Ladda upp kortbild till delad lagring')
                          : persistentPilotEnabled
                            ? t('Upload card image to local pilot', 'Ladda upp kortbild till lokal pilot')
                            : t('Select local test image', 'Välj lokal testbild')
                      }
                      className="sr-only"
                    />
                    <button
                      type="button"
                      data-testid="pulse-detail-image-pick"
                      disabled={
                        uploadingImage ||
                        (sharedActive && sharedAttachments.length >= MAX_ATTACHMENTS_PER_CARD) ||
                        (!sharedActive &&
                          persistentPilotEnabled &&
                          savedAttachments.length >= MAX_ATTACHMENTS_PER_CARD)
                      }
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingImage
                          ? t('Saving...', 'Sparar...')
                          : sharedActive
                            ? sharedAttachments.length > 0
                              ? t('Add image', 'Lägg till bild')
                              : t('Upload image', 'Ladda upp bild')
                            : persistentPilotEnabled
                              ? savedAttachments.length > 0
                                ? t('Add image', 'Lägg till bild')
                                : t('Attach image', 'Bifoga bild')
                              : localPreview
                                ? t('Change test image', 'Byt testbild')
                                : t('Choose test image', 'Välj testbild')}
                      </span>
                    </button>
                    {((sharedActive && activeSharedAttachment) ||
                      (!sharedActive && persistentPilotEnabled && activeSavedAttachment) ||
                      (!persistentPilotEnabled && localPreview)) && (
                      <button
                        type="button"
                        data-testid="pulse-detail-image-clear"
                        disabled={Boolean(deletingAttachmentId)}
                        onClick={clearLocalPreview}
                        aria-label={
                          sharedActive
                            ? t('Delete shared card image', 'Ta bort delad kortbild')
                            : persistentPilotEnabled
                              ? t('Delete saved card image', 'Ta bort sparad kortbild')
                              : t('Remove local test image', 'Ta bort lokal testbild')
                        }
                        className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--muted)] hover:text-rose-700 dark:hover:text-rose-300 disabled:opacity-45 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Honest status banner whenever shared backend reports disabled/unprovisioned */}
              {persistentPilotEnabled &&
                sharedHealth &&
                !sharedHealth.sharedStorageEnabled &&
                sharedHealth.reason !== 'backend_unreachable' && (
                  <div
                    data-testid="pulse-detail-shared-unavailable"
                    className="rounded-lg border border-amber-600/25 bg-amber-500/8 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200 leading-relaxed"
                  >
                    <strong className="font-semibold">
                      {t('Shared cloud storage is not active yet:', 'Delad molnlagring är inte aktiv ännu:')}
                    </strong>{' '}
                    {t(
                      'This preview shares the published Firebase project and requires a separate staging project/bucket before cross-device cloud sync can be turned on. Local IndexedDB pilot images below remain intact in this browser and are not uploaded to the cloud.',
                      'Denna förhandsvisning delar Firebase-projekt med den publicerade appen och kräver ett separat staging-projekt/bucket innan delad molnsynk kan slås på. Lokala IndexedDB-pilotbilder nedan ligger kvar oförändrade i denna webbläsare och sparas inte i molnet.'
                    )}
                  </div>
                )}

              {imageError && (
                <div
                  role="alert"
                  data-testid="pulse-detail-image-error"
                  className="rounded-lg border border-rose-600/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2"
                >
                  <span>{imageError}</span>
                  {sharedActive && pendingRetry && canUploadAttachments && (
                    <button
                      type="button"
                      data-testid="pulse-detail-upload-retry"
                      disabled={uploadingImage}
                      onClick={() => executeSharedUpload(pendingRetry.file, pendingRetry.pendingAttachmentId)}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-600/35 bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{t('Retry upload', 'Försök igen')}</span>
                    </button>
                  )}
                </div>
              )}

              {sharedActive ? (
                sharedReadDenied ? (
                  <div
                    data-testid="pulse-detail-image-denied"
                    className="rounded-xl border border-amber-600/25 bg-amber-500/8 px-4 py-4 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200"
                  >
                    {t(
                      'Server denied access to shared attachments for this card’s workspace or organizational unit.',
                      'Servern nekade åtkomst till delade bilagor för detta korts arbetsyta eller organisationsenhet.'
                    )}
                  </div>
                ) : activeSharedAttachment && !imageLoadFailed ? (
                  <div
                    data-testid="pulse-detail-image-stage"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden"
                  >
                    <div className="relative flex items-center justify-center bg-slate-950/5 dark:bg-slate-950/40 min-h-[220px] sm:min-h-[280px] max-h-[380px] overflow-hidden">
                      <img
                        src={activeSharedAttachment.url}
                        alt={`${t('Shared card image for', 'Delad kortbild för')} ${card.id}: ${activeSharedAttachment.meta.safeFileName}`}
                        referrerPolicy="no-referrer"
                        onError={() => setImageLoadFailed(true)}
                        className="w-full max-h-[380px] object-contain"
                      />
                    </div>
                    <div
                      data-testid="pulse-detail-attachment-meta"
                      className="px-3.5 py-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]"
                    >
                      <span className="font-medium text-[var(--ink)] truncate max-w-[240px]">
                        {activeSharedAttachment.meta.safeFileName}
                      </span>
                      <span className="font-mono tabular-nums break-all">
                        {formatFileSize(activeSharedAttachment.meta.sizeBytes)} ·{' '}
                        {activeSharedAttachment.meta.attachmentId} ·{' '}
                        {activeSharedAttachment.meta.backendMode === 'firebase_staging_cloud'
                          ? t('Shared staging cloud', 'Delad staging-molnlagring')
                          : t('Shared server emulator', 'Delad server-emulator')}
                      </span>
                    </div>

                    {sharedAttachments.length > 1 && (
                      <div
                        data-testid="pulse-detail-image-thumbnails"
                        className="px-3 py-2 border-t border-[var(--border)] bg-[var(--surface-subtle)]/40 flex flex-wrap items-center gap-2"
                      >
                        {sharedAttachments.map((item) => {
                          const selected = item.meta.attachmentId === activeSharedAttachment.meta.attachmentId;
                          return (
                            <button
                              key={item.meta.attachmentId}
                              type="button"
                              data-testid={`pulse-detail-thumb-${item.meta.attachmentId}`}
                              onClick={() => {
                                setActiveSharedId(item.meta.attachmentId);
                                setImageLoadFailed(false);
                              }}
                              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors cursor-pointer max-w-[180px] ${
                                selected
                                  ? 'border-teal-600 bg-teal-600/10 text-teal-800 dark:border-teal-400 dark:text-teal-200 font-semibold'
                                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              <img
                                src={item.url}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="w-6 h-6 rounded object-cover shrink-0"
                              />
                              <span className="truncate">{item.meta.safeFileName}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    data-testid="pulse-detail-image-empty"
                    className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg)]/60 min-h-[168px] sm:min-h-[200px] px-4 py-6 flex flex-col items-center justify-center text-center gap-2"
                  >
                    <div className="w-10 h-10 rounded-full bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--muted)]">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                    <div className="text-xs font-semibold text-[var(--ink)]">
                      {loadingShared
                        ? t('Loading shared card images...', 'Laddar delade kortbilder...')
                        : imageLoadFailed
                          ? t('Could not render shared image file', 'Kunde inte visa den delade bildfilen')
                          : t('No shared image saved on this card yet', 'Ingen delad bild sparad på detta kort ännu')}
                    </div>
                    <p className="text-[11px] text-[var(--muted)] max-w-sm leading-relaxed">
                      {readOnly
                        ? t(
                            'Read-only Auditor mode — shared images on authorized cards appear here, but uploads are disabled.',
                            'Skrivskyddat revisorsläge — delade bilder på behöriga kort visas här, men uppladdning är avstängd.'
                          )
                        : t(
                            'Upload a PNG, JPG, WebP, or GIF (max 5 MB). Stored privately per card ID so authorized users see the same image across sessions.',
                            'Ladda upp PNG, JPG, WebP eller GIF (max 5 MB). Lagras privat per kort-ID så att behöriga användare ser samma bild mellan sessioner.'
                          )}
                    </p>
                  </div>
                )
              ) : persistentPilotEnabled && readAuthDecision && !readAuthDecision.allowed ? (
                <div
                  data-testid="pulse-detail-image-denied"
                  className="rounded-xl border border-amber-600/25 bg-amber-500/8 px-4 py-4 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200"
                >
                  {t(
                    'Attachments are restricted to authorized members within this card’s workspace and organizational unit.',
                    'Bilagor är begränsade till behöriga medlemmar inom kortets arbetsyta och organisationsenhet.'
                  )}
                </div>
              ) : persistentPilotEnabled ? (
                activeSavedAttachment && !imageLoadFailed ? (
                  <div
                    data-testid="pulse-detail-image-stage"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden"
                  >
                    <div className="relative flex items-center justify-center bg-slate-950/5 dark:bg-slate-950/40 min-h-[220px] sm:min-h-[280px] max-h-[380px] overflow-hidden">
                      <img
                        src={activeSavedAttachment.url}
                        alt={`${t('Saved card image for', 'Sparad kortbild för')} ${card.id}: ${activeSavedAttachment.meta.safeFileName}`}
                        referrerPolicy="no-referrer"
                        onError={() => setImageLoadFailed(true)}
                        className="w-full max-h-[380px] object-contain"
                      />
                    </div>
                    <div
                      data-testid="pulse-detail-attachment-meta"
                      className="px-3.5 py-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]"
                    >
                      <span className="font-medium text-[var(--ink)] truncate max-w-[240px]">
                        {activeSavedAttachment.meta.safeFileName}
                      </span>
                      <span className="font-mono tabular-nums break-all">
                        {formatFileSize(activeSavedAttachment.meta.sizeBytes)} · {activeSavedAttachment.meta.attachmentId} ·{' '}
                        {activeSavedAttachment.meta.storageMode === 'local_indexeddb_pilot'
                          ? t('Local IndexedDB pilot (saved on card)', 'Lokal IndexedDB-pilot (sparad på kortet)')
                          : t('Isolated local pilot (saved on card)', 'Isolerad lokal pilot (sparad på kortet)')}
                      </span>
                    </div>

                    {savedAttachments.length > 1 && (
                      <div
                        data-testid="pulse-detail-image-thumbnails"
                        className="px-3 py-2 border-t border-[var(--border)] bg-[var(--surface-subtle)]/40 flex flex-wrap items-center gap-2"
                      >
                        {savedAttachments.map((item) => {
                          const selected = item.meta.attachmentId === activeSavedAttachment.meta.attachmentId;
                          return (
                            <button
                              key={item.meta.attachmentId}
                              type="button"
                              data-testid={`pulse-detail-thumb-${item.meta.attachmentId}`}
                              onClick={() => {
                                setActiveAttachmentId(item.meta.attachmentId);
                                setImageLoadFailed(false);
                              }}
                              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors cursor-pointer max-w-[180px] ${
                                selected
                                  ? 'border-teal-600 bg-teal-600/10 text-teal-800 dark:border-teal-400 dark:text-teal-200 font-semibold'
                                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              <img
                                src={item.url}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="w-6 h-6 rounded object-cover shrink-0"
                              />
                              <span className="truncate">{item.meta.safeFileName}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    data-testid="pulse-detail-image-empty"
                    className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg)]/60 min-h-[168px] sm:min-h-[200px] px-4 py-6 flex flex-col items-center justify-center text-center gap-2"
                  >
                    <div className="w-10 h-10 rounded-full bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--muted)]">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                    <div className="text-xs font-semibold text-[var(--ink)]">
                      {loadingAttachments
                        ? t('Loading saved card images...', 'Laddar sparade kortbilder...')
                        : imageLoadFailed
                          ? t('Could not render saved image file', 'Kunde inte visa den sparade bildfilen')
                          : t('No image saved on this card yet', 'Ingen bild sparad på detta kort ännu')}
                    </div>
                    <p className="text-[11px] text-[var(--muted)] max-w-sm leading-relaxed">
                      {readOnly
                        ? t(
                            'Read-only Auditor mode — saved images on authorized cards appear here, but uploads are disabled.',
                            'Skrivskyddat revisorsläge — sparade bilder på behöriga kort visas här, men uppladdning är avstängd.'
                          )
                        : t(
                            'Attach a PNG, JPG, WebP, or GIF (max 5 MB). Saved locally per card ID in IndexedDB so it stays visible when reopening this card.',
                            'Bifoga PNG, JPG, WebP eller GIF (max 5 MB). Sparas lokalt per kort-ID i IndexedDB så att bilden finns kvar när kortet öppnas igen.'
                          )}
                    </p>
                  </div>
                )
              ) : localPreview && !imageLoadFailed ? (
                <div
                  data-testid="pulse-detail-image-stage"
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden"
                >
                  <div className="relative flex items-center justify-center bg-slate-950/5 dark:bg-slate-950/40 min-h-[220px] sm:min-h-[280px] max-h-[380px] overflow-hidden">
                    <img
                      src={localPreview.url}
                      alt={`${t('Local test preview for', 'Lokal testbild för')} ${card.id}: ${localPreview.name}`}
                      referrerPolicy="no-referrer"
                      onError={() => setImageLoadFailed(true)}
                      className="w-full max-h-[380px] object-contain"
                    />
                  </div>
                  <div className="px-3.5 py-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                    <span className="font-medium text-[var(--ink)] truncate max-w-[240px]">
                      {localPreview.name}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatFileSize(localPreview.size)} ·{' '}
                      {t('Local preview · not saved', 'Lokal förhandsvisning · sparas ej')}
                    </span>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="pulse-detail-image-empty"
                  className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg)]/60 min-h-[168px] sm:min-h-[200px] px-4 py-6 flex flex-col items-center justify-center text-center gap-2"
                >
                  <div className="w-10 h-10 rounded-full bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--muted)]">
                    <ImageIcon className="w-5 h-5" />
                  </div>
                  <div className="text-xs font-semibold text-[var(--ink)]">
                    {imageLoadFailed
                      ? t('Could not render selected image file', 'Kunde inte visa den valda bildfilen')
                      : t('No local test image selected', 'Ingen lokal testbild vald')}
                  </div>
                  <p className="text-[11px] text-[var(--muted)] max-w-sm leading-relaxed">
                    {readOnly
                      ? t(
                          'Image attachments are not stored in the workspace database.',
                          'Bildbilagor sparas inte i arbetsytans databas.'
                        )
                      : t(
                          'Select a PNG, JPG, WebP, or GIF (max 5 MB) to test the inline image area. Nothing is uploaded or saved.',
                          'Välj PNG, JPG, WebP eller GIF (max 5 MB) för att testa bildytan. Inget laddas upp eller sparas.'
                        )}
                  </p>
                </div>
              )}

              {/* Explicit migration strip for preserved local IndexedDB pilot images when shared backend is active */}
              {sharedActive && savedAttachments.length > 0 && (
                <div
                  data-testid="pulse-detail-local-migration"
                  className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)]/50 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-bold text-[var(--ink)]">
                      {t(
                        'Local browser pilot images preserved on this card',
                        'Lokala pilotbilder bevarade i denna webbläsare för detta kort'
                      )}{' '}
                      <span className="font-mono tabular-nums text-[var(--muted)]">({savedAttachments.length})</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                    {t(
                      'Local copies are never deleted automatically. Migrate to shared storage and confirm server checksum before removing any local copy.',
                      'Lokala kopior raderas aldrig automatiskt. Flytta till delad lagring och bekräfta serverns kontrollsumma innan du tar bort en lokal kopia.'
                    )}
                  </p>
                  <div className="space-y-2">
                    {savedAttachments.map((localItem) => {
                      const confirmedServer =
                        confirmedLocalMigrations[localItem.meta.attachmentId] ||
                        sharedAttachments.find((s) => isLocalMigrationConfirmedOnServer(localItem.meta, s.meta))?.meta;
                      const isConfirmed = isLocalMigrationConfirmedOnServer(localItem.meta, confirmedServer);
                      const isMigrating = migratingLocalId === localItem.meta.attachmentId;
                      const isRemoving = removingLocalId === localItem.meta.attachmentId;

                      return (
                        <div
                          key={localItem.meta.attachmentId}
                          data-testid={`pulse-detail-local-item-${localItem.meta.attachmentId}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <img
                              src={localItem.url}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded object-cover shrink-0 border border-[var(--border)]"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-[var(--ink)] truncate max-w-[200px]">
                                {localItem.meta.safeFileName}
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-[var(--muted)]">
                                {formatFileSize(localItem.meta.sizeBytes)} · sha256:{localItem.meta.sha256Hex.slice(0, 10)}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {isConfirmed ? (
                              <>
                                <span
                                  data-testid={`pulse-detail-migrated-badge-${localItem.meta.attachmentId}`}
                                  className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                                >
                                  ✓ {t('Confirmed on server', 'Bekräftad på servern')}
                                </span>
                                {canUploadAttachments && (
                                  <button
                                    type="button"
                                    data-testid={`pulse-detail-remove-local-${localItem.meta.attachmentId}`}
                                    disabled={isRemoving}
                                    onClick={() => handleRemoveConfirmedLocalCopy(localItem)}
                                    className="rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)] hover:text-rose-700 dark:hover:text-rose-300 disabled:opacity-45 cursor-pointer"
                                  >
                                    {isRemoving
                                      ? t('Removing...', 'Tar bort...')
                                      : t('Remove local copy', 'Ta bort lokal kopia')}
                                  </button>
                                )}
                              </>
                            ) : canUploadAttachments ? (
                              <button
                                type="button"
                                data-testid={`pulse-detail-migrate-${localItem.meta.attachmentId}`}
                                disabled={isMigrating}
                                onClick={() => handleMigrateLocalAttachment(localItem)}
                                className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-45 cursor-pointer"
                              >
                                <Cloud className="w-3 h-3" />
                                <span>
                                  {isMigrating
                                    ? t('Migrating...', 'Flyttar...')
                                    : t('Migrate to shared storage', 'Flytta till delad lagring')}
                                </span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-[var(--muted)]">
                                {t('Local browser copy only', 'Endast lokal webbläsarkopia')}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* 3. Compact Linked Strategy, KPI, Initiative, Project A3 & Blocker Strip */}
            {hasGovernanceLinks && (
              <section
                data-testid="pulse-detail-links"
                className="pt-5 border-t border-[var(--border)] space-y-2.5"
                aria-label={t('Linked Strategy & Escalation Chain', 'Kopplad strategi- & eskaleringskedja')}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-[var(--ink)]">
                    {t('Linked Strategy, KPI, A3 & Blockers', 'Kopplad strategi, KPI, A3 & hinder')}
                  </h3>
                  {linkedProjectTasks.length > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-[var(--muted)]">
                      {linkedProjectTasks.filter((item) => item.status === 'Done').length}/
                      {linkedProjectTasks.length} {t('A3 tasks done', 'A3-uppgifter klara')}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {linkedGoal && (
                    <button
                      type="button"
                      data-testid="pulse-detail-link-goal"
                      onClick={() => handleLinkNavigate('goal', linkedGoal.id)}
                      className="text-left rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 hover:border-teal-600 dark:hover:border-teal-400 transition-colors cursor-pointer min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                        <span className="font-mono font-semibold">{t('Goal', 'Mål')} · {linkedGoal.id}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-[var(--ink)] truncate">
                        {linkedGoal.title}
                      </div>
                    </button>
                  )}

                  {card.kpi && (
                    <button
                      type="button"
                      data-testid="pulse-detail-link-kpi"
                      onClick={() => handleLinkNavigate('kpis', card.kpi)}
                      className="text-left rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 hover:border-teal-600 dark:hover:border-teal-400 transition-colors cursor-pointer min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                        <span className="font-mono font-semibold">KPI · {card.kpi}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-[var(--ink)] truncate">
                        {linkedKpi ? linkedKpi.name : card.kpi}
                      </div>
                    </button>
                  )}

                  {card.initiative && (
                    <button
                      type="button"
                      data-testid="pulse-detail-link-initiative"
                      onClick={() => handleLinkNavigate('initiative', card.initiative)}
                      className="text-left rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 hover:border-teal-600 dark:hover:border-teal-400 transition-colors cursor-pointer min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                        <span className="font-mono font-semibold">
                          {t('Initiative', 'Initiativ')} · {card.initiative}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-[var(--ink)] truncate">
                        {linkedInitiative ? linkedInitiative.title : card.initiative}
                      </div>
                    </button>
                  )}

                  {card.project && (
                    <button
                      type="button"
                      data-testid="pulse-detail-link-project"
                      onClick={() => handleLinkNavigate('project', card.project)}
                      className="text-left rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 hover:border-teal-600 dark:hover:border-teal-400 transition-colors cursor-pointer min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                        <span className="font-mono font-semibold">
                          {t('Project A3', 'Projekt-A3')} · {card.project}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-[var(--ink)] truncate">
                        {linkedProject ? linkedProject.title : card.project}
                      </div>
                    </button>
                  )}

                  {card.blockerId && (
                    <button
                      type="button"
                      data-testid="pulse-detail-link-blocker"
                      onClick={() => handleLinkNavigate('reviews')}
                      className="text-left sm:col-span-2 rounded-lg border border-rose-600/25 bg-rose-500/8 px-3 py-2 hover:border-rose-600/50 dark:border-rose-400/25 dark:bg-rose-400/10 transition-colors cursor-pointer min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-rose-800 dark:text-rose-300">
                        <span className="font-mono font-semibold">
                          {t('Blocker', 'Hinder')} · {card.blockerId}
                          {linkedBlocker ? ` · ${linkedBlocker.status}` : ''}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </div>
                      {linkedBlocker && (
                        <div className="mt-0.5 text-xs text-[var(--ink)] line-clamp-2 break-words">
                          {linkedBlocker.summary}
                        </div>
                      )}
                    </button>
                  )}
                </div>
              </section>
            )}
          </div>

          {/* RIGHT COLUMN: Dedicated Card-Specific Notes & Activity Log Chat */}
          <aside
            data-testid="pulse-detail-chat"
            aria-label={t('Card notes and activity log', 'Anteckningar och händelselogg')}
            className="lg:col-span-5 flex flex-col border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--bg)]/55 min-h-[320px] lg:min-h-0 lg:overflow-hidden min-w-0"
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0 bg-[var(--surface)]/70">
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <h3 className="text-xs font-bold text-[var(--ink)] truncate">
                  {t('Notes & Activity Log', 'Anteckningar & händelselogg')}
                </h3>
              </div>
              <span
                data-testid="pulse-detail-history-count"
                className="font-mono text-xs font-semibold tabular-nums text-[var(--muted)]"
              >
                {subcollectionMode ? (historyTotalCount ?? subcollectionEvents.length) : card.comments.length}
              </span>
            </div>

            {/* Non-truncating legacy 50-cap notices (shown only in legacy guarded mode) */}
            {!subcollectionMode && legacyCapacity.isWarning && (
              <div
                data-testid="pulse-detail-history-cap-warning"
                className="px-4 sm:px-5 py-2 border-b border-amber-500/25 bg-amber-500/10 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2 shrink-0"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {t(
                    `History capacity ${legacyCapacity.currentCount}/${legacyCapacity.cap}. Existing entries are protected from deletion.`,
                    `Historikkapacitet ${legacyCapacity.currentCount}/${legacyCapacity.cap}. Befintliga poster skyddas mot radering.`
                  )}
                </span>
              </div>
            )}

            {!subcollectionMode && legacyCapacity.isAtOrOverCap && (
              <div
                data-testid="pulse-detail-history-cap-reached"
                className="px-4 sm:px-5 py-2.5 border-b border-rose-500/30 bg-rose-500/10 text-[11px] text-rose-900 dark:text-rose-200 flex items-start gap-2 shrink-0"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {t(
                    `50/50 history entries reached. New entries are paused so older history is never silently dropped.`,
                    `50/50 historikposter uppnådda. Nya poster pausas så att äldre historik aldrig kastas bort i tysthet.`
                  )}
                </span>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3 min-h-[180px]">
              {subcollectionMode ? (
                historyReadDenied ? (
                  <div
                    data-testid="pulse-detail-history-denied"
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-900 dark:text-rose-200"
                  >
                    {t(
                      'Access denied: you do not have permission to read event history for this card.',
                      'Åtkomst nekad: du saknar behörighet att läsa händelsehistoriken för detta kort.'
                    )}
                  </div>
                ) : loadingHistory ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-4 text-center text-xs text-[var(--muted)]">
                    {t('Loading event history...', 'Laddar händelsehistorik...')}
                  </div>
                ) : subcollectionEvents.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-4 text-center text-xs text-[var(--muted)]">
                    {t(
                      'No stand-up notes or log entries yet for this card.',
                      'Inga anteckningar eller logghändelser för detta kort ännu.'
                    )}
                  </div>
                ) : (
                  <>
                    {historyHasMore && (
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={handleLoadOlderEvents}
                          disabled={loadingOlderHistory}
                          data-testid="pulse-detail-load-older"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-teal-600 dark:hover:border-teal-400 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${loadingOlderHistory ? 'animate-spin' : ''}`} />
                          <span>
                            {loadingOlderHistory
                              ? t('Loading older...', 'Laddar äldre...')
                              : t(
                                  `Load older events (${Math.max(0, (historyTotalCount ?? 0) - subcollectionEvents.length)} remaining)`,
                                  `Ladda äldre händelser (${Math.max(0, (historyTotalCount ?? 0) - subcollectionEvents.length)} kvar)`
                                )}
                          </span>
                        </button>
                      </div>
                    )}
                    {subcollectionEvents.map((ev) => {
                      const isSystem = ev.eventType !== 'comment';
                      const tsLabel = ev.legacyAt || ev.createdAtIso.slice(0, 16).replace('T', ' ');
                      return (
                        <div
                          key={ev.eventId}
                          data-testid={`pulse-detail-event-${ev.eventId}`}
                          className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 min-w-0 ${
                            isSystem
                              ? 'border-[var(--border)] bg-[var(--surface-subtle)]/55 text-[var(--muted)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                data-testid={`pulse-detail-event-type-${ev.eventId}`}
                                className="font-mono text-[10px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400 shrink-0"
                              >
                                {formatEventTypeLabel(ev.eventType)}
                              </span>
                              <span className="font-semibold text-[var(--ink)] truncate">
                                {ev.actorDisplayName}
                              </span>
                              {ev.actorRole !== 'legacy_recorded' && (
                                <span className="text-[10px] text-[var(--muted)] truncate">
                                  ({ev.actorRole})
                                </span>
                              )}
                            </div>
                            <span className="font-mono tabular-nums shrink-0">{tsLabel}</span>
                          </div>
                          <p className="leading-relaxed break-words text-[var(--ink)]">{ev.text}</p>
                          {(ev.source === 'legacy_migrated' || ev.source === 'legacy_live') && (
                            <div className="text-[10px] text-[var(--muted)]">
                              {ev.source === 'legacy_migrated'
                                ? t('Migrated historical entry', 'Migrerad historikpost')
                                : t('Legacy entry', 'Äldre loggpost')}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </>
                )
              ) : card.comments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-4 text-center text-xs text-[var(--muted)]">
                  {t(
                    'No stand-up notes or log entries yet for this card.',
                    'Inga anteckningar eller logghändelser för detta kort ännu.'
                  )}
                </div>
              ) : (
                (() => {
                  const totalLegacy = card.comments.length;
                  const startIndex = Math.max(0, totalLegacy - legacyVisibleCount);
                  const visibleLegacy = card.comments.slice(startIndex);
                  return (
                    <>
                      {startIndex > 0 && (
                        <div className="flex justify-center">
                          <button
                            type="button"
                            onClick={handleLoadOlderEvents}
                            data-testid="pulse-detail-load-older"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-teal-600 dark:hover:border-teal-400 transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>
                              {t(
                                `Load older entries (${startIndex} remaining)`,
                                `Ladda äldre poster (${startIndex} kvar)`
                              )}
                            </span>
                          </button>
                        </div>
                      )}
                      {visibleLegacy.map((cm, offset) => {
                        const idx = startIndex + offset;
                        const isEvent = isSystemEventComment(cm.text);
                        return (
                          <div
                            key={`${cm.at}-${idx}`}
                            data-testid={`pulse-detail-comment-${idx}`}
                            className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 min-w-0 ${
                              isEvent
                                ? 'border-[var(--border)] bg-[var(--surface-subtle)]/55 text-[var(--muted)]'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                              <span className="font-semibold text-[var(--ink)] truncate">{cm.by}</span>
                              <span className="font-mono tabular-nums shrink-0">{cm.at}</span>
                            </div>
                            <p className="leading-relaxed break-words text-[var(--ink)]">{cm.text}</p>
                          </div>
                        );
                      })}
                    </>
                  );
                })()
              )}
              <div ref={commentEndRef} />
            </div>

            {/* Anchored Chat Input (exact same addPulseCardComment / subcollection append handler) */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-[var(--border)] bg-[var(--surface)] shrink-0 space-y-2">
              {commentError && (
                <div
                  role="alert"
                  data-testid="pulse-detail-comment-error"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-900 dark:text-rose-200"
                >
                  {commentError}
                </div>
              )}
              {readOnly ? (
                <p
                  data-testid="pulse-detail-chat-readonly"
                  className="text-xs text-[var(--muted)] text-center py-1"
                >
                  {t(
                    'Read-only Auditor mode — notes cannot be posted.',
                    'Skrivskyddat revisorsläge — anteckningar kan inte skickas.'
                  )}
                </p>
              ) : (
                <form onSubmit={handleSubmitComment} className="flex items-center gap-2 min-w-0">
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => {
                      setCommentText(e.target.value);
                      if (commentError) setCommentError(null);
                      pendingCommentIdemKeyRef.current = null;
                    }}
                    data-testid="pulse-detail-comment-input"
                    aria-label={t('Write a card note', 'Skriv en kortanteckning')}
                    placeholder={t(
                      'Add stand-up note for this card...',
                      'Skriv en anteckning för detta kort...'
                    )}
                    className="flex-1 min-w-0 min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                  />
                  <button
                    type="submit"
                    disabled={postingComment || !commentText.trim()}
                    data-testid="pulse-detail-comment-submit"
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{t('Post', 'Skicka')}</span>
                  </button>
                </form>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

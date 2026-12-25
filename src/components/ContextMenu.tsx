import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
// 글래스 UI 판 (src/glass/ 겹침층): 토스트 = GlassToaster, 입력·확인 = GlassDialog, 우클릭 메뉴 = 누른 자리에서 유리가 자라나는 GlassMenu
import { GlassInput } from '../components/liquid-glass/glass-input';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../components/liquid-glass/glass-dialog';
import { GlassToaster, toast } from '../components/liquid-glass/glass-toast';
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuSeparator,
  GlassMenuSub,
  GlassMenuSubContent,
  GlassMenuSubTrigger,
  GlassMenuTrigger,
} from '../components/liquid-glass/glass-menu';
import {
  Check,
  ChevronRight,
  X,
  AlertTriangle,
  CheckCircle2,
  Info,
  Maximize2,
  Copy,
  Link2,
  FileText,
  Download,
  ExternalLink,
  Layers,
} from 'lucide-react';
import {
  MediaViewerModal,
  copyImageToClipboard,
  downloadMediaItem,
  getAbsoluteMediaUrl,
  getMediaSrc,
  openMediaInNewTab,
  type MediaPreviewItem,
} from './MediaViewer';

export type ContextMenuItem =
  | {
      type?: 'item';
      id?: string;
      label: string;
      icon?: React.ComponentType<{ className?: string }>;
      shortcut?: string;
      badge?: string;
      danger?: boolean;
      disabled?: boolean;
      checked?: boolean;
      onSelect?: () => void;
      children?: ContextMenuItem[];
    }
  | { type: 'separator' }
  | { type: 'header'; label: string };

export interface OpenContextMenuOptions {
  title?: string;
  subtitle?: string;
  items: ContextMenuItem[];
  x?: number;
  y?: number;
}

export interface AskInputOptions {
  title: string;
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmText?: string;
  /** Multi-line textarea (Ctrl/Cmd+Enter submits). */
  multiline?: boolean;
}

export interface AskConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
}

export type ToastVariant = 'info' | 'success' | 'error';

export interface OpenMediaContextOptions {
  extraItems?: ContextMenuItem[];
  onOpenInCanvas?: (code: string, lang: string, title?: string) => void;
  inViewer?: boolean;
}

interface ContextMenuApi {
  openContextMenu: (
    e: React.MouseEvent | MouseEvent,
    options: OpenContextMenuOptions
  ) => void;
  openContextMenuAt: (options: OpenContextMenuOptions) => void;
  closeContextMenu: () => void;
  showToast: (message: string, variant?: ToastVariant) => void;
  copyText: (text: string, label?: string) => Promise<boolean>;
  copyImage: (src: string) => Promise<boolean>;
  openMediaViewer: (
    item: MediaPreviewItem,
    opts?: { onOpenInCanvas?: (code: string, lang: string, title?: string) => void }
  ) => void;
  closeMediaViewer: () => void;
  openMediaContextMenu: (
    posOrEvent: React.MouseEvent | { x: number; y: number },
    item: MediaPreviewItem,
    opts?: OpenMediaContextOptions
  ) => void;
  askInput: (opts: AskInputOptions) => Promise<string | null>;
  askConfirm: (opts: AskConfirmOptions) => Promise<boolean>;
}

const ContextMenuContext = createContext<ContextMenuApi | null>(null);

export function useContextMenu(): ContextMenuApi {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    throw new Error('useContextMenu must be used inside ContextMenuProvider');
  }
  return ctx;
}

export async function safeCopyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '-9999px';
    ta.setAttribute('readonly', '');
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function safeReadClipboard(): Promise<string> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      return await navigator.clipboard.readText();
    }
  } catch {}
  return '';
}

interface MenuState {
  /** 열 때마다 하나씩 (새 자리에서 새 메뉴가 자라게) */
  seq?: number;
  open: boolean;
  x: number;
  y: number;
  title?: string;
  subtitle?: string;
  items: ContextMenuItem[];
}

function isActionable(item: ContextMenuItem): item is Extract<ContextMenuItem, { type?: 'item' }> {
  return item.type !== 'separator' && item.type !== 'header' && !item.disabled;
}

function cleanItems(raw: ContextMenuItem[]): ContextMenuItem[] {
  const out: ContextMenuItem[] = [];
  for (const item of raw) {
    if (item.type === 'separator') {
      if (out.length === 0 || out[out.length - 1].type === 'separator' || out[out.length - 1].type === 'header') {
        continue;
      }
      out.push(item);
    } else {
      out.push(item);
    }
  }
  while (out.length > 0 && out[out.length - 1].type === 'separator') {
    out.pop();
  }
  return out;
}

export const ContextMenuProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [menu, setMenu] = useState<MenuState>({ open: false, x: 0, y: 0, items: [] });
  const [viewerState, setViewerState] = useState<{
    item: MediaPreviewItem;
    onOpenInCanvas?: (code: string, lang: string, title?: string) => void;
  } | null>(null);
  // 닫힐 때도 내용이 남아 있어야 유리판이 내려가는 움직임이 보임 → 지우지 않고 open 만 끔
  const [inputDialog, setInputDialog] = useState<{
    opts: AskInputOptions;
    value: string;
    resolve: (val: string | null) => void;
    open: boolean;
  } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    opts: AskConfirmOptions;
    resolve: (ok: boolean) => void;
    open: boolean;
  } | null>(null);
  const menuSeq = useRef(0);
  // After the menu closes and its glass has shrunk back, unmount it: otherwise the 12 px bubble it grows
  // from stays on screen as a small dot where the long-press / right-click was (mobile QA 2026-12-12)
  const [menuMounted, setMenuMounted] = useState(false);
  useEffect(() => {
    if (menu.open) {
      setMenuMounted(true);
      return;
    }
    const t = window.setTimeout(() => setMenuMounted(false), 450);
    return () => window.clearTimeout(t);
  }, [menu.open, menu.seq]);

  const showToast = useCallback((message: string, variant: ToastVariant = 'info') => {
    if (variant === 'success') toast.success(message, { duration: 3200 });
    else if (variant === 'error') toast.error(message, { duration: 5000 });
    else toast.info(message, { duration: 3200 });
  }, []);

  const copyText = useCallback(
    async (text: string, label = '클립보드에 복사되었습니다.') => {
      const ok = await safeCopyText(text);
      if (ok) showToast(label, 'success');
      else showToast('복사에 실패했습니다. 브라우저 권한을 확인하세요.', 'error');
      return ok;
    },
    [showToast]
  );

  const copyImage = useCallback(
    async (src: string) => {
      const res = await copyImageToClipboard(src, safeCopyText);
      if (res === 'image') {
        showToast('이미지를 클립보드에 복사했습니다.', 'success');
        return true;
      }
      if (res === 'url') {
        showToast('보안 컨텍스트가 아니어서 이미지 URL을 대신 복사했습니다.', 'info');
        return true;
      }
      showToast('이미지 복사에 실패했습니다. 다운로드를 이용하세요.', 'error');
      return false;
    },
    [showToast]
  );

  const closeMediaViewer = useCallback(() => {
    setViewerState(null);
  }, []);

  const openMediaViewer = useCallback(
    (
      item: MediaPreviewItem,
      opts?: { onOpenInCanvas?: (code: string, lang: string, title?: string) => void }
    ) => {
      setMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
      setViewerState({ item, onOpenInCanvas: opts?.onOpenInCanvas });
    },
    []
  );

  const closeContextMenu = useCallback(() => {
    setMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
  }, []);

  const openContextMenuAt = useCallback((options: OpenContextMenuOptions) => {
    const cleaned = cleanItems(options.items);
    if (cleaned.length === 0) return;
    setMenu({
      seq: ++menuSeq.current,
      open: true,
      x: options.x ?? Math.round(window.innerWidth / 2),
      y: options.y ?? Math.round(window.innerHeight / 2),
      title: options.title,
      subtitle: options.subtitle,
      items: cleaned,
    });
  }, []);

  const openContextMenu = useCallback(
    (e: React.MouseEvent | MouseEvent, options: OpenContextMenuOptions) => {
      // Allow Shift + Right-Click to fall back to the native browser context menu
      if (e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      openContextMenuAt({
        ...options,
        x: options.x ?? e.clientX,
        y: options.y ?? e.clientY,
      });
    },
    [openContextMenuAt]
  );

  const openMediaContextMenu = useCallback(
    (
      posOrEvent: React.MouseEvent | { x: number; y: number },
      item: MediaPreviewItem,
      opts?: OpenMediaContextOptions
    ) => {
      const src = getMediaSrc(item);
      const isMouseEvt = 'preventDefault' in posOrEvent && typeof posOrEvent.preventDefault === 'function';
      if (isMouseEvt) {
        if ((posOrEvent as React.MouseEvent).shiftKey) return;
        (posOrEvent as React.MouseEvent).preventDefault();
        (posOrEvent as React.MouseEvent).stopPropagation();
      }
      const x = isMouseEvt ? (posOrEvent as React.MouseEvent).clientX : (posOrEvent as { x: number; y: number }).x;
      const y = isMouseEvt ? (posOrEvent as React.MouseEvent).clientY : (posOrEvent as { x: number; y: number }).y;

      const items: ContextMenuItem[] = [];
      if (!opts?.inViewer) {
        items.push({
          label: '크게 보기 (전체 화면)',
          icon: Maximize2,
          onSelect: () => openMediaViewer(item, { onOpenInCanvas: opts?.onOpenInCanvas }),
        });
        items.push({ type: 'separator' });
      }

      if (item.kind === 'image' && src) {
        items.push({
          label: '이미지 복사',
          icon: Copy,
          onSelect: () => {
            void copyImage(src);
          },
        });
        if (!src.startsWith('data:')) {
          items.push({
            label: '이미지 URL 복사',
            icon: Link2,
            onSelect: () => {
              void copyText(getAbsoluteMediaUrl(src), '이미지 URL을 복사했습니다.');
            },
          });
        }
      }

      if (item.text) {
        items.push({
          label: item.kind === 'audio' ? '받아쓰기 텍스트 복사' : '내용 전체 복사',
          icon: Copy,
          onSelect: () => {
            void copyText(item.text || '', '내용을 클립보드에 복사했습니다.');
          },
        });
      }

      if (src && item.kind !== 'image' && !src.startsWith('data:')) {
        items.push({
          label: '파일 URL 복사',
          icon: Link2,
          onSelect: () => {
            void copyText(getAbsoluteMediaUrl(src), '파일 URL을 복사했습니다.');
          },
        });
      }

      items.push({
        label: '파일명 복사',
        icon: FileText,
        onSelect: () => {
          void copyText(item.name, '파일명을 복사했습니다.');
        },
      });

      if (src || item.text !== undefined) {
        items.push({ type: 'separator' });
        items.push({
          label: '다운로드',
          icon: Download,
          onSelect: () => {
            downloadMediaItem(item)
              .then(() => showToast('다운로드를 시작했습니다.', 'success'))
              .catch((err: any) => showToast(err?.message || '다운로드에 실패했습니다.', 'error'));
          },
        });
        items.push({
          label: '새 탭에서 열기',
          icon: ExternalLink,
          onSelect: () => {
            if (!openMediaInNewTab(item)) {
              showToast('새 탭에서 열 수 없는 파일입니다.', 'error');
            }
          },
        });
      }

      if (opts?.onOpenInCanvas && item.text) {
        items.push({
          label: 'Canvas 분할 뷰에서 열기',
          icon: Layers,
          onSelect: () => {
            closeMediaViewer();
            opts.onOpenInCanvas!(
              item.text || '',
              item.language || (item.kind === 'document' ? 'markdown' : 'plaintext'),
              item.name
            );
          },
        });
      }

      if (opts?.extraItems && opts.extraItems.length > 0) {
        items.push({ type: 'separator' });
        items.push(...opts.extraItems);
      }

      const subtitleParts = [item.kind.toUpperCase()];
      if (item.mimeType) subtitleParts.push(item.mimeType);
      openContextMenuAt({
        x,
        y,
        title: item.name,
        subtitle: subtitleParts.join(' · '),
        items,
      });
    },
    [closeMediaViewer, copyImage, copyText, openContextMenuAt, openMediaViewer, showToast]
  );

  const askInput = useCallback((opts: AskInputOptions) => {
    return new Promise<string | null>((resolve) => {
      setInputDialog({ opts, value: opts.defaultValue ?? '', resolve, open: true });
    });
  }, []);

  const askConfirm = useCallback((opts: AskConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmDialog({ opts, resolve, open: true });
    });
  }, []);

  return (
    <ContextMenuContext.Provider
      value={{
        openContextMenu,
        openContextMenuAt,
        closeContextMenu,
        showToast,
        copyText,
        copyImage,
        openMediaViewer,
        closeMediaViewer,
        openMediaContextMenu,
        askInput,
        askConfirm,
      }}
    >
      {children}

      {viewerState &&
        createPortal(
          <MediaViewerModal
            item={viewerState.item}
            onClose={closeMediaViewer}
            onCopyText={copyText}
            onCopyImage={copyImage}
            onOpenInCanvas={viewerState.onOpenInCanvas}
            onShowToast={showToast}
            onOpenContextMenu={(pos, evt) =>
              openMediaContextMenu(evt || pos, viewerState.item, {
                onOpenInCanvas: viewerState.onOpenInCanvas,
                inViewer: true,
              })
            }
          />,
          document.body
        )}

      {menu.seq != null && (menu.open || menuMounted) && (
        <GlassContextMenu key={menu.seq} menu={menu} onClose={closeContextMenu} />
      )}

      {/* 입력 창: 유리판이 떠오름 */}
      {inputDialog && (
        <GlassDialog
          open={inputDialog.open}
          onOpenChange={(o) => {
            if (!o && inputDialog.open) {
              inputDialog.resolve(null);
              setInputDialog((p) => (p ? { ...p, open: false } : p));
            }
          }}
        >
          <GlassDialogContent className="w-[min(30rem,calc(100%-2rem))]">
            <GlassDialogTitle>{inputDialog.opts.title}</GlassDialogTitle>
            {inputDialog.opts.label && <GlassDialogDescription>{inputDialog.opts.label}</GlassDialogDescription>}
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                const val = inputDialog.value.trim();
                if (!val) return;
                inputDialog.resolve(val);
                setInputDialog((p) => (p ? { ...p, open: false } : p));
              }}
            >
              {inputDialog.opts.multiline ? (
                <textarea
                  autoFocus
                  rows={6}
                  value={inputDialog.value}
                  onChange={(e) => setInputDialog((prev) => (prev ? { ...prev, value: e.target.value } : null))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
                    }
                  }}
                  placeholder={inputDialog.opts.placeholder}
                  className="-mx-1 w-[calc(100%+0.5rem)] rounded-3xl bg-current/8 px-4 py-3 text-sm outline-none resize-y min-h-[120px] placeholder:opacity-50 focus-visible:outline-2 focus-visible:outline-[#3291FF]"
                />
              ) : (
                <GlassInput
                  autoFocus
                  size="lg"
                  value={inputDialog.value}
                  onValueChange={(v: string) => setInputDialog((prev) => (prev ? { ...prev, value: v } : null))}
                  placeholder={inputDialog.opts.placeholder}
                  clearLabel="지우기"
                  className="w-full"
                />
              )}
              <GlassDialogFooter>
                <GlassDialogClose>취소</GlassDialogClose>
                <GlassDialogClose
                  variant="solid"
                  disabled={!inputDialog.value.trim()}
                  onClick={() => {
                    const val = inputDialog.value.trim();
                    if (!val) return;
                    inputDialog.resolve(val);
                    setInputDialog((p) => (p ? { ...p, open: false } : p));
                  }}
                >
                  {inputDialog.opts.confirmText || '확인'}
                </GlassDialogClose>
              </GlassDialogFooter>
            </form>
          </GlassDialogContent>
        </GlassDialog>
      )}

      {/* 확인 창 (되돌릴 수 없는 일 앞에서) */}
      {confirmDialog && (
        <GlassDialog
          alert
          open={confirmDialog.open}
          onOpenChange={(o) => {
            if (!o && confirmDialog.open) {
              confirmDialog.resolve(false);
              setConfirmDialog((p) => (p ? { ...p, open: false } : p));
            }
          }}
        >
          <GlassDialogContent>
            <GlassDialogTitle className="flex items-center gap-2">
              {confirmDialog.opts.danger && <AlertTriangle className="w-4 h-4 text-rose-400" />}
              {confirmDialog.opts.title}
            </GlassDialogTitle>
            <GlassDialogDescription className="whitespace-pre-wrap">{confirmDialog.opts.message}</GlassDialogDescription>
            <GlassDialogFooter>
              <GlassDialogClose>취소</GlassDialogClose>
              <GlassDialogClose
                variant={confirmDialog.opts.danger ? 'destructive' : 'solid'}
                onClick={() => {
                  if (!confirmDialog.open) return;
                  confirmDialog.resolve(true);
                  setConfirmDialog((p) => (p ? { ...p, open: false } : p));
                }}
              >
                {confirmDialog.opts.confirmText || '확인'}
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>
      )}

      {/* 알림: 페이지가 그 자리로 기울고 토스트가 솟아오름 */}
      <GlassToaster side="bottom" align="end" aria-label="알림" title="알림" labels={{ less: '접기', clear: '모두 지우기' }} />
    </ContextMenuContext.Provider>
  );
};

/** 우클릭 메뉴: 누른 자리의 작은 유리 방울이 메뉴로 자라남 (GlassMenu, 닫힐 땐 같은 길로 되돌아감) */
const GlassContextMenu: React.FC<{ menu: MenuState; onClose: () => void }> = ({ menu, onClose }) => {
  const renderItems = (items: ContextMenuItem[]): React.ReactNode[] =>
    items.map((item, idx) => {
      if (item.type === 'separator') return <GlassMenuSeparator key={`sep-${idx}`} />;
      if (item.type === 'header')
        return (
          <div key={`hdr-${idx}`} className="px-3 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider opacity-55 select-none">
            {item.label}
          </div>
        );
      const Icon = item.icon;
      const body = (
        <>
          {Icon ? <Icon className={`w-4 h-4 shrink-0 ${item.danger ? '' : 'opacity-70'}`} /> : <span className="w-4 h-4 shrink-0" />}
          <span className="flex-1 truncate">{item.label}</span>
          {item.badge && <span className="px-1.5 py-0.5 rounded-md bg-current/10 text-[10px] font-mono opacity-80">{item.badge}</span>}
          {item.shortcut && <span className="text-[10.5px] font-mono opacity-45 shrink-0">{item.shortcut}</span>}
          {item.checked && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
        </>
      );
      if (item.children?.length) {
        return (
          <GlassMenuSub key={item.id || `sub-${idx}`}>
            <GlassMenuSubTrigger disabled={item.disabled}>
              {body}
              <ChevronRight className="w-4 h-4 opacity-50 shrink-0" />
            </GlassMenuSubTrigger>
            <GlassMenuSubContent>{renderItems(cleanItems(item.children))}</GlassMenuSubContent>
          </GlassMenuSub>
        );
      }
      return (
        <GlassMenuItem
          key={item.id || `item-${idx}`}
          destructive={item.danger}
          disabled={item.disabled}
          onSelect={() => item.onSelect?.()}
        >
          {body}
        </GlassMenuItem>
      );
    });

  return (
    <GlassMenu
      open={menu.open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      {/* 누른 자리의 유리 방울 (메뉴가 여기서 자라남) */}
      <GlassMenuTrigger
        aria-label={menu.title || '메뉴'}
        tabIndex={-1}
        style={{ position: 'fixed', left: menu.x - 6, top: menu.y - 6, zIndex: 115 }}
        className="!h-3 !w-3 !min-w-0 !px-0 pointer-events-none"
      />
      <GlassMenuContent side="bottom" align="start" sideOffset={6} className="w-[264px] max-w-[92vw]">
        {(menu.title || menu.subtitle) && (
          <div className="px-3 pt-1.5 pb-2 select-none">
            {menu.title && <div className="text-[12px] font-semibold truncate">{menu.title}</div>}
            {menu.subtitle && <div className="text-[10.5px] font-mono opacity-55 truncate mt-0.5">{menu.subtitle}</div>}
          </div>
        )}
        <div className="max-h-[70vh] overflow-y-auto">{renderItems(menu.items)}</div>
      </GlassMenuContent>
    </GlassMenu>
  );
};

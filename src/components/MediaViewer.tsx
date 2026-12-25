// 글래스 UI 판 (src/glass/ 겹침층): 전체 화면 뷰어는 구조 그대로, 위 도구줄이 미디어 위에 떠 있고 버튼은 맑은 유리
// (확대·축소 = 한 몸의 GlassButtonGroup, 나머지 = GlassButton). 내보내는 도우미 함수들은 원본과 한 글자도 다르지 않음.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import hljs from 'highlight.js';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Copy,
  Check,
  Download,
  ExternalLink,
  FileText,
  FileCode2,
  Film,
  Mic,
  Image as ImageIcon,
  Paperclip,
  WrapText,
  Layers,
  Eye,
  File as FileIcon,
} from 'lucide-react';
import type { Attachment } from '../types';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from './liquid-glass/glass-button-group';

export type MediaPreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'code' | 'file';

export interface MediaPreviewItem {
  kind: MediaPreviewKind;
  name: string;
  url?: string;
  dataUrl?: string;
  mimeType?: string;
  size?: number;
  text?: string;
  prompt?: string;
  language?: string;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function detectLanguageFromFilename(name: string): string {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    py: 'python',
    json: 'json',
    md: 'markdown',
    markdown: 'markdown',
    html: 'html',
    htm: 'html',
    svg: 'xml',
    xml: 'xml',
    css: 'css',
    scss: 'scss',
    sql: 'sql',
    sh: 'bash',
    bash: 'bash',
    ps1: 'powershell',
    bat: 'dos',
    cmd: 'dos',
    yaml: 'yaml',
    yml: 'yaml',
    toml: 'ini',
    ini: 'ini',
    rs: 'rust',
    go: 'go',
    java: 'java',
    kt: 'kotlin',
    cs: 'csharp',
    cpp: 'cpp',
    cc: 'cpp',
    hpp: 'cpp',
    c: 'c',
    h: 'c',
    php: 'php',
    rb: 'ruby',
    swift: 'swift',
    lua: 'lua',
    csv: 'plaintext',
    tsv: 'plaintext',
    txt: 'plaintext',
    log: 'plaintext',
  };
  return map[ext] || 'plaintext';
}

export function getMediaSrc(item: MediaPreviewItem): string | undefined {
  return item.dataUrl || item.url;
}

export function getAbsoluteMediaUrl(src: string): string {
  if (!src) return '';
  if (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:') || src.startsWith('blob:')) {
    return src;
  }
  return `${window.location.origin}${src.startsWith('/') ? '' : '/'}${src}`;
}

export function extractFilenameFromUrl(url: string, fallback = 'media'): string {
  try {
    const clean = url.split('?')[0].split('#')[0];
    const seg = clean.split('/').filter(Boolean).pop();
    if (seg && seg.length <= 120) return decodeURIComponent(seg);
  } catch {}
  return fallback;
}

export function attachmentToMediaItem(att: Attachment): MediaPreviewItem {
  const mime = (att.mimeType || '').toLowerCase();
  const lowerName = (att.name || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || lowerName.endsWith('.pdf');
  const kind: MediaPreviewKind = isPdf ? 'pdf' : att.kind;

  return {
    kind,
    name: att.name || 'attachment',
    url: att.url,
    dataUrl: att.dataUrl,
    mimeType: att.mimeType,
    size: att.size,
    text: att.extractedText,
    language: kind === 'code' ? detectLanguageFromFilename(att.name || '') : undefined,
  };
}

function loadHtmlImage(src: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러올 수 없습니다.'));
    img.src = src;
  });
}

async function imageSrcToPngBlob(src: string): Promise<Blob> {
  let blobUrlToRevoke: string | null = null;
  let loadSrc = src;

  try {
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      try {
        const res = await fetch(src, { mode: 'cors' });
        if (res.ok) {
          const fetchedBlob = await res.blob();
          if (fetchedBlob.type === 'image/png') return fetchedBlob;
          blobUrlToRevoke = URL.createObjectURL(fetchedBlob);
          loadSrc = blobUrlToRevoke;
        }
      } catch {
        // Fall through to HTMLImageElement load
      }
    }

    const isSameOriginOrLocal =
      loadSrc.startsWith('data:') ||
      loadSrc.startsWith('blob:') ||
      loadSrc.startsWith('/') ||
      loadSrc.startsWith(window.location.origin);

    const img = await loadHtmlImage(loadSrc, isSameOriginOrLocal ? undefined : 'anonymous');
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error('이미지 크기를 읽을 수 없습니다.');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 컨텍스트를 생성할 수 없습니다.');
    ctx.drawImage(img, 0, 0);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG 인코딩에 실패했습니다.'));
      }, 'image/png');
    });
  } finally {
    if (blobUrlToRevoke) URL.revokeObjectURL(blobUrlToRevoke);
  }
}

export async function copyImageToClipboard(
  src: string,
  fallbackCopyText: (text: string) => Promise<boolean>
): Promise<'image' | 'url' | 'failed'> {
  if (!src) return 'failed';

  const canWriteBinary =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.clipboard?.write) &&
    typeof ClipboardItem !== 'undefined' &&
    window.isSecureContext;

  if (canWriteBinary) {
    try {
      const pngBlob = await imageSrcToPngBlob(src);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      return 'image';
    } catch {
      // Fall back to URL copy when clipboard write fails
    }
  }

  if (!src.startsWith('data:')) {
    const ok = await fallbackCopyText(getAbsoluteMediaUrl(src));
    if (ok) return 'url';
  }
  return 'failed';
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/data:([^;]+)/i);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const isBase64 = /;base64/i.test(header);
    if (isBase64) {
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(body)], { type: mime });
  } catch {
    return null;
  }
}

export async function downloadMediaItem(item: MediaPreviewItem): Promise<void> {
  const safeName = (item.name || 'download').replace(/[\\/:*?"<>|]+/g, '_');
  const src = getMediaSrc(item);

  if (src) {
    if (src.startsWith('data:')) {
      const blob = dataUrlToBlob(src);
      if (blob) {
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
        return;
      }
    }
    const a = document.createElement('a');
    a.href = src;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  if (item.text !== undefined) {
    const blob = new Blob([item.text], { type: item.mimeType || 'text/plain;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = safeName.includes('.') ? safeName : `${safeName}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
    return;
  }

  throw new Error('다운로드할 파일 데이터가 없습니다.');
}

export function openMediaInNewTab(item: MediaPreviewItem): boolean {
  const src = getMediaSrc(item);
  if (src) {
    if (src.startsWith('data:')) {
      const blob = dataUrlToBlob(src);
      if (!blob) return false;
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      return true;
    }
    window.open(src, '_blank', 'noopener,noreferrer');
    return true;
  }
  if (item.text !== undefined) {
    const blob = new Blob([item.text], { type: 'text/plain;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    return true;
  }
  return false;
}

/**
 * Reusable interactive wrapper for ANY media or file attachment:
 * - Desktop Left-Click / Mobile Tap -> onOpen()
 * - Desktop Right-Click / Mobile Long-Press (~460ms) -> onContextAction()
 * Cancels long-press cleanly when scrolling (>10px), triggers haptic feedback,
 * and suppresses synthetic clicks after long-press so the viewer doesn't open by mistake.
 */
export interface MediaInteractiveWrapperProps {
  onOpen: () => void;
  onContextAction: (pos: { x: number; y: number }, event?: React.MouseEvent) => void;
  className?: string;
  title?: string;
  longPressMs?: number;
  children: React.ReactNode;
}

export const MediaInteractiveWrapper: React.FC<MediaInteractiveWrapperProps> = ({
  onOpen,
  onContextAction,
  className = '',
  title,
  longPressMs = 460,
  children,
}) => {
  const stateRef = useRef<{
    timer: number | null;
    startX: number;
    startY: number;
    longPressed: boolean;
    longPressedAt: number;
  }>({
    timer: null,
    startX: 0,
    startY: 0,
    longPressed: false,
    longPressedAt: 0,
  });

  const clearTimer = () => {
    if (stateRef.current.timer !== null) {
      window.clearTimeout(stateRef.current.timer);
      stateRef.current.timer = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const isExcludedTarget = (target: EventTarget | null) => {
    return target instanceof Element && Boolean(target.closest('[data-no-media-trigger="true"]'));
  };

  return (
    <div
      title={title}
      className={`media-touch-target ${className}`}
      onClick={(e) => {
        if (isExcludedTarget(e.target)) return;
        if (stateRef.current.longPressed || Date.now() - stateRef.current.longPressedAt < 550) {
          stateRef.current.longPressed = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        onOpen();
      }}
      onContextMenu={(e) => {
        if (e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - stateRef.current.longPressedAt < 650) {
          // Already opened via touch long-press handler
          return;
        }
        clearTimer();
        onContextAction({ x: e.clientX, y: e.clientY }, e);
      }}
      onTouchStart={(e) => {
        if (e.touches.length !== 1) {
          clearTimer();
          return;
        }
        if (isExcludedTarget(e.target)) return;
        const touch = e.touches[0];
        stateRef.current.startX = touch.clientX;
        stateRef.current.startY = touch.clientY;
        stateRef.current.longPressed = false;
        clearTimer();
        stateRef.current.timer = window.setTimeout(() => {
          stateRef.current.timer = null;
          stateRef.current.longPressed = true;
          stateRef.current.longPressedAt = Date.now();
          try {
            navigator.vibrate?.(15);
          } catch {}
          onContextAction({ x: stateRef.current.startX, y: stateRef.current.startY });
        }, longPressMs);
      }}
      onTouchMove={(e) => {
        if (stateRef.current.timer === null || e.touches.length === 0) return;
        const touch = e.touches[0];
        const dist = Math.hypot(
          touch.clientX - stateRef.current.startX,
          touch.clientY - stateRef.current.startY
        );
        if (dist > 10) {
          clearTimer();
        }
      }}
      onTouchEnd={(e) => {
        clearTimer();
        if (stateRef.current.longPressed) {
          stateRef.current.longPressedAt = Date.now();
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onTouchCancel={() => {
        clearTimer();
      }}
    >
      {children}
    </div>
  );
};

interface MediaViewerModalProps {
  item: MediaPreviewItem;
  onClose: () => void;
  onCopyText: (text: string, label?: string) => Promise<boolean>;
  onCopyImage: (src: string) => Promise<boolean>;
  onOpenContextMenu: (pos: { x: number; y: number }, event?: React.MouseEvent) => void;
  onOpenInCanvas?: (code: string, lang: string, title?: string) => void;
  onShowToast: (message: string, variant?: 'info' | 'success' | 'error') => void;
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({
  item,
  onClose,
  onCopyText,
  onCopyImage,
  onOpenContextMenu,
  onOpenInCanvas,
  onShowToast,
}) => {
  const [zoom, setZoom] = useState(1);
  const [wrapText, setWrapText] = useState(true);
  const [copiedFlash, setCopiedFlash] = useState(false);
  const [pdfMode, setPdfMode] = useState<'embed' | 'text'>(
    item.kind === 'pdf' && !getMediaSrc(item) && item.text ? 'text' : 'embed'
  );
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const imgLongPressRef = useRef<{ timer: number | null; x: number; y: number; firedAt: number }>({
    timer: null,
    x: 0,
    y: 0,
    firedAt: 0,
  });

  const src = getMediaSrc(item);
  const sizeLabel = formatFileSize(item.size);
  const lang = item.language || detectLanguageFromFilename(item.name);

  // Convert base64 PDF dataUrl into a Blob URL for reliable iframe preview across browsers
  useEffect(() => {
    if (item.kind !== 'pdf' || !src) {
      setPdfBlobUrl(null);
      return;
    }
    if (src.startsWith('data:')) {
      const blob = dataUrlToBlob(src);
      if (blob) {
        const url = URL.createObjectURL(blob);
        setPdfBlobUrl(url);
        return () => URL.revokeObjectURL(url);
      }
    }
    setPdfBlobUrl(src);
  }, [item.kind, src]);

  // Reset zoom when switching previewed item
  useEffect(() => {
    setZoom(1);
    setPdfMode(item.kind === 'pdf' && !getMediaSrc(item) && item.text ? 'text' : 'embed');
  }, [item]);

  // Keyboard shortcuts (Escape closes viewer if no context menu is active; +/-/0 zooms images)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[role="menu"]')) return;
        e.preventDefault();
        onClose();
        return;
      }
      if (item.kind === 'image') {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)));
        } else if (e.key === '-') {
          e.preventDefault();
          setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)));
        } else if (e.key === '0') {
          e.preventDefault();
          setZoom(1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item.kind, onClose]);

  const highlightedCode = useMemo(() => {
    if (item.kind !== 'code' || !item.text) return null;
    if (item.text.length > 80_000) return null; // Avoid expensive highlight on huge files
    try {
      if (lang && lang !== 'plaintext' && hljs.getLanguage(lang)) {
        return hljs.highlight(item.text, { language: lang }).value;
      }
    } catch {}
    return null;
  }, [item.kind, item.text, lang]);

  const lineCount = useMemo(() => {
    if (!item.text) return 0;
    return item.text.split(/\r?\n/).length;
  }, [item.text]);

  const flashCopied = () => {
    setCopiedFlash(true);
    window.setTimeout(() => setCopiedFlash(false), 1400);
  };

  const handlePrimaryCopy = async () => {
    if (item.kind === 'image' && src) {
      const ok = await onCopyImage(src);
      if (ok) flashCopied();
      return;
    }
    if (item.text) {
      const ok = await onCopyText(item.text, '내용을 클립보드에 복사했습니다.');
      if (ok) flashCopied();
      return;
    }
    if (src && !src.startsWith('data:')) {
      const ok = await onCopyText(getAbsoluteMediaUrl(src), '파일 URL을 복사했습니다.');
      if (ok) flashCopied();
      return;
    }
    const ok = await onCopyText(item.name, '파일명을 복사했습니다.');
    if (ok) flashCopied();
  };

  const handleDownload = async () => {
    try {
      await downloadMediaItem(item);
      onShowToast('다운로드를 시작했습니다.', 'success');
    } catch (err: any) {
      onShowToast(err?.message || '다운로드에 실패했습니다.', 'error');
    }
  };

  const KindIcon =
    item.kind === 'image'
      ? ImageIcon
      : item.kind === 'video'
      ? Film
      : item.kind === 'audio'
      ? Mic
      : item.kind === 'pdf' || item.kind === 'document'
      ? FileText
      : item.kind === 'code'
      ? FileCode2
      : FileIcon;

  const copyLabel =
    item.kind === 'image'
      ? '이미지 복사'
      : item.text
      ? '내용 복사'
      : src && !src.startsWith('data:')
      ? 'URL 복사'
      : '이름 복사';

  // 글래스 판: 위 도구줄이 미디어 위에 떠 있음 → 그 높이를 재서, 그림·영상 아닌 내용(문서·PDF·코드…)은 그만큼 내려 가리지 않게
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(52);
  useEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;
    const update = () => setToolbarHeight(el.offsetHeight);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /** 그림·영상은 도구줄 밑으로 지나가도 됨 (맑은 유리가 그걸 휘어 보임) */
  const mediaUnderToolbar = item.kind === 'image' || item.kind === 'video';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      data-media-viewer="open"
      className="fixed inset-0 z-[105] bg-black/92 backdrop-blur-md flex flex-col select-none"
      onClick={onClose}
      onContextMenu={(e) => {
        if (e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        onOpenContextMenu({ x: e.clientX, y: e.clientY }, e);
      }}
    >
      {/* Top Toolbar: 미디어 위에 떠 있는 줄, 버튼은 맑은 유리 (뒤의 그림·영상을 휘어 보임). 한 줄 32px(sm) */}
      <div
        ref={toolbarRef}
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 top-0 z-10 px-3 sm:px-4 py-2.5 bg-gradient-to-b from-black/75 via-black/45 to-black/0 flex items-center justify-between gap-2 flex-wrap"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-7 h-7 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
            <KindIcon className="w-4 h-4 text-indigo-300" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-slate-100 truncate">{item.name}</div>
            <div className="text-[10.5px] font-mono text-slate-400 flex items-center gap-1.5 flex-wrap">
              <span className="uppercase">{item.kind}</span>
              {sizeLabel && <span>· {sizeLabel}</span>}
              {item.text && <span>· {lineCount.toLocaleString()} lines</span>}
              {item.mimeType && <span className="hidden sm:inline">· {item.mimeType}</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
          {/* Image Zoom Controls: 한 몸의 유리 묶음 */}
          {item.kind === 'image' && (
            <GlassButtonGroup material="clear" size="sm" aria-label="확대·축소">
              <GlassButtonGroupItem
                aria-label="축소"
                title="축소 (-)"
                onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
                className="px-0"
              >
                <ZoomOut />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label={`화면에 맞추기 (지금 ${Math.round(zoom * 100)}%)`}
                title="화면에 맞추기 (0)"
                onClick={() => setZoom(1)}
                className="!min-w-[44px] !px-1.5 font-mono !text-[11px]"
              >
                {Math.round(zoom * 100)}%
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label="확대"
                title="확대 (+)"
                onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
                className="px-0"
              >
                <ZoomIn />
              </GlassButtonGroupItem>
              {zoom !== 1 && (
                <GlassButtonGroupItem
                  aria-label="원래 크기로 초기화"
                  title="원래 크기로 초기화"
                  onClick={() => setZoom(1)}
                  className="px-0"
                >
                  <RotateCcw />
                </GlassButtonGroupItem>
              )}
            </GlassButtonGroup>
          )}

          {/* PDF View Mode Switcher */}
          {item.kind === 'pdf' && src && item.text && (
            <GlassButton
              size="sm"
              onClick={() => setPdfMode((m) => (m === 'embed' ? 'text' : 'embed'))}
              title="PDF 원본 뷰어 / 추출된 텍스트 전환"
              icon={<Eye />}
              iconPosition="start"
            >
              {pdfMode === 'embed' ? '텍스트 보기' : 'PDF 보기'}
            </GlassButton>
          )}

          {/* Word Wrap Toggle for Code / Document */}
          {(item.kind === 'code' || item.kind === 'document' || (item.kind === 'pdf' && pdfMode === 'text')) && item.text && (
            <GlassButton
              size="sm"
              onClick={() => setWrapText((w) => !w)}
              aria-pressed={wrapText}
              aria-label="줄 바꿈 전환"
              title="줄 바꿈 전환"
              icon={<WrapText className={wrapText ? 'text-indigo-300' : undefined} />}
              iconPosition="start"
              className="max-sm:w-8 max-sm:!px-0"
            >
              <span className="hidden sm:inline">줄바꿈</span>
            </GlassButton>
          )}

          {/* Open in Canvas for text/code */}
          {onOpenInCanvas && item.text && (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-indigo-500 text-white max-sm:w-8 max-sm:!px-0"
              onClick={() => {
                onOpenInCanvas(item.text!, lang, item.name);
                onClose();
              }}
              aria-label="Canvas 분할 뷰에서 열기"
              title="Canvas 분할 뷰에서 열기"
              icon={<Layers />}
              iconPosition="start"
            >
              <span className="hidden sm:inline">Canvas</span>
            </GlassButton>
          )}

          {/* Primary Copy Action */}
          <GlassButton
            size="sm"
            onClick={handlePrimaryCopy}
            aria-label={copiedFlash ? '복사됨' : copyLabel}
            title={copyLabel}
            icon={copiedFlash ? <Check className="text-emerald-400" /> : <Copy />}
            iconPosition="start"
            className="max-xs:w-8 max-xs:!px-0"
          >
            <span className="hidden xs:inline sm:inline">{copiedFlash ? '복사됨' : copyLabel}</span>
          </GlassButton>

          {/* Download Action */}
          {(src || item.text !== undefined) && (
            <GlassButton
              size="sm"
              onClick={handleDownload}
              aria-label="다운로드"
              title="다운로드"
              icon={<Download />}
              iconPosition="start"
              className="max-sm:w-8 max-sm:!px-0"
            >
              <span className="hidden sm:inline">다운로드</span>
            </GlassButton>
          )}

          {/* Open in New Tab */}
          {(src || item.text !== undefined) && (
            <GlassButton
              size="sm"
              onClick={() => openMediaInNewTab(item)}
              aria-label="새 탭에서 열기"
              title="새 탭에서 열기"
              icon={<ExternalLink />}
              className="w-8 !px-0"
            />
          )}

          {/* Close Button */}
          <GlassButton
            size="sm"
            onClick={onClose}
            aria-label="뷰어 닫기"
            title="닫기 (ESC)"
            icon={<X />}
            className="w-8 !px-0"
          />
        </div>
      </div>

      {/* Main Content Body */}
      <div
        className="flex-1 min-h-0 overflow-auto p-3 sm:p-6 flex items-center justify-center"
        style={mediaUnderToolbar ? undefined : { paddingTop: toolbarHeight + 12 }}
      >
        {/* 1. IMAGE VIEWER */}
        {item.kind === 'image' && src && (
          <div
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => {
              if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
                if (e.ctrlKey) {
                  e.preventDefault();
                  setZoom((z) => {
                    const next = e.deltaY < 0 ? z + 0.2 : z - 0.2;
                    return Math.max(0.25, Math.min(4, +next.toFixed(2)));
                  });
                }
              }
            }}
            onDoubleClick={() => setZoom((z) => (z === 1 ? 2 : 1))}
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              const t = e.touches[0];
              imgLongPressRef.current.x = t.clientX;
              imgLongPressRef.current.y = t.clientY;
              if (imgLongPressRef.current.timer) window.clearTimeout(imgLongPressRef.current.timer);
              imgLongPressRef.current.timer = window.setTimeout(() => {
                imgLongPressRef.current.timer = null;
                imgLongPressRef.current.firedAt = Date.now();
                try {
                  navigator.vibrate?.(15);
                } catch {}
                onOpenContextMenu({ x: imgLongPressRef.current.x, y: imgLongPressRef.current.y });
              }, 460);
            }}
            onTouchMove={(e) => {
              if (!imgLongPressRef.current.timer || e.touches.length === 0) return;
              const t = e.touches[0];
              if (Math.hypot(t.clientX - imgLongPressRef.current.x, t.clientY - imgLongPressRef.current.y) > 10) {
                window.clearTimeout(imgLongPressRef.current.timer);
                imgLongPressRef.current.timer = null;
              }
            }}
            onTouchEnd={() => {
              if (imgLongPressRef.current.timer) {
                window.clearTimeout(imgLongPressRef.current.timer);
                imgLongPressRef.current.timer = null;
              }
            }}
            className={`${
              zoom > 1 ? 'self-start m-auto' : 'flex flex-col items-center justify-center max-w-full max-h-full'
            } media-touch-target`}
          >
            <img
              src={src}
              alt={item.prompt || item.name}
              draggable={false}
              style={
                zoom === 1
                  ? undefined
                  : {
                      width: `${Math.round(zoom * 100)}vw`,
                      maxWidth: 'none',
                      maxHeight: 'none',
                    }
              }
              className={`rounded-xl border border-white/15 bg-[#090b10] shadow-2xl transition-all duration-100 ${
                zoom === 1 ? 'max-w-full max-h-[calc(100dvh-130px)] object-contain cursor-zoom-in' : 'cursor-zoom-out'
              }`}
            />
          </div>
        )}

        {/* 2. VIDEO VIEWER */}
        {item.kind === 'video' && src && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl flex flex-col items-center gap-3"
          >
            <video
              src={src}
              controls
              autoPlay
              playsInline
              className="max-w-full max-h-[calc(100dvh-150px)] rounded-2xl border border-white/15 bg-black shadow-2xl"
            />
          </div>
        )}

        {/* 3. AUDIO VIEWER */}
        {item.kind === 'audio' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl bg-[#111522] border border-white/15 p-5 sm:p-6 shadow-2xl space-y-4 select-text"
          >
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center shrink-0">
                <Mic className="w-6 h-6 text-amber-300" />
              </div>
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-semibold text-slate-100 truncate">{item.name}</div>
                <div className="text-xs text-slate-400 font-mono">
                  {item.mimeType || 'audio'} {sizeLabel ? `· ${sizeLabel}` : ''}
                </div>
              </div>
            </div>
            {src && <audio src={src} controls autoPlay className="w-full" />}
            {item.text && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-semibold text-amber-200">받아쓰기 / 추출 텍스트 (ASR)</span>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-[#262831] text-slate-100"
                    onClick={() => onCopyText(item.text!, '받아쓰기 텍스트를 복사했습니다.')}
                    icon={<Copy />}
                    iconPosition="start"
                  >
                    복사
                  </GlassButton>
                </div>
                <div className="max-h-[45dvh] overflow-auto p-3.5 rounded-xl bg-[#090b10] border border-white/10 text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {item.text}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 4. PDF VIEWER */}
        {item.kind === 'pdf' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl h-full flex flex-col gap-2.5"
          >
            {pdfMode === 'embed' && pdfBlobUrl ? (
              <iframe
                src={pdfBlobUrl}
                title={item.name}
                className="w-full flex-1 min-h-[70dvh] rounded-2xl border border-white/15 bg-white shadow-2xl"
              />
            ) : item.text ? (
              <div className="w-full flex-1 min-h-0 rounded-2xl bg-[#0b0e16] border border-white/12 overflow-auto p-4 sm:p-6 select-text">
                <pre
                  className={`m-0 text-xs sm:text-[13px] leading-relaxed text-slate-200 font-sans ${
                    wrapText ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                  }`}
                >
                  {item.text}
                </pre>
              </div>
            ) : (
              <div className="m-auto p-6 rounded-2xl bg-[#111522] border border-white/12 text-center space-y-3 max-w-md">
                <FileText className="w-10 h-10 text-rose-400 mx-auto" />
                <div className="text-sm font-semibold text-slate-100">{item.name}</div>
                <div className="text-xs text-slate-400">브라우저에서 바로 열거나 다운로드하여 확인할 수 있습니다.</div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <GlassButton
                    material="tinted"
                    className="bg-indigo-500 text-white"
                    onClick={handleDownload}
                    icon={<Download />}
                    iconPosition="start"
                  >
                    다운로드
                  </GlassButton>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. CODE / DOCUMENT VIEWER */}
        {(item.kind === 'code' || item.kind === 'document') && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl h-full flex flex-col rounded-2xl bg-[#0b0e16] border border-white/14 shadow-2xl overflow-hidden select-text"
          >
            {item.text !== undefined ? (
              <div className="flex-1 min-h-0 overflow-auto p-4 sm:p-5">
                {highlightedCode ? (
                  <pre
                    className={`m-0 font-mono text-xs sm:text-[12.5px] leading-relaxed text-slate-200 ${
                      wrapText ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                    }`}
                  >
                    <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedCode }} />
                  </pre>
                ) : (
                  <pre
                    className={`m-0 text-xs sm:text-[13px] leading-relaxed text-slate-200 ${
                      item.kind === 'code' ? 'font-mono' : 'font-sans'
                    } ${wrapText ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
                  >
                    {item.text || '(빈 파일)'}
                  </pre>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <FileText className="w-10 h-10 text-indigo-400" />
                <div className="text-sm font-semibold text-slate-100">{item.name}</div>
                <div className="text-xs text-slate-400">
                  추출된 텍스트 미리보기가 없습니다. 파일을 다운로드하여 확인하세요.
                </div>
                <GlassButton
                  material="tinted"
                  className="bg-indigo-500 text-white"
                  onClick={handleDownload}
                  icon={<Download />}
                  iconPosition="start"
                >
                  다운로드
                </GlassButton>
              </div>
            )}
          </div>
        )}

        {/* 6. GENERIC BINARY FILE VIEWER */}
        {item.kind === 'file' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#111522] border border-white/15 p-6 text-center space-y-4 shadow-2xl"
          >
            <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center">
              <Paperclip className="w-7 h-7 text-indigo-300" />
            </div>
            <div className="space-y-1">
              <div className="text-sm sm:text-base font-semibold text-slate-100 break-all">{item.name}</div>
              <div className="text-xs font-mono text-slate-400">
                {item.mimeType || 'application/octet-stream'}
                {sizeLabel ? ` · ${sizeLabel}` : ''}
              </div>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              이 파일 포맷은 인라인 렌더링을 지원하지 않습니다. 아래 버튼으로 다운로드하거나 복사/새 탭 열기를 사용할 수 있습니다.
            </p>
            <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
              <GlassButton
                material="tinted"
                className="bg-indigo-500 text-white"
                onClick={handleDownload}
                icon={<Download />}
                iconPosition="start"
              >
                다운로드
              </GlassButton>
              <GlassButton
                material="tinted"
                className="bg-[#262831] text-slate-100"
                onClick={handlePrimaryCopy}
                icon={<Copy />}
                iconPosition="start"
              >
                {copyLabel}
              </GlassButton>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Caption / Hint Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="shrink-0 px-4 py-2 bg-[#0d1018]/90 border-t border-white/[0.07] flex items-center justify-between gap-2 text-[11px] text-slate-400"
      >
        <span className="truncate">{item.prompt && item.prompt !== item.name ? item.prompt : item.name}</span>
        <span className="shrink-0 hidden sm:inline text-slate-500">
          {item.kind === 'image'
            ? '더블클릭 2배 확대 · +/- 확대축소 · 우클릭 메뉴 · ESC 닫기'
            : '우클릭 메뉴 · ESC 닫기'}
        </span>
      </div>
    </div>
  );
};

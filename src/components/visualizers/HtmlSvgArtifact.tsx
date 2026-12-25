import React, { useEffect, useMemo, useState } from 'react';
import {
  Code2,
  Eye,
  Maximize2,
  Minimize2,
  Download,
  Copy,
  Check,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  Image as ImageIcon,
  Sun,
  Moon,
  Grid,
  X,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { safeCopyText, useContextMenu } from '../ContextMenu';
// 글래스 UI 판: 미리보기/코드 = GlassTabs, 도구 = 유리 버튼 묶음 (미리보기 iframe·SVG 그리기는 그대로)
import { GlassButton } from '../liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from '../liquid-glass/glass-button-group';
import { GlassTabs } from '../liquid-glass/glass-tabs';

export function sanitizeSvgMarkup(raw: string): string {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(raw.trim(), 'image/svg+xml');
    const parseErr = doc.querySelector('parsererror');
    const svg = doc.querySelector('svg');
    if (parseErr || !svg) return '';

    // Strip dangerous tags
    svg.querySelectorAll('script, foreignObject, iframe, object, embed').forEach((el) => el.remove());

    // Strip event handlers and javascript: URIs
    const walker = doc.createTreeWalker(svg, NodeFilter.SHOW_ELEMENT);
    let node: Element | null = svg;
    while (node) {
      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on')) {
          node.removeAttribute(attr.name);
        } else if ((name === 'href' || name === 'xlink:href' || name === 'src') && val.startsWith('javascript:')) {
          node.removeAttribute(attr.name);
        }
      }
      node = walker.nextNode() as Element | null;
    }

    if (!svg.getAttribute('xmlns')) {
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    return new XMLSerializer().serializeToString(svg);
  } catch {
    return '';
  }
}

export async function downloadSvgAsPng(svgMarkup: string, filename = 'venice-graphic.png', scale = 2): Promise<void> {
  const clean = svgMarkup.includes('xmlns=')
    ? svgMarkup
    : svgMarkup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const blob = new Blob([clean], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = reject;
      img.src = url;
    });
    const w = Math.max(100, img.naturalWidth || 800);
    const h = Math.max(100, img.naturalHeight || 600);
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');
    ctx.fillStyle = '#0b0d13';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, w, h);
    const pngUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = filename;
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function wrapHtmlDocument(code: string): string {
  const trimmed = code.trim();
  if (/^<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed)) {
    return trimmed;
  }
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 16px;
      background: #0d1018;
      color: #e6e8ef;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
      line-height: 1.5;
    }
  </style>
</head>
<body>
${trimmed}
</body>
</html>`;
}

interface ArtifactProps {
  kind: 'html' | 'svg';
  code: string;
  highlightedHtml: string;
  isStreaming?: boolean;
  onCodeContextMenu?: (e: React.MouseEvent, code: string, lang: string) => void;
}

export const HtmlSvgArtifact: React.FC<ArtifactProps> = ({
  kind,
  code,
  highlightedHtml,
  isStreaming = false,
  onCodeContextMenu,
}) => {
  const { openContextMenu, copyText, showToast } = useContextMenu();
  const [view, setView] = useState<'preview' | 'code'>(isStreaming ? 'code' : 'preview');
  const [userSwitched, setUserSwitched] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [expandedHeight, setExpandedHeight] = useState(false);
  const [svgBg, setSvgBg] = useState<'dark' | 'checker' | 'light'>('dark');
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!isStreaming && !userSwitched) {
      setView('preview');
    }
  }, [isStreaming, userSwitched]);

  const sanitizedSvg = useMemo(() => (kind === 'svg' ? sanitizeSvgMarkup(code) : ''), [kind, code]);
  const srcDoc = useMemo(() => (kind === 'html' ? wrapHtmlDocument(code) : ''), [kind, code]);

  const handleCopy = async () => {
    const ok = await safeCopyText(code);
    if (ok) {
      setCopied(true);
      showToast(`${kind.toUpperCase()} 코드를 복사했습니다.`, 'success');
      setTimeout(() => setCopied(false), 1200);
    }
  };

  const handleDownloadSource = () => {
    const ext = kind === 'svg' ? 'svg' : 'html';
    const mime = kind === 'svg' ? 'image/svg+xml;charset=utf-8' : 'text/html;charset=utf-8';
    downloadFile(`venice-artifact.${ext}`, kind === 'svg' ? sanitizedSvg || code : srcDoc, mime);
    showToast(`venice-artifact.${ext} 저장 완료`, 'success');
  };

  const handleDownloadPng = async () => {
    if (kind !== 'svg' || !sanitizedSvg) return;
    try {
      await downloadSvgAsPng(sanitizedSvg, 'venice-svg.png', 2);
      showToast('고해상도 PNG로 저장했습니다.', 'success');
    } catch (err: any) {
      showToast(`PNG 변환 실패: ${err.message}`, 'error');
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    if (view === 'code' && onCodeContextMenu) {
      onCodeContextMenu(e, code, kind);
      return;
    }
    openContextMenu(e, {
      title: kind === 'svg' ? 'SVG 그래픽 프리뷰' : 'HTML 라이브 아티팩트',
      items: [
        {
          label: view === 'preview' ? '원본 코드 보기' : '라이브 미리보기',
          icon: view === 'preview' ? Code2 : Eye,
          onSelect: () => {
            setUserSwitched(true);
            setView((v) => (v === 'preview' ? 'code' : 'preview'));
          },
        },
        {
          label: fullscreen ? '전체화면 닫기' : '전체화면 크게 보기',
          icon: fullscreen ? Minimize2 : Maximize2,
          onSelect: () => setFullscreen((v) => !v),
        },
        ...(kind === 'html'
          ? [
              {
                label: '프리뷰 다시 실행',
                icon: RefreshCw,
                onSelect: () => setReloadKey((k) => k + 1),
              },
            ]
          : []),
        { type: 'separator' },
        {
          label: `${kind.toUpperCase()} 코드 복사`,
          icon: Copy,
          onSelect: () => copyText(code, `${kind.toUpperCase()} 코드를 복사했습니다.`),
        },
        {
          label: `${kind.toUpperCase()} 파일 다운로드`,
          icon: Download,
          onSelect: handleDownloadSource,
        },
        ...(kind === 'svg' && sanitizedSvg
          ? [
              {
                label: 'PNG 이미지로 다운로드 (2x)',
                icon: ImageIcon,
                onSelect: handleDownloadPng,
              },
            ]
          : []),
        ...(onCodeContextMenu
          ? [
              { type: 'separator' as const },
              {
                label: 'AI 코드 액션 메뉴 열기...',
                icon: Code2,
                onSelect: () => onCodeContextMenu(e, code, kind),
              },
            ]
          : []),
      ],
    });
  };

  const svgBgClass =
    svgBg === 'light'
      ? 'bg-slate-100'
      : svgBg === 'checker'
      ? 'ag-checker-bg'
      : 'bg-[#080a10]';

  const renderPreviewBody = (isModal = false) => {
    if (kind === 'html') {
      return (
        <iframe
          key={reloadKey}
          title="HTML Live Preview"
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          className={`w-full border-0 bg-[#0d1018] block ${
            isModal ? 'h-full flex-1' : expandedHeight ? 'h-[540px]' : 'h-[360px]'
          }`}
        />
      );
    }

    if (!sanitizedSvg) {
      return (
        <div className="p-6 text-center text-xs text-slate-400">
          {isStreaming ? 'SVG 그래픽 수신 중...' : '유효한 SVG 마크업이 아닙니다. 코드 탭을 확인하세요.'}
        </div>
      );
    }

    return (
      <div
        className={`w-full overflow-auto flex items-center justify-center p-4 sm:p-6 transition-colors ${svgBgClass} ${
          isModal ? 'flex-1 h-full' : 'min-h-[200px] max-h-[480px]'
        }`}
      >
        <div
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          className="transition-transform duration-150 max-w-full"
          dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
        />
      </div>
    );
  };

  return (
    <>
      <div
        onContextMenu={handleContextMenu}
        className="ag-codeblock my-3 rounded-2xl overflow-hidden border border-indigo-400/25 bg-[#0b0d13] shadow-lg shadow-black/30"
        data-code-lang={kind}
        data-code-raw={encodeURIComponent(code)}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#111524] border-b border-white/[0.08] flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/30 text-[10.5px] font-mono font-semibold text-indigo-200 uppercase">
              {kind === 'svg' ? 'SVG Artifact' : 'HTML Live'}
            </span>
            <GlassTabs
              aria-label="아티팩트 보기"
              size="sm"
              value={view}
              onValueChange={(v) => {
                setUserSwitched(true);
                setView(v);
              }}
              options={[
                { value: 'preview', icon: <Eye />, label: '미리보기' },
                { value: 'code', icon: <Code2 />, label: '코드' },
              ]}
              highlightClassName="bg-white/90 dark:bg-indigo-500/45"
            />
          </div>

          {/* 도구: 한 몸의 유리 (보기 도구 | 파일 도구) */}
          <GlassButtonGroup size="sm" material="clear" aria-label="아티팩트 도구">
            {view === 'preview' && kind === 'svg' && (
              <>
                <GlassButtonGroupItem
                  onClick={() =>
                    setSvgBg((b) => (b === 'dark' ? 'checker' : b === 'checker' ? 'light' : 'dark'))
                  }
                  aria-label="배경 전환"
                  title="배경 전환 (다크 / 체커보드 / 라이트)"
                  className="px-0"
                >
                  {svgBg === 'light' ? (
                    <Sun className="text-amber-300" />
                  ) : svgBg === 'checker' ? (
                    <Grid className="text-sky-300" />
                  ) : (
                    <Moon />
                  )}
                </GlassButtonGroupItem>
                <GlassButtonGroupItem
                  onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.2).toFixed(2))))}
                  aria-label="축소"
                  title="축소"
                  className="px-0"
                >
                  <ZoomOut />
                </GlassButtonGroupItem>
                <GlassButtonGroupItem
                  onClick={() => setZoom(1)}
                  className="!px-1.5 font-mono !text-[11px]"
                  title="100% 초기화"
                >
                  {Math.round(zoom * 100)}%
                </GlassButtonGroupItem>
                <GlassButtonGroupItem
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))))}
                  aria-label="확대"
                  title="확대"
                  className="px-0"
                >
                  <ZoomIn />
                </GlassButtonGroupItem>
                <GlassButtonGroupItem onClick={handleDownloadPng} title="PNG 다운로드">
                  <ImageIcon className="text-sky-300" /> PNG
                </GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
              </>
            )}
            {view === 'preview' && kind === 'html' && (
              <>
                <GlassButtonGroupItem
                  onClick={() => setReloadKey((k) => k + 1)}
                  aria-label="다시 실행"
                  title="다시 실행"
                  className="px-0"
                >
                  <RefreshCw />
                </GlassButtonGroupItem>
                <GlassButtonGroupItem
                  onClick={() => setExpandedHeight((v) => !v)}
                  className="max-sm:!hidden"
                  title="높이 전환"
                >
                  {expandedHeight ? '축소' : '높이+'}
                </GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
              </>
            )}
            <GlassButtonGroupItem
              onClick={handleDownloadSource}
              aria-label={`${kind.toUpperCase()} 다운로드`}
              title={`${kind.toUpperCase()} 다운로드`}
              className="px-0"
            >
              <Download />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem onClick={() => setFullscreen(true)} aria-label="전체화면" title="전체화면" className="px-0">
              <Maximize2 />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem onClick={handleCopy}>
              {copied ? <Check className="text-emerald-400" /> : <Copy />}
              {copied ? 'Copied' : 'Copy'}
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>

        {/* Content */}
        {view === 'preview' ? (
          renderPreviewBody(false)
        ) : (
          <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-relaxed font-mono m-0 max-h-[440px]">
            <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
          </pre>
        )}
      </div>

      {/* Fullscreen Artifact Modal */}
      {fullscreen &&
        createPortal(
          <div
            className="fixed inset-0 z-[105] bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-6"
            onClick={() => setFullscreen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-6xl h-[92dvh] rounded-2xl bg-[#0d1018] border border-white/15 shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#111524] flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-indigo-200 font-mono uppercase">
                  {kind === 'svg' ? 'SVG Artifact Fullscreen' : 'HTML Live Preview Fullscreen'}
                </span>
                <div className="flex items-center gap-2">
                  <GlassButtonGroup size="sm" material="clear" aria-label="내보내기">
                    {kind === 'svg' && (
                      <GlassButtonGroupItem onClick={handleDownloadPng}>
                        <ImageIcon /> PNG
                      </GlassButtonGroupItem>
                    )}
                    <GlassButtonGroupItem onClick={handleDownloadSource}>
                      <Download /> 다운로드
                    </GlassButtonGroupItem>
                  </GlassButtonGroup>
                  <GlassButton
                    size="sm"
                    onClick={() => setFullscreen(false)}
                    aria-label="닫기"
                    icon={<X />}
                    className="w-8 !px-0"
                  />
                </div>
              </div>
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{renderPreviewBody(true)}</div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

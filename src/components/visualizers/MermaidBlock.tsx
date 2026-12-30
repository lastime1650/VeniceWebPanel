import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  GitBranch,
  Code2,
  Eye,
  Maximize2,
  Download,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
  Image as ImageIcon,
  AlertTriangle,
  Loader2,
  X,
} from 'lucide-react';
import { safeCopyText, useContextMenu } from '../ContextMenu';
import { downloadSvgAsPng } from './HtmlSvgArtifact';
// 글래스 UI 판: 다이어그램/코드 = GlassTabs, 도구 = 유리 버튼 묶음 (Mermaid 그리기는 그대로)
import { GlassButton } from '../liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from '../liquid-glass/glass-button-group';
import { GlassTabs } from '../liquid-glass/glass-tabs';

let mermaidInitPromise: Promise<any> | null = null;

function getMermaid() {
  if (!mermaidInitPromise) {
    mermaidInitPromise = import('mermaid').then((mod) => {
      const m = mod.default;
      m.initialize({
        startOnLoad: false,
        // A diagram that cannot be drawn is reported here, not as a picture left at the end of the page
        suppressErrorRendering: true,
        theme: 'dark',
        securityLevel: 'strict',
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        themeVariables: {
          background: '#0b0d13',
          primaryColor: '#1e2642',
          primaryTextColor: '#e6e8ef',
          primaryBorderColor: '#6366f1',
          lineColor: '#818cf8',
          secondaryColor: '#151b2e',
          tertiaryColor: '#111522',
          noteBkgColor: '#1c2238',
          noteTextColor: '#cbd5e1',
          edgeLabelBackground: '#0d1018',
        },
      });
      return m;
    });
    // Not loaded (offline for a moment): the next diagram tries again
    mermaidInitPromise.catch(() => {
      mermaidInitPromise = null;
    });
  }
  return mermaidInitPromise;
}

interface MermaidBlockProps {
  code: string;
  highlightedHtml: string;
  isStreaming?: boolean;
  onCodeContextMenu?: (e: React.MouseEvent, code: string, lang: string) => void;
}

export const MermaidBlock: React.FC<MermaidBlockProps> = ({
  code,
  highlightedHtml,
  isStreaming = false,
  onCodeContextMenu,
}) => {
  const { openContextMenu, copyText, showToast } = useContextMenu();
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [view, setView] = useState<'diagram' | 'code'>('diagram');
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    const trimmed = code.trim();
    if (!trimmed) {
      setLoading(false);
      return;
    }

    const delay = isStreaming ? 320 : 0;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const m = await getMermaid();
        const renderId = `mmd_${reactId}_${Date.now().toString(36)}`;
        const result = await m.render(renderId, trimmed);
        if (!cancelled) {
          setSvg(result.svg || '');
          setError('');
        }
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Mermaid 구문 오류');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, isStreaming, reactId]);

  const handleCopy = async () => {
    const ok = await safeCopyText(code);
    if (ok) {
      setCopied(true);
      showToast('Mermaid 코드를 복사했습니다.', 'success');
      setTimeout(() => setCopied(false), 1200);
    }
  };

  const handleDownloadSvg = () => {
    if (!svg) return;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'venice-diagram.svg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('SVG 다이어그램을 저장했습니다.', 'success');
  };

  const handleDownloadPng = async () => {
    if (!svg) return;
    try {
      await downloadSvgAsPng(svg, 'venice-diagram.png', 2);
      showToast('PNG 다이어그램을 저장했습니다.', 'success');
    } catch (err: any) {
      showToast(`PNG 변환 실패: ${err.message}`, 'error');
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    if (view === 'code' && onCodeContextMenu) {
      onCodeContextMenu(e, code, 'mermaid');
      return;
    }
    openContextMenu(e, {
      title: 'Mermaid 다이어그램',
      items: [
        {
          label: view === 'diagram' ? 'Mermaid 코드 보기' : '다이어그램 보기',
          icon: view === 'diagram' ? Code2 : Eye,
          onSelect: () => setView((v) => (v === 'diagram' ? 'code' : 'diagram')),
        },
        {
          label: '전체화면 크게 보기',
          icon: Maximize2,
          disabled: !svg,
          onSelect: () => setFullscreen(true),
        },
        { type: 'separator' },
        {
          label: 'Mermaid 소스 복사',
          icon: Copy,
          onSelect: () => copyText(code, 'Mermaid 소스를 복사했습니다.'),
        },
        {
          label: 'SVG 파일 다운로드',
          icon: Download,
          disabled: !svg,
          onSelect: handleDownloadSvg,
        },
        {
          label: 'PNG 이미지 다운로드 (2x)',
          icon: ImageIcon,
          disabled: !svg,
          onSelect: handleDownloadPng,
        },
        ...(onCodeContextMenu
          ? [
              { type: 'separator' as const },
              {
                label: 'AI 코드 액션 메뉴 열기...',
                icon: Code2,
                onSelect: () => onCodeContextMenu(e, code, 'mermaid'),
              },
            ]
          : []),
      ],
    });
  };

  const renderDiagram = (isModal = false) => {
    if (loading && !svg) {
      return (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-400" /> 다이어그램 렌더링 중...
        </div>
      );
    }
    if (error && !svg) {
      return (
        <div className="p-3.5 space-y-2">
          <div className="flex items-center gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isStreaming ? '다이어그램 구문 스트리밍 중...' : `렌더링 오류: ${error}`}</span>
          </div>
          <pre className="p-3 overflow-x-auto text-[12px] leading-relaxed font-mono m-0 rounded-xl bg-[#080a0f]">
            <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
          </pre>
        </div>
      );
    }

    return (
      <div
        className={`w-full overflow-auto bg-[#080a10] flex items-center justify-center p-4 sm:p-6 ${
          isModal ? 'flex-1 h-full' : 'min-h-[180px] max-h-[520px]'
        }`}
      >
        <div
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          className="transition-transform duration-150 ag-mermaid-svg"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
    );
  };

  return (
    <>
      <div
        onContextMenu={handleContextMenu}
        className="ag-codeblock my-3 rounded-2xl overflow-hidden border border-sky-400/25 bg-[#0b0d13] shadow-lg shadow-black/30"
        data-code-lang="mermaid"
        data-code-raw={encodeURIComponent(code)}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#111524] border-b border-white/[0.08] flex-wrap">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/30 text-[10.5px] font-mono font-semibold text-sky-200">
              <GitBranch className="w-3 h-3" /> Mermaid
            </span>
            <GlassTabs
              aria-label="Mermaid 보기"
              size="sm"
              value={view}
              onValueChange={(v) => setView(v)}
              options={[
                { value: 'diagram', icon: <Eye />, label: '다이어그램' },
                { value: 'code', icon: <Code2 />, label: '코드' },
              ]}
              highlightClassName="bg-white/90 dark:bg-indigo-500/45"
            />
          </div>

          <GlassButtonGroup size="sm" material="clear" aria-label="다이어그램 도구">
            {view === 'diagram' && svg && (
              <>
                <GlassButtonGroupItem
                  onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.2).toFixed(2))))}
                  aria-label="축소"
                  title="축소"
                  className="px-0"
                >
                  <ZoomOut />
                </GlassButtonGroupItem>
                <GlassButtonGroupItem onClick={() => setZoom(1)} className="!px-1.5 font-mono !text-[11px]" title="100% 초기화">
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
                <GlassButtonGroupSeparator />
                <GlassButtonGroupItem onClick={handleDownloadPng} title="PNG 저장">
                  <ImageIcon className="text-sky-300" /> PNG
                </GlassButtonGroupItem>
                <GlassButtonGroupItem onClick={handleDownloadSvg} aria-label="SVG 저장" title="SVG 저장" className="px-0">
                  <Download />
                </GlassButtonGroupItem>
                <GlassButtonGroupItem onClick={() => setFullscreen(true)} aria-label="전체화면" title="전체화면" className="px-0">
                  <Maximize2 />
                </GlassButtonGroupItem>
              </>
            )}
            <GlassButtonGroupItem onClick={handleCopy}>
              {copied ? <Check className="text-emerald-400" /> : <Copy />}
              {copied ? 'Copied' : 'Copy'}
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>

        {view === 'diagram' ? (
          renderDiagram(false)
        ) : (
          <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-relaxed font-mono m-0 max-h-[420px]">
            <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
          </pre>
        )}
      </div>

      {fullscreen &&
        createPortal(
          <div
            className="fixed inset-0 z-[105] bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-6"
            onClick={() => setFullscreen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-6xl h-[90dvh] rounded-2xl bg-[#0d1018] border border-white/15 shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#111524] flex items-center justify-between">
                <span className="text-xs font-semibold text-sky-200 font-mono">Mermaid Diagram Fullscreen</span>
                <div className="flex items-center gap-2">
                  <GlassButtonGroup size="sm" material="clear" aria-label="내보내기">
                    <GlassButtonGroupItem onClick={handleDownloadPng}>
                      <ImageIcon /> PNG
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem onClick={handleDownloadSvg}>
                      <Download /> SVG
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
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{renderDiagram(true)}</div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

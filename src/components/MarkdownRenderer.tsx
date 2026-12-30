import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Marked } from 'marked';
import hljs from 'highlight.js';
import katex from 'katex';
import {
  Copy,
  Check,
  Download,
  Hash,
  WrapText,
  ChevronDown,
  ChevronUp,
  Braces,
  Code2,
  Sparkles,
} from 'lucide-react';
import { safeCopyText, useContextMenu } from './ContextMenu';
import { extractFilenameFromUrl, type MediaPreviewItem } from './MediaViewer';
import { ErrorBoundary } from './ErrorBoundary';
import { HtmlSvgArtifact } from './visualizers/HtmlSvgArtifact';
import { MermaidBlock } from './visualizers/MermaidBlock';
import { ChartBlock } from './visualizers/ChartBlock';
import { KpiBlock } from './visualizers/KpiBlock';
import { JsonTreeBlock } from './visualizers/JsonTreeBlock';
import { RichTableBlock, type TableTokenData } from './visualizers/RichTableBlock';
// 글래스 UI 판: 코드 블록 도구 = 한 몸의 유리 버튼 묶음, 코드/트리 = GlassTabs, Canvas 열기 = 유리 버튼 (본문 렌더링은 그대로)
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from './liquid-glass/glass-button-group';
import { GlassTabs } from './liquid-glass/glass-tabs';

function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

function renderKatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return escapeHtml(tex);
  }
}

const COLOR_REGEX = /^(#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)|hsla?\(\s*\d+(?:deg)?\s*,\s*[\d.]+%\s*,\s*[\d.]+%(?:\s*,\s*[\d.]+)?\s*\))$/i;

const ALERT_META: Record<string, { cls: string; label: string; glyph: string }> = {
  NOTE: { cls: 'ag-alert-note', label: 'Note', glyph: 'ℹ' },
  TIP: { cls: 'ag-alert-tip', label: 'Tip', glyph: '✦' },
  IMPORTANT: { cls: 'ag-alert-important', label: 'Important', glyph: '◆' },
  WARNING: { cls: 'ag-alert-warning', label: 'Warning', glyph: '▲' },
  CAUTION: { cls: 'ag-alert-caution', label: 'Caution', glyph: '✖' },
};

type Citation = { title?: string; url?: string };

export function citationUrl(source?: Citation): string | undefined {
  if (!source?.url) return;
  try {
    const url = new URL(source.url);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch { /* Keep the number visible without a link. */ }
}

const createMarkdown = (sources?: Citation[], referencesOnly = false) => new Marked({
  gfm: true,
  breaks: true,
}).use({
  extensions: [
    {
      name: 'veniceCitation',
      level: 'inline',
      start(src) {
        return src.match(/\^[ \t]*[1-9]/)?.index;
      },
      tokenizer(src) {
        if (this.lexer.state.inLink) return;
        const match = /^\^[ \t]*([1-9]\d*(?:[ \t]*,[ \t]*[1-9]\d*)*)[ \t]*\^(?!\d)/.exec(src);
        if (match) return { type: 'veniceCitation', raw: match[0], text: match[1] };
      },
      renderer(token) {
        const badges = String(token.text).split(/\s*,\s*/).map(number => {
          const source = sources?.[Number(number) - 1];
          const url = citationUrl(source);
          if (!url) return `<span aria-label="출처 ${number}">${number}</span>`;
          return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="출처 ${number}" title="${escapeHtml(source?.title || url)}">${number}</a>`;
        });
        return `<sup class="ag-citation">${badges.join('')}</sup>`;
      },
    },
    {
      name: 'blockMath',
      level: 'block',
      start(src: string) {
        const m = src.match(/(?:\$\$|\\\[)/);
        return m ? m.index : undefined;
      },
      tokenizer(src: string) {
        const dollarMatch = src.match(/^\$\$([\s\S]+?)\$\$(?:\n|$)/);
        if (dollarMatch) {
          return {
            type: 'blockMath',
            raw: dollarMatch[0],
            text: dollarMatch[1].trim(),
          };
        }
        const bracketMatch = src.match(/^\\\[([\s\S]+?)\\\](?:\n|$)/);
        if (bracketMatch) {
          return {
            type: 'blockMath',
            raw: bracketMatch[0],
            text: bracketMatch[1].trim(),
          };
        }
        return undefined;
      },
      renderer(token: any) {
        return `<div class="ag-katex-block">${renderKatex(token.text || '', true)}</div>`;
      },
    },
    {
      name: 'inlineMath',
      level: 'inline',
      start(src: string) {
        const m = src.match(/(?:\\\(|\$)/);
        return m ? m.index : undefined;
      },
      tokenizer(src: string) {
        // \( ... \)
        const parenMatch = src.match(/^\\\(([^\\\n]|\\[^)])+?\\\)/);
        if (parenMatch) {
          const inner = parenMatch[0].slice(2, -2).trim();
          if (inner) {
            return { type: 'inlineMath', raw: parenMatch[0], text: inner };
          }
        }
        // $...$ (single line, non-empty, avoid plain currency like $100 or $50)
        if (src.startsWith('$') && !src.startsWith('$$')) {
          const match = src.match(/^\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/);
          if (match) {
            const inner = match[1];
            // Avoid matching plain currency numbers like $100 and $200
            if (/^\d[\d,.]*(?:\s*(?:USD|KRW|EUR|원|달러|만|억))?$/i.test(inner)) {
              return undefined;
            }
            return { type: 'inlineMath', raw: match[0], text: inner };
          }
        }
        return undefined;
      },
      renderer(token: any) {
        return renderKatex(token.text || '', false);
      },
    },
  ],
  renderer: {
    ...(referencesOnly ? { image({ text }: { text: string }) { return escapeHtml(text || ''); } } : {}),
    html({ text }: { text: string }) {
      return escapeHtml(text);
    },
    link({ href, title, tokens }: { href: string; title?: string | null; tokens: any[] }) {
      const safeHref = /^(https?:|mailto:|\/|#)/i.test(href || '') ? escapeHtml(href) : '#';
      const label = this.parser.parseInline(tokens);
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer"${titleAttr}>${label}</a>`;
    },
    codespan({ text }: { text: string }) {
      const trimmed = text.trim();
      if (COLOR_REGEX.test(trimmed)) {
        const safeColor = escapeHtml(trimmed);
        return `<code><span class="ag-color-swatch" style="background:${safeColor}"></span>${escapeHtml(text)}</code>`;
      }
      return `<code>${escapeHtml(text)}</code>`;
    },
    blockquote({ tokens }: { tokens: any[] }) {
      const body = this.parser.parse(tokens);
      const alertMatch = body.match(/^<p>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br\s*\/?>|\n)?([\s\S]*)/i);
      if (alertMatch) {
        const key = alertMatch[1].toUpperCase();
        const meta = ALERT_META[key] || ALERT_META.NOTE;
        const cleaned = `<p>${alertMatch[2]}`.replace(/^<p>\s*<\/p>/, '');
        return `<div class="ag-alert ${meta.cls}"><div class="ag-alert-title"><span>${meta.glyph}</span><span>${meta.label}</span></div><div class="ag-alert-body">${cleaned}</div></div>`;
      }
      return `<blockquote>${body}</blockquote>`;
    },
  },
});

function highlightCode(text: string, lang?: string, skipHighlight = false): { html: string; label: string } {
  const cleanLang = (lang || '').trim().toLowerCase().split(/\s+/)[0] || '';
  const validLang = cleanLang && hljs.getLanguage(cleanLang) ? cleanLang : '';
  if (skipHighlight || (!validLang && text.length > 8000)) {
    return { html: escapeHtml(text), label: validLang || cleanLang || 'code' };
  }
  let html = '';
  try {
    html = validLang ? hljs.highlight(text, { language: validLang }).value : hljs.highlightAuto(text).value;
  } catch {
    html = escapeHtml(text);
  }
  return { html, label: validLang || cleanLang || 'code' };
}

function guessExtension(lang: string): string {
  const map: Record<string, string> = {
    typescript: 'ts',
    ts: 'ts',
    tsx: 'tsx',
    javascript: 'js',
    js: 'js',
    jsx: 'jsx',
    python: 'py',
    py: 'py',
    json: 'json',
    jsonc: 'json',
    html: 'html',
    htm: 'html',
    css: 'css',
    scss: 'scss',
    svg: 'svg',
    sql: 'sql',
    bash: 'sh',
    sh: 'sh',
    powershell: 'ps1',
    ps1: 'ps1',
    yaml: 'yaml',
    yml: 'yaml',
    markdown: 'md',
    md: 'md',
    rust: 'rs',
    go: 'go',
    java: 'java',
    cpp: 'cpp',
    c: 'c',
    csharp: 'cs',
    cs: 'cs',
    xml: 'xml',
  };
  return map[lang.toLowerCase()] || 'txt';
}

const EnhancedCodeBlock: React.FC<{
  code: string;
  lang: string;
  isStreaming?: boolean;
  onCodeContextMenu?: (e: React.MouseEvent, code: string, lang: string) => void;
  onOpenInCanvas?: (code: string, lang: string) => void;
}> = React.memo(({ code, lang, isStreaming = false, onCodeContextMenu, onOpenInCanvas }) => {
  const { showToast } = useContextMenu();
  const lines = useMemo(() => code.split(/\r?\n/), [code]);
  const { html, label } = useMemo(() => highlightCode(code, lang, isStreaming), [code, lang, isStreaming]);

  const parsedJson = useMemo(() => {
    const l = lang.toLowerCase();
    if (l !== 'json' && l !== 'jsonc') return null;
    try {
      return JSON.parse(code.trim());
    } catch {
      return null;
    }
  }, [code, lang]);

  const [viewMode, setViewMode] = useState<'code' | 'tree'>('code');
  const [showLineNums, setShowLineNums] = useState(lines.length >= 4);
  const [wordWrap, setWordWrap] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  const isLong = lines.length > 28;

  const handleCopy = async () => {
    const ok = await safeCopyText(code);
    if (ok) {
      setCopied(true);
      showToast(`${label} 코드를 복사했습니다.`, 'success');
      setTimeout(() => setCopied(false), 1200);
    }
  };

  const handleDownload = () => {
    const ext = guessExtension(label);
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `venice-snippet.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`venice-snippet.${ext} 다운로드 완료`, 'success');
  };

  return (
    <div
      onContextMenu={(e) => onCodeContextMenu?.(e, code, label)}
      className="ag-codeblock my-3 rounded-xl overflow-hidden border border-white/10 bg-[#0b0d13]"
      data-code-lang={label}
      data-code-raw={encodeURIComponent(code)}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#1e2029]/45 border-b border-white/[0.07] text-[11px] font-mono text-slate-400 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-slate-200 font-semibold">{label}</span>
          <span className="text-[10px] text-slate-500">{lines.length}L</span>
          {parsedJson !== null && (
            <GlassTabs
              aria-label="JSON 보기"
              size="sm"
              value={viewMode}
              onValueChange={(v) => setViewMode(v)}
              options={[
                { value: 'code', icon: <Code2 />, label: '코드' },
                { value: 'tree', icon: <Braces />, label: '트리' },
              ]}
              highlightClassName="bg-white/90 dark:bg-indigo-500/45"
            />
          )}
        </div>

        {/* 도구: 한 몸의 유리 (켜진 토글은 파란 아이콘 + aria-pressed) */}
        <GlassButtonGroup size="sm" material="clear" aria-label={`${label} 코드 도구`}>
          {viewMode === 'code' && (
            <>
              <GlassButtonGroupItem
                onClick={() => setShowLineNums((v) => !v)}
                aria-label="줄 번호"
                aria-pressed={showLineNums}
                className={`px-0 ${showLineNums ? '!text-indigo-300' : '!text-slate-400'}`}
                title="줄 번호 토글"
              >
                <Hash />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                onClick={() => setWordWrap((v) => !v)}
                aria-label="줄 바꿈"
                aria-pressed={wordWrap}
                className={`px-0 ${wordWrap ? '!text-indigo-300' : '!text-slate-400'}`}
                title="줄 바꿈 토글"
              >
                <WrapText />
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
            </>
          )}
          {isLong && (
            <GlassButtonGroupItem onClick={() => setCollapsed((v) => !v)} aria-expanded={!collapsed}>
              {collapsed ? <ChevronDown /> : <ChevronUp />}
              {collapsed ? '펼치기' : '접기'}
            </GlassButtonGroupItem>
          )}
          {onOpenInCanvas && (
            <GlassButtonGroupItem
              onClick={() => onOpenInCanvas(code, label)}
              className="!text-indigo-200"
              title="우측 Canvas 분할 뷰에서 크게 보기 / 버전 편집"
            >
              <Sparkles /> Canvas
            </GlassButtonGroupItem>
          )}
          <GlassButtonGroupItem onClick={handleDownload} aria-label="파일 다운로드" title="파일 다운로드" className="px-0">
            <Download />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem onClick={handleCopy}>
            {copied ? <Check className="text-emerald-400" /> : <Copy />}
            {copied ? 'Copied' : 'Copy'}
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>

      {collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="w-full px-3.5 py-2.5 text-left text-[11.5px] font-mono text-slate-500 hover:text-slate-300 hover:bg-[#292a33]/45 cursor-pointer transition-colors"
        >
          ... {lines.length}줄 접힘 (클릭하여 펼치기)
        </button>
      ) : viewMode === 'tree' && parsedJson !== null ? (
        <JsonTreeBlock data={parsedJson} />
      ) : (
        <div className="flex overflow-x-auto text-[12.5px] leading-relaxed font-mono">
          {showLineNums && !wordWrap && (
            <div
              aria-hidden="true"
              className="select-none py-3.5 pl-3 pr-2.5 text-right text-slate-600 border-r border-white/[0.06] bg-[#161822]/45 shrink-0"
            >
              {lines.map((_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>
          )}
          <pre
            className={`flex-1 p-3.5 m-0 ${
              wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
            }`}
          >
            <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
          </pre>
        </div>
      )}
    </div>
  );
});

const MathFenceBlock: React.FC<{ tex: string }> = ({ tex }) => {
  const { showToast } = useContextMenu();
  const [copied, setCopied] = useState(false);
  const rendered = useMemo(() => renderKatex(tex, true), [tex]);

  return (
    <div className="my-3 rounded-xl border border-indigo-400/25 bg-[#101423] overflow-hidden">
      <div className="px-3 py-1.5 bg-[#1e2029]/45 border-b border-white/[0.07] flex items-center justify-between text-[11px] font-mono text-indigo-300">
        <span>LaTeX Math</span>
        <GlassButton
          size="sm"
          onClick={() => {
            void (async () => {
              const ok = await safeCopyText(tex);
              if (ok) {
                setCopied(true);
                showToast('LaTeX 수식을 복사했습니다.', 'success');
                setTimeout(() => setCopied(false), 1200);
              }
            })();
          }}
          iconPosition="start"
          icon={copied ? <Check className="text-emerald-400" /> : <Copy />}
        >
          {copied ? 'Copied' : 'Copy'}
        </GlassButton>
      </div>
      <div className="p-4 overflow-x-auto text-center" dangerouslySetInnerHTML={{ __html: rendered }} />
    </div>
  );
};

type Segment =
  | { kind: 'prose'; html: string }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'table'; table: TableTokenData };

const defaultMarkdown = createMarkdown();

function splitMarkdownSegments(content: string, sources?: Citation[], referencesOnly = false): Segment[] {
  const markedInstance = sources?.length || referencesOnly ? createMarkdown(sources, referencesOnly) : defaultMarkdown;
  const tokens = markedInstance.lexer(content);
  const segments: Segment[] = [];
  let proseBuffer: any[] = [];

  const flushProse = () => {
    if (proseBuffer.length === 0) return;
    try {
      const html = markedInstance.parser(proseBuffer as any) as string;
      if (html.trim()) segments.push({ kind: 'prose', html });
    } catch {
      const fallback = proseBuffer.map((t) => t.raw || '').join('');
      if (fallback.trim()) segments.push({ kind: 'prose', html: escapeHtml(fallback) });
    }
    proseBuffer = [];
  };

  for (const tok of tokens as any[]) {
    if (tok.type === 'code') {
      flushProse();
      segments.push({
        kind: 'code',
        lang: (tok.lang || '').trim(),
        text: tok.text || '',
      });
    } else if (tok.type === 'table' && Array.isArray(tok.header) && Array.isArray(tok.rows)) {
      flushProse();
      const headers = tok.header.map((h: any) => String(h.text || ''));
      const headerHtmls = tok.header.map((h: any) => {
        try {
          return (markedInstance.parseInline(String(h.text || '')) as string) || escapeHtml(String(h.text || ''));
        } catch {
          return escapeHtml(String(h.text || ''));
        }
      });
      const rows = tok.rows.map((r: any[]) => r.map((c: any) => String(c.text || '')));
      const rowHtmls = tok.rows.map((r: any[]) =>
        r.map((c: any) => {
          try {
            return (markedInstance.parseInline(String(c.text || '')) as string) || escapeHtml(String(c.text || ''));
          } catch {
            return escapeHtml(String(c.text || ''));
          }
        })
      );
      segments.push({
        kind: 'table',
        table: {
          headers,
          headerHtmls,
          rows,
          rowHtmls,
          rawMarkdown: tok.raw || '',
        },
      });
    } else {
      proseBuffer.push(tok);
    }
  }
  flushProse();
  return segments;
}

const ProseHtmlBlock: React.FC<{ html: string }> = ({ html }) => {
  const { openMediaViewer, openMediaContextMenu } = useContextMenu();
  const touchRef = useRef<{
    timer: number | null;
    startX: number;
    startY: number;
    longPressed: boolean;
    longPressedAt: number;
    targetImg: HTMLImageElement | null;
  }>({
    timer: null,
    startX: 0,
    startY: 0,
    longPressed: false,
    longPressedAt: 0,
    targetImg: null,
  });

  const clearTimer = () => {
    if (touchRef.current.timer !== null) {
      window.clearTimeout(touchRef.current.timer);
      touchRef.current.timer = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const imgToItem = (img: HTMLImageElement): MediaPreviewItem => {
    const src = img.getAttribute('src') || img.src;
    return {
      kind: 'image',
      name: img.alt?.trim() || extractFilenameFromUrl(src, 'image'),
      url: src,
      prompt: img.alt?.trim() || undefined,
    };
  };

  return (
    <div
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const img = (e.target as HTMLElement | null)?.closest('img');
        if (!img) return;
        if (touchRef.current.longPressed || Date.now() - touchRef.current.longPressedAt < 550) {
          touchRef.current.longPressed = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        openMediaViewer(imgToItem(img));
      }}
      onContextMenu={(e) => {
        const img = (e.target as HTMLElement | null)?.closest('img');
        if (!img || e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - touchRef.current.longPressedAt < 650) return;
        clearTimer();
        openMediaContextMenu(e, imgToItem(img));
      }}
      onTouchStart={(e) => {
        if (e.touches.length !== 1) {
          clearTimer();
          return;
        }
        const img = (e.target as HTMLElement | null)?.closest('img');
        if (!img) return;
        const t = e.touches[0];
        touchRef.current.startX = t.clientX;
        touchRef.current.startY = t.clientY;
        touchRef.current.targetImg = img;
        touchRef.current.longPressed = false;
        clearTimer();
        touchRef.current.timer = window.setTimeout(() => {
          touchRef.current.timer = null;
          touchRef.current.longPressed = true;
          touchRef.current.longPressedAt = Date.now();
          try {
            navigator.vibrate?.(15);
          } catch {}
          if (touchRef.current.targetImg) {
            openMediaContextMenu(
              { x: touchRef.current.startX, y: touchRef.current.startY },
              imgToItem(touchRef.current.targetImg)
            );
          }
        }, 460);
      }}
      onTouchMove={(e) => {
        if (touchRef.current.timer === null || e.touches.length === 0) return;
        const t = e.touches[0];
        if (Math.hypot(t.clientX - touchRef.current.startX, t.clientY - touchRef.current.startY) > 10) {
          clearTimer();
        }
      }}
      onTouchEnd={(e) => {
        clearTimer();
        if (touchRef.current.longPressed) {
          touchRef.current.longPressedAt = Date.now();
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onTouchCancel={() => clearTimer()}
    />
  );
};

export const MarkdownRenderer: React.FC<{
  content: string;
  citations?: Citation[];
  referencesOnly?: boolean;
  className?: string;
  isStreaming?: boolean;
  onCodeContextMenu?: (e: React.MouseEvent, code: string, lang: string) => void;
  onOpenInCanvas?: (code: string, lang: string) => void;
}> = React.memo(({ content, citations, referencesOnly, className = '', isStreaming = false, onCodeContextMenu, onOpenInCanvas }) => {
  const segments = useMemo(() => {
    if (!content) return [];
    try {
      return splitMarkdownSegments(content, citations, referencesOnly);
    } catch {
      return [{ kind: 'prose' as const, html: escapeHtml(content) }];
    }
  }, [content, citations, referencesOnly]);

  const renderSegment = (seg: (typeof segments)[number], idx: number): React.ReactNode => {
        if (seg.kind === 'prose') {
          return <ProseHtmlBlock key={`p-${idx}`} html={seg.html} />;
        }
        if (seg.kind === 'table') {
          return <RichTableBlock key={`t-${idx}`} table={seg.table} />;
        }

        const lang = seg.lang.toLowerCase().split(/\s+/)[0] || '';
        const text = seg.text;

        if (lang === 'html' || lang === 'htm') {
          const { html } = highlightCode(text, 'html');
          return (
            <div key={`c-${idx}`} className="relative">
              {onOpenInCanvas && !isStreaming && (
                <div className="flex justify-end mb-2">
                  <GlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => onOpenInCanvas(text, 'html')}
                    iconPosition="start"
                    icon={<Sparkles />}
                    className="bg-[#282a5a] text-indigo-100"
                  >
                    Canvas에서 크게 보기
                  </GlassButton>
                </div>
              )}
              <HtmlSvgArtifact
                kind="html"
                code={text}
                highlightedHtml={html}
                isStreaming={isStreaming}
                onCodeContextMenu={onCodeContextMenu}
              />
            </div>
          );
        }

        if (lang === 'svg' || ((lang === 'xml' || lang === '') && /^\s*<svg[\s>]/i.test(text))) {
          const { html } = highlightCode(text, 'xml');
          return (
            <div key={`c-${idx}`} className="relative">
              {onOpenInCanvas && !isStreaming && (
                <div className="flex justify-end mb-2">
                  <GlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => onOpenInCanvas(text, 'svg')}
                    iconPosition="start"
                    icon={<Sparkles />}
                    className="bg-[#282a5a] text-indigo-100"
                  >
                    Canvas에서 크게 보기
                  </GlassButton>
                </div>
              )}
              <HtmlSvgArtifact
                kind="svg"
                code={text}
                highlightedHtml={html}
                isStreaming={isStreaming}
                onCodeContextMenu={onCodeContextMenu}
              />
            </div>
          );
        }

        if (lang === 'mermaid') {
          const { html } = highlightCode(text, 'plaintext');
          return (
            <MermaidBlock
              key={`c-${idx}`}
              code={text}
              highlightedHtml={html}
              isStreaming={isStreaming}
              onCodeContextMenu={onCodeContextMenu}
            />
          );
        }

        if (lang === 'chart' || lang === 'chartjs' || lang === 'plot' || lang === 'graph-data') {
          const { html } = highlightCode(text, 'json');
          return (
            <ChartBlock
              key={`c-${idx}`}
              code={text}
              highlightedHtml={html}
              isStreaming={isStreaming}
              onCodeContextMenu={onCodeContextMenu}
            />
          );
        }

        if (lang === 'kpi' || lang === 'metrics' || lang === 'stats' || lang === 'dashboard') {
          const { html } = highlightCode(text, 'json');
          return <KpiBlock key={`c-${idx}`} code={text} highlightedHtml={html} />;
        }

        if (lang === 'math' || lang === 'latex' || lang === 'tex') {
          return <MathFenceBlock key={`c-${idx}`} tex={text} />;
        }

        if (lang === 'diff' || lang === 'patch') {
          return (
            <div
              key={`c-${idx}`}
              onContextMenu={(e) => onCodeContextMenu?.(e, text, 'diff')}
              className="my-3"
            >
              <DiffBlock diff={text} maxHeight="420px" />
            </div>
          );
        }

        return (
          <EnhancedCodeBlock
            key={`c-${idx}`}
            code={text}
            lang={lang}
            isStreaming={isStreaming}
            onCodeContextMenu={onCodeContextMenu}
            onOpenInCanvas={onOpenInCanvas}
          />
        );
  };

  // A block the model wrote badly (chart, KPI, diagram) shows its source instead of taking the message down
  return (
    <div className={`ag-prose ${className}`}>
      {segments.map((seg, idx) => (
        <ErrorBoundary
          key={idx}
          resetKey={seg.kind === 'code' ? seg.text : seg}
          fallback={
            <pre className="my-3 p-3.5 rounded-xl border border-white/10 bg-[#0b0d13] overflow-x-auto text-[12px] font-mono whitespace-pre-wrap">
              {seg.kind === 'code' ? seg.text : '(이 부분을 표시하지 못했습니다)'}
            </pre>
          }
        >
          {renderSegment(seg, idx)}
        </ErrorBoundary>
      ))}
    </div>
  );
});

export const DiffBlock: React.FC<{
  diff: string;
  maxHeight?: string;
  onContextMenu?: (e: React.MouseEvent) => void;
}> = ({ diff, maxHeight = '300px', onContextMenu }) => {
  const lines = diff.split(/\r?\n/);
  return (
    <div
      onContextMenu={onContextMenu}
      className="rounded-lg border border-white/10 bg-[#090b10] font-mono text-[11.5px] overflow-auto"
      style={{ maxHeight }}
    >
      {lines.map((line, i) => {
        let cls = 'text-slate-400 px-3 py-0.5 whitespace-pre';
        if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('===')) {
          cls = 'text-slate-500 bg-[#191b24]/45 px-3 py-0.5 whitespace-pre font-semibold';
        } else if (line.startsWith('@@')) {
          cls = 'text-sky-400 bg-sky-500/10 px-3 py-0.5 whitespace-pre';
        } else if (line.startsWith('+')) {
          cls = 'text-emerald-300 bg-emerald-500/12 px-3 py-0.5 whitespace-pre';
        } else if (line.startsWith('-')) {
          cls = 'text-rose-300 bg-rose-500/12 px-3 py-0.5 whitespace-pre';
        }
        return (
          <div key={i} className={cls}>
            {line || ' '}
          </div>
        );
      })}
    </div>
  );
};

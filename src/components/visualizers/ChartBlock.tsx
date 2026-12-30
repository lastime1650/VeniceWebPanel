import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  LineChart,
  PieChart,
  Code2,
  Eye,
  Maximize2,
  Download,
  Copy,
  Check,
  AlertTriangle,
  X,
} from 'lucide-react';
import { safeCopyText, useContextMenu } from '../ContextMenu';
// 글래스 UI 판: 차트 유형 = GlassTabs, 도구 = 유리 버튼 묶음 (그리는 코드는 그대로)
import { GlassButton } from '../liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from '../liquid-glass/glass-button-group';
import { GlassTabs } from '../liquid-glass/glass-tabs';

export type SupportedChartType = 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'radar' | 'scatter';

export interface NormalizedChartSpec {
  type: SupportedChartType;
  title?: string;
  labels: string[];
  datasets: Array<{
    label: string;
    data: any[];
    backgroundColor?: string | string[];
    borderColor?: string | string[];
    fill?: boolean;
  }>;
  extraOptions?: Record<string, any>;
}

const PALETTE = [
  { border: '#818cf8', bg: 'rgba(129, 140, 248, 0.55)', area: 'rgba(129, 140, 248, 0.22)' },
  { border: '#38bdf8', bg: 'rgba(56, 189, 248, 0.55)', area: 'rgba(56, 189, 248, 0.22)' },
  { border: '#34d399', bg: 'rgba(52, 211, 153, 0.55)', area: 'rgba(52, 211, 153, 0.22)' },
  { border: '#fbbf24', bg: 'rgba(251, 191, 36, 0.55)', area: 'rgba(251, 191, 36, 0.22)' },
  { border: '#fb7185', bg: 'rgba(251, 113, 133, 0.55)', area: 'rgba(251, 113, 133, 0.22)' },
  { border: '#c084fc', bg: 'rgba(192, 132, 252, 0.55)', area: 'rgba(192, 132, 252, 0.22)' },
  { border: '#2dd4bf', bg: 'rgba(45, 212, 191, 0.55)', area: 'rgba(45, 212, 191, 0.22)' },
  { border: '#f472b6', bg: 'rgba(244, 114, 182, 0.55)', area: 'rgba(244, 114, 182, 0.22)' },
];

function normalizeChartType(raw?: string): SupportedChartType {
  const t = String(raw || 'bar').toLowerCase().trim();
  if (t === 'line') return 'line';
  if (t === 'area') return 'area';
  if (t === 'pie') return 'pie';
  if (t === 'doughnut' || t === 'donut') return 'doughnut';
  if (t === 'radar') return 'radar';
  if (t === 'scatter' || t === 'bubble') return 'scatter';
  return 'bar';
}

function toNumber(val: any): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '').replace(/[$,₩€£%\s,]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function parseChartSpec(rawCode: string): { spec: NormalizedChartSpec | null; error?: string } {
  try {
    const parsed = JSON.parse(rawCode.trim());
    if (!parsed || typeof parsed !== 'object') {
      return { spec: null, error: '유효한 JSON 객체 또는 배열이 필요합니다.' };
    }

    // Format A: Bare array of objects: [{ name: "Q1", sales: 100, profit: 40 }, ...]
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) return { spec: null, error: '빈 데이터 배열입니다.' };
      return { spec: normalizeRowsToChart(parsed, 'bar') };
    }

    const type = normalizeChartType(parsed.type || parsed.chartType);
    // Chart.js also allows a list of lines. Anything else (such as a { text } object) cannot be shown as it is.
    const rawTitle = parsed.title?.text ?? parsed.title ?? parsed.options?.plugins?.title?.text;
    const title = Array.isArray(rawTitle)
      ? rawTitle.filter((t) => typeof t === 'string').join(' ') || undefined
      : typeof rawTitle === 'string' || typeof rawTitle === 'number'
      ? String(rawTitle) || undefined
      : undefined;

    // Format B: Standard Chart.js { type, data: { labels, datasets }, options }
    if (parsed.data && !Array.isArray(parsed.data) && Array.isArray(parsed.data.datasets)) {
      const labels = Array.isArray(parsed.data.labels)
        ? parsed.data.labels.map(String)
        : parsed.data.datasets[0]?.data?.map((_: any, i: number) => `${i + 1}`) || [];
      return {
        spec: {
          type,
          title,
          labels,
          datasets: parsed.data.datasets.map((ds: any, idx: number) => ({
            label: ds.label || `Series ${idx + 1}`,
            data: Array.isArray(ds.data) ? ds.data : [],
            backgroundColor: ds.backgroundColor,
            borderColor: ds.borderColor,
            fill: ds.fill,
          })),
          extraOptions: parsed.options,
        },
      };
    }

    // Format C: Flat { type, title, labels, datasets }
    if (Array.isArray(parsed.datasets)) {
      const labels = Array.isArray(parsed.labels)
        ? parsed.labels.map(String)
        : parsed.datasets[0]?.data?.map((_: any, i: number) => `${i + 1}`) || [];
      return {
        spec: {
          type,
          title,
          labels,
          datasets: parsed.datasets.map((ds: any, idx: number) => ({
            label: ds.label || `Series ${idx + 1}`,
            data: Array.isArray(ds.data) ? ds.data : [],
            backgroundColor: ds.backgroundColor,
            borderColor: ds.borderColor,
            fill: ds.fill,
          })),
        },
      };
    }

    // Format D: Simplified { type, title, labels, values }
    if (Array.isArray(parsed.labels) && Array.isArray(parsed.values)) {
      return {
        spec: {
          type,
          title,
          labels: parsed.labels.map(String),
          datasets: [{ label: parsed.label || title || 'Value', data: parsed.values.map(toNumber) }],
        },
      };
    }

    // Format E: { type, title, data: [{ name, val1, val2 }, ...] }
    if (Array.isArray(parsed.data) && parsed.data.length > 0 && typeof parsed.data[0] === 'object') {
      return { spec: normalizeRowsToChart(parsed.data, type, title, parsed.xKey) };
    }

    return { spec: null, error: '지원되는 차트 JSON 구조를 찾지 못했습니다.' };
  } catch (err: any) {
    return { spec: null, error: err?.message || 'JSON 파싱 실패' };
  }
}

function normalizeRowsToChart(
  rows: Record<string, any>[],
  type: SupportedChartType,
  title?: string,
  xKeyHint?: string
): NormalizedChartSpec {
  const keys = Object.keys(rows[0] || {});
  const xKey =
    xKeyHint && keys.includes(xKeyHint)
      ? xKeyHint
      : keys.find((k) => /^(label|name|category|x|date|month|year|quarter|item|model)$/i.test(k)) ||
        keys.find((k) => typeof rows[0][k] === 'string') ||
        keys[0];

  const numericKeys = keys.filter(
    (k) =>
      k !== xKey &&
      rows.some((r) => typeof r[k] === 'number' || /^[-+]?[$₩€£]?\d[\d,.]*%?$/.test(String(r[k] ?? '').trim()))
  );

  const labels = rows.map((r, i) => String(r[xKey] ?? i + 1));
  const datasets = (numericKeys.length > 0 ? numericKeys : keys.filter((k) => k !== xKey)).map((k) => ({
    label: k,
    data: rows.map((r) => toNumber(r[k])),
  }));

  return { type, title, labels, datasets };
}

let chartJsPromise: Promise<any> | null = null;
function getChartJs() {
  if (!chartJsPromise) {
    chartJsPromise = import('chart.js/auto').then((m) => m.default);
  }
  return chartJsPromise;
}

const ChartCanvas: React.FC<{
  spec: NormalizedChartSpec;
  chartType: SupportedChartType;
  heightClass?: string;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}> = ({ spec, chartType, heightClass = 'h-[280px] sm:h-[320px]', canvasRef: externalRef }) => {
  const internalRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = externalRef || internalRef;

  useEffect(() => {
    let instance: any = null;
    let cancelled = false;

    (async () => {
      const Chart = await getChartJs();
      if (cancelled || !canvasRef.current) return;

      const isCircular = chartType === 'pie' || chartType === 'doughnut';
      const isArea = chartType === 'area';
      const actualType = isArea ? 'line' : chartType;

      const styledDatasets = spec.datasets.map((ds, idx) => {
        const pal = PALETTE[idx % PALETTE.length];
        if (isCircular) {
          return {
            ...ds,
            backgroundColor:
              ds.backgroundColor || ds.data.map((_: any, i: number) => PALETTE[i % PALETTE.length].bg),
            borderColor: ds.borderColor || '#0b0d13',
            borderWidth: 2,
          };
        }
        return {
          ...ds,
          backgroundColor: ds.backgroundColor || (isArea ? pal.area : pal.bg),
          borderColor: ds.borderColor || pal.border,
          borderWidth: actualType === 'line' || actualType === 'radar' ? 2.2 : 1.2,
          fill: isArea ? true : ds.fill ?? (actualType === 'radar'),
          tension: actualType === 'line' ? 0.32 : undefined,
          borderRadius: actualType === 'bar' ? 6 : undefined,
          pointRadius: actualType === 'line' ? 3.5 : undefined,
          pointHoverRadius: 5.5,
        };
      });

      const scales =
        isCircular || actualType === 'radar'
          ? actualType === 'radar'
            ? {
                r: {
                  grid: { color: 'rgba(255,255,255,0.08)' },
                  angleLines: { color: 'rgba(255,255,255,0.08)' },
                  pointLabels: { color: '#cbd5e1', font: { size: 11 } },
                  ticks: { color: '#64748b', backdropColor: 'transparent', font: { size: 10 } },
                },
              }
            : undefined
          : {
              x: {
                grid: { color: 'rgba(255,255,255,0.05)' },
                ticks: { color: '#94a3b8', font: { size: 11 } },
              },
              y: {
                grid: { color: 'rgba(255,255,255,0.07)' },
                ticks: { color: '#94a3b8', font: { size: 11 } },
                beginAtZero: true,
              },
            };

      instance = new Chart(canvasRef.current, {
        type: actualType,
        data: {
          labels: spec.labels,
          datasets: styledDatasets,
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 300 },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: {
              display: isCircular || spec.datasets.length > 1,
              position: 'bottom',
              labels: {
                color: '#cbd5e1',
                boxWidth: 11,
                padding: 14,
                font: { size: 11 },
              },
            },
            title: {
              display: Boolean(spec.title),
              text: spec.title,
              color: '#f1f5f9',
              font: { size: 13, weight: 600 },
              padding: { bottom: 12 },
            },
            tooltip: {
              backgroundColor: 'rgba(15, 19, 32, 0.96)',
              titleColor: '#f8fafc',
              bodyColor: '#cbd5e1',
              borderColor: 'rgba(129, 140, 248, 0.35)',
              borderWidth: 1,
              padding: 10,
              cornerRadius: 10,
            },
          },
          ...(scales ? { scales } : {}),
          ...(spec.extraOptions || {}),
        },
      });
    })();

    return () => {
      cancelled = true;
      if (instance) instance.destroy();
    };
  }, [spec, chartType, canvasRef]);

  return (
    <div className={`relative w-full ${heightClass} p-3 sm:p-4 bg-[#080a10]`}>
      <canvas ref={canvasRef} />
    </div>
  );
};

interface ChartBlockProps {
  code?: string;
  highlightedHtml?: string;
  directSpec?: NormalizedChartSpec;
  isStreaming?: boolean;
  compact?: boolean;
  onCodeContextMenu?: (e: React.MouseEvent, code: string, lang: string) => void;
}

export const ChartBlock: React.FC<ChartBlockProps> = ({
  code = '',
  highlightedHtml = '',
  directSpec,
  isStreaming = false,
  compact = false,
  onCodeContextMenu,
}) => {
  const { openContextMenu, copyText, showToast } = useContextMenu();
  const parsed = useMemo(() => {
    if (directSpec) return { spec: directSpec, error: undefined };
    return parseChartSpec(code);
  }, [code, directSpec]);

  const [chartType, setChartType] = useState<SupportedChartType>(parsed.spec?.type || 'bar');
  const [view, setView] = useState<'chart' | 'code'>('chart');
  const [fullscreen, setFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (parsed.spec?.type) setChartType(parsed.spec.type);
  }, [parsed.spec?.type]);

  const exportPng = () => {
    const src = canvasRef.current;
    if (!src) return;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#080a10';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `${(parsed.spec?.title || 'venice-chart').replace(/[^a-zA-Z0-9가-힣_-]+/g, '_')}.png`;
    a.click();
    showToast('차트 이미지를 PNG로 저장했습니다.', 'success');
  };

  const switchableTypes: Array<{ id: SupportedChartType; label: string }> = [
    { id: 'bar', label: '막대' },
    { id: 'line', label: '선' },
    { id: 'area', label: '영역' },
    { id: 'pie', label: '파이' },
    { id: 'doughnut', label: '도넛' },
    { id: 'radar', label: '레이더' },
  ];

  const handleContextMenu = (e: React.MouseEvent) => {
    if (view === 'code' && code && onCodeContextMenu) {
      onCodeContextMenu(e, code, 'chart');
      return;
    }
    openContextMenu(e, {
      title: parsed.spec?.title || '인터랙티브 차트',
      subtitle: `${chartType.toUpperCase()} · ${parsed.spec?.labels.length || 0} 항목`,
      items: [
        {
          label: '차트 유형 전환',
          icon: BarChart3,
          children: switchableTypes.map((t) => ({
            label: t.label,
            icon: t.id === 'pie' || t.id === 'doughnut' ? PieChart : t.id === 'line' || t.id === 'area' ? LineChart : BarChart3,
            checked: chartType === t.id,
            onSelect: () => setChartType(t.id),
          })),
        },
        {
          label: '전체화면 크게 보기',
          icon: Maximize2,
          disabled: !parsed.spec,
          onSelect: () => setFullscreen(true),
        },
        {
          label: 'PNG 이미지로 저장',
          icon: Download,
          disabled: !parsed.spec,
          onSelect: exportPng,
        },
        ...(code
          ? [
              { type: 'separator' as const },
              {
                label: view === 'chart' ? '원본 JSON 데이터 보기' : '차트 보기',
                icon: view === 'chart' ? Code2 : Eye,
                onSelect: () => setView((v) => (v === 'chart' ? 'code' : 'chart')),
              },
              {
                label: 'JSON 데이터 복사',
                icon: Copy,
                onSelect: () => copyText(code, '차트 데이터를 복사했습니다.'),
              },
            ]
          : []),
      ],
    });
  };

  if (!parsed.spec) {
    return (
      <div className="my-3 rounded-2xl border border-white/10 bg-[#0b0d13] overflow-hidden">
        <div className="px-3 py-2 bg-[#111524] border-b border-white/[0.07] flex items-center gap-2 text-xs text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{isStreaming ? '차트 데이터 스트리밍 중...' : `차트 파싱 실패: ${parsed.error}`}</span>
        </div>
        {code && (
          <pre className="p-3 overflow-x-auto text-[12px] font-mono m-0">
            <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml || code }} />
          </pre>
        )}
      </div>
    );
  }

  return (
    <>
      <div
        onContextMenu={handleContextMenu}
        className={`${
          compact ? '' : 'my-3 rounded-2xl border border-emerald-400/25 shadow-lg shadow-black/30'
        } overflow-hidden bg-[#0b0d13]`}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#111524] border-b border-white/[0.08] flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {!compact && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/18 border border-emerald-400/30 text-[10.5px] font-mono font-semibold text-emerald-200">
                <BarChart3 className="w-3 h-3" /> Chart
              </span>
            )}
            {parsed.spec.type !== 'scatter' && (
              <GlassTabs
                aria-label="차트 유형"
                size="sm"
                // JSON 을 보는 동안엔 고른 것이 없음 (원래처럼)
                value={view === 'chart' ? chartType : null}
                onValueChange={(id) => {
                  setView('chart');
                  setChartType(id);
                }}
                options={switchableTypes.map((t) => ({ value: t.id, label: t.label }))}
                highlightClassName="bg-white/90 dark:bg-indigo-500/45"
              />
            )}
          </div>

          <GlassButtonGroup size="sm" material="clear" aria-label="차트 도구">
            {code && (
              <GlassButtonGroupItem onClick={() => setView((v) => (v === 'chart' ? 'code' : 'chart'))}>
                {view === 'chart' ? <Code2 /> : <Eye />}
                {view === 'chart' ? 'JSON' : '차트'}
              </GlassButtonGroupItem>
            )}
            <GlassButtonGroupItem onClick={exportPng} title="PNG 저장">
              <Download className="text-emerald-300" /> PNG
            </GlassButtonGroupItem>
            <GlassButtonGroupItem onClick={() => setFullscreen(true)} aria-label="전체화면" title="전체화면" className="px-0">
              <Maximize2 />
            </GlassButtonGroupItem>
            {code && (
              <GlassButtonGroupItem
                onClick={async () => {
                  const ok = await safeCopyText(code);
                  if (ok) {
                    setCopied(true);
                    showToast('차트 데이터를 복사했습니다.', 'success');
                    setTimeout(() => setCopied(false), 1200);
                  }
                }}
                aria-label="데이터 복사"
                title="데이터 복사"
                className="px-0"
              >
                {copied ? <Check className="text-emerald-400" /> : <Copy />}
              </GlassButtonGroupItem>
            )}
          </GlassButtonGroup>
        </div>

        {view === 'chart' ? (
          <ChartCanvas spec={parsed.spec} chartType={chartType} canvasRef={canvasRef} />
        ) : (
          <pre className="p-3.5 overflow-x-auto text-[12px] font-mono m-0 max-h-[380px]">
            <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml || code }} />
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
              className="w-full max-w-5xl h-[86dvh] rounded-2xl bg-[#0d1018] border border-white/15 shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#111524] flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-200">{parsed.spec.title || 'Interactive Chart'}</span>
                <div className="flex items-center gap-2">
                  <GlassButton size="sm" onClick={exportPng} iconPosition="start" icon={<Download />}>
                    PNG
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    onClick={() => setFullscreen(false)}
                    aria-label="닫기"
                    icon={<X />}
                    className="w-8 !px-0"
                  />
                </div>
              </div>
              <div className="flex-1 min-h-0 flex flex-col">
                <ChartCanvas spec={parsed.spec} chartType={chartType} heightClass="flex-1 h-full" />
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

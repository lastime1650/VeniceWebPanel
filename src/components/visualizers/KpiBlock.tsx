import React, { useMemo, useState } from 'react';
import {
  Activity,
  TrendingUp,
  TrendingDown,
  Minus,
  Code2,
  Eye,
  Copy,
  Check,
} from 'lucide-react';
import { safeCopyText, useContextMenu } from '../ContextMenu';
// 글래스 UI 판: 카드/원본 = GlassTabs, 복사 = 유리 버튼, 지표 타일 = 색 위의 작은 GlassCard (지표 그리기는 그대로)
import { GlassButton } from '../liquid-glass/glass-button';
import { GlassCard } from '../liquid-glass/glass-card';
import { GlassTabs } from '../liquid-glass/glass-tabs';

interface KpiItem {
  label: string;
  value: string;
  delta?: string;
  trend?: 'up' | 'down' | 'neutral';
  subtitle?: string;
  progress?: number;
  sparkline?: number[];
  accent?: string;
}

/** Model output: only text and numbers can be shown. An object given to React would stop the whole page. */
function asText(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v;
    if ((typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean') return String(v);
  }
  return undefined;
}

function inferTrend(delta?: unknown, explicit?: unknown): 'up' | 'down' | 'neutral' {
  if (explicit === 'up' || explicit === 'positive') return 'up';
  if (explicit === 'down' || explicit === 'negative') return 'down';
  const s = asText(delta)?.trim();
  if (!s) return 'neutral';
  if (s.startsWith('+') || s.includes('▲') || s.includes('↑')) return 'up';
  if (s.startsWith('-') || s.includes('▼') || s.includes('↓')) return 'down';
  return 'neutral';
}

function parseKpiItems(raw: string): { title?: string; items: KpiItem[] } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Try JSON first
  try {
    const data = JSON.parse(trimmed);
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.metrics)
      ? data.metrics
      : Array.isArray(data?.kpis)
      ? data.kpis
      : null;

    if (list) {
      const items: KpiItem[] = list
        .filter((x: any) => x && typeof x === 'object')
        .map((x: any) => ({
          label: asText(x.label, x.name, x.title) ?? 'Metric',
          value: asText(x.value, x.val) ?? '-',
          delta: asText(x.delta, x.change),
          trend: inferTrend(x.delta ?? x.change, x.trend),
          subtitle: asText(x.subtitle, x.note, x.description),
          progress: typeof x.progress === 'number' ? Math.max(0, Math.min(100, x.progress)) : undefined,
          sparkline: Array.isArray(x.sparkline) ? x.sparkline.map(Number).filter(Number.isFinite) : undefined,
        }));
      if (items.length > 0) return { title: asText(data?.title), items };
    }

    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const entries = Object.entries(data).filter(([k]) => k !== 'title');
      if (entries.length > 0) {
        return {
          title: typeof data.title === 'string' ? data.title : undefined,
          items: entries.map(([k, v]) =>
            v && typeof v === 'object'
              ? {
                  label: k,
                  value: asText((v as any).value) ?? '-',
                  delta: asText((v as any).delta),
                  trend: inferTrend((v as any).delta, (v as any).trend),
                  subtitle: asText((v as any).subtitle),
                  progress: typeof (v as any).progress === 'number' ? (v as any).progress : undefined,
                }
              : { label: k, value: String(v), trend: 'neutral' }
          ),
        };
      }
    }
  } catch {
    // Fallback: simple line format "Label: Value | +12% | subtitle"
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    const items: KpiItem[] = [];
    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx <= 0) continue;
      const label = line.slice(0, colonIdx).replace(/^[-*]\s*/, '').trim();
      const rest = line.slice(colonIdx + 1).trim();
      const parts = rest.split('|').map((p) => p.trim());
      if (!label || !parts[0]) continue;
      items.push({
        label,
        value: parts[0],
        delta: parts[1] || undefined,
        trend: inferTrend(parts[1]),
        subtitle: parts[2] || undefined,
      });
    }
    if (items.length > 0) return { items };
  }
  return null;
}

const MiniSparkline: React.FC<{ values: number[]; trend: 'up' | 'down' | 'neutral' }> = ({
  values,
  trend,
}) => {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 120;
  const h = 28;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const stroke = trend === 'down' ? '#fb7185' : trend === 'up' ? '#34d399' : '#818cf8';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-7 overflow-visible mt-1">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
};

interface KpiBlockProps {
  code: string;
  highlightedHtml: string;
}

export const KpiBlock: React.FC<KpiBlockProps> = ({ code, highlightedHtml }) => {
  const { openContextMenu, copyText, showToast } = useContextMenu();
  const parsed = useMemo(() => parseKpiItems(code), [code]);
  const [view, setView] = useState<'cards' | 'code'>('cards');
  const [copied, setCopied] = useState(false);

  if (!parsed) {
    return (
      <pre className="my-3 p-3.5 rounded-xl border border-white/10 bg-[#0b0d13] overflow-x-auto text-[12px] font-mono">
        <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml || code }} />
      </pre>
    );
  }

  return (
    <div
      onContextMenu={(e) =>
        openContextMenu(e, {
          title: parsed.title || 'KPI 지표 보드',
          subtitle: `${parsed.items.length}개 지표`,
          items: [
            {
              label: view === 'cards' ? '원본 데이터 보기' : 'KPI 카드 보기',
              icon: view === 'cards' ? Code2 : Eye,
              onSelect: () => setView((v) => (v === 'cards' ? 'code' : 'cards')),
            },
            {
              label: '전체 지표 텍스트 복사',
              icon: Copy,
              onSelect: () =>
                copyText(
                  parsed.items.map((it) => `${it.label}: ${it.value}${it.delta ? ` (${it.delta})` : ''}`).join('\n'),
                  '지표 요약을 복사했습니다.'
                ),
            },
            {
              label: '원본 JSON 복사',
              icon: Copy,
              onSelect: () => copyText(code, '원본 데이터를 복사했습니다.'),
            },
          ],
        })
      }
      className="my-3 rounded-2xl overflow-hidden border border-violet-400/25 bg-[#0b0d13] shadow-lg shadow-black/30"
    >
      <div className="px-3 py-2 bg-[#111524] border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/20 border border-violet-400/30 text-[10.5px] font-mono font-semibold text-violet-200 shrink-0">
            <Activity className="w-3 h-3" /> Metrics
          </span>
          {parsed.title && <span className="text-xs font-semibold text-slate-200 truncate">{parsed.title}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <GlassTabs
            aria-label="지표 보기"
            size="sm"
            value={view}
            onValueChange={(v) => setView(v)}
            options={[
              { value: 'cards', icon: <Eye />, label: '카드' },
              { value: 'code', icon: <Code2 />, label: '원본' },
            ]}
            highlightClassName="bg-white/90 dark:bg-indigo-500/45"
          />
          <GlassButton
            size="sm"
            onClick={() => {
              void (async () => {
                const ok = await safeCopyText(
                  parsed.items.map((it) => `${it.label}: ${it.value}${it.delta ? ` (${it.delta})` : ''}`).join('\n')
                );
                if (ok) {
                  setCopied(true);
                  showToast('지표를 복사했습니다.', 'success');
                  setTimeout(() => setCopied(false), 1200);
                }
              })();
            }}
            aria-label="복사"
            title="복사"
            icon={copied ? <Check className="text-emerald-400" /> : <Copy />}
            className="w-8 !px-0"
          />
        </div>
      </div>

      {view === 'cards' ? (
        <div className="p-3 sm:p-4 grid grid-cols-1 xs:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3 bg-[#090b10]">
          {parsed.items.map((item, idx) => (
            <GlassCard
              key={idx}
              role="group"
              aria-label={item.label}
              onContextMenu={(e) =>
                openContextMenu(e, {
                  title: item.label,
                  subtitle: item.value,
                  items: [
                    {
                      label: '값 복사',
                      icon: Copy,
                      onSelect: () => copyText(item.value, `${item.label} 값을 복사했습니다.`),
                    },
                    {
                      label: '항목 전체 복사',
                      icon: Copy,
                      onSelect: () =>
                        copyText(
                          `${item.label}: ${item.value}${item.delta ? ` (${item.delta})` : ''}`,
                          '항목을 복사했습니다.'
                        ),
                    },
                  ],
                })
              }
              className="rounded-2xl p-3 flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400 leading-snug">{item.label}</span>
                {item.delta && (
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold shrink-0 ${
                      item.trend === 'up'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                        : item.trend === 'down'
                        ? 'bg-rose-500/15 text-rose-300 border border-rose-500/25'
                        : 'bg-[#383a42]/45 text-slate-300 border border-white/10'
                    }`}
                  >
                    {item.trend === 'up' ? (
                      <TrendingUp className="w-2.5 h-2.5" />
                    ) : item.trend === 'down' ? (
                      <TrendingDown className="w-2.5 h-2.5" />
                    ) : (
                      <Minus className="w-2.5 h-2.5" />
                    )}
                    {item.delta}
                  </span>
                )}
              </div>

              <div className="text-xl sm:text-2xl font-bold text-slate-50 font-mono tabular-nums tracking-tight">
                {item.value}
              </div>

              {item.sparkline && item.sparkline.length >= 2 && (
                <MiniSparkline values={item.sparkline} trend={item.trend || 'neutral'} />
              )}

              {item.progress !== undefined && (
                <div className="space-y-1 pt-0.5">
                  <div className="h-1.5 w-full rounded-full bg-[#383a42]/45 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-400"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 text-right">{item.progress}%</div>
                </div>
              )}

              {item.subtitle && <div className="text-[11px] text-slate-500 leading-snug">{item.subtitle}</div>}
            </GlassCard>
          ))}
        </div>
      ) : (
        <pre className="p-3.5 overflow-x-auto text-[12px] font-mono m-0 max-h-[360px]">
          <code className="hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml || code }} />
        </pre>
      )}
    </div>
  );
};

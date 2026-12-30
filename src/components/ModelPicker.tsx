import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Search,
  Eye,
  Film,
  Mic,
  Wrench,
  Brain,
  Lock,
  Flame,
  Code2,
  Globe,
  Check,
  Copy,
  X,
} from 'lucide-react';
import type { VeniceModel } from '../types';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판 (src/glass/ 겹침층): 고르는 버튼 = GlassPopoverTrigger, 목록 판 = 그 버튼이 펼쳐지는 GlassPopover,
// 검색 = GlassInput, 필터 = GlassTabs (모델 목록은 촘촘한 목록이라 평범한 행)
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverTrigger,
} from './liquid-glass/glass-popover';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassTabs } from './liquid-glass/glass-tabs';

interface ModelPickerProps {
  models: VeniceModel[];
  selectedId: string;
  onSelect: (id: string) => void;
  mode?: 'chat' | 'agent';
}

type FilterKey = 'all' | 'uncensored' | 'code' | 'vision' | 'av' | 'tools' | 'private';

function isUncensoredModel(m: VeniceModel): boolean {
  const id = m.id.toLowerCase();
  const traits = m.model_spec?.traits || [];
  return (
    id.includes('uncensored') ||
    id.includes('dolphin') ||
    id.includes('venice') ||
    traits.some((t) => t.toLowerCase().includes('uncensored')) ||
    m.model_spec?.privacy === 'private'
  );
}

function formatCtx(tokens?: number): string {
  if (!tokens) return '';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(tokens / 1000)}K`;
}

export const ModelPicker: React.FC<ModelPickerProps> = ({
  models,
  selectedId,
  onSelect,
  mode = 'chat',
}) => {
  const { openContextMenu, copyText } = useContextMenu();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>(mode === 'agent' ? 'tools' : 'all');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFilter(mode === 'agent' ? 'tools' : 'all');
  }, [mode]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selected = useMemo(
    () => models.find((m) => m.id === selectedId) || models[0],
    [models, selectedId]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models
      .filter((m) => !m.model_spec?.offline)
      .filter((m) => {
        const caps = m.model_spec?.capabilities || {};
        if (filter === 'uncensored' && !isUncensoredModel(m)) return false;
        if (filter === 'code' && !caps.optimizedForCode && !m.id.toLowerCase().includes('cod')) return false;
        if (filter === 'vision' && !caps.supportsVision) return false;
        if (filter === 'av' && !caps.supportsVideoInput && !caps.supportsAudioInput) return false;
        if (filter === 'tools' && !caps.supportsFunctionCalling) return false;
        if (filter === 'private' && m.model_spec?.privacy !== 'private') return false;
        if (!q) return true;
        return (
          m.id.toLowerCase().includes(q) ||
          (m.model_spec?.name || '').toLowerCase().includes(q) ||
          (m.model_spec?.description || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.id === selectedId) return -1;
        if (b.id === selectedId) return 1;
        if (mode === 'agent') {
          const aScore = (a.model_spec?.capabilities?.supportsFunctionCalling ? 2 : 0) + (a.model_spec?.capabilities?.optimizedForCode ? 1 : 0);
          const bScore = (b.model_spec?.capabilities?.supportsFunctionCalling ? 2 : 0) + (b.model_spec?.capabilities?.optimizedForCode ? 1 : 0);
          if (aScore !== bScore) return bScore - aScore;
        }
        return (a.model_spec?.name || a.id).localeCompare(b.model_spec?.name || b.id);
      });
  }, [models, query, filter, selectedId, mode]);

  const caps = selected?.model_spec?.capabilities || {};

  const filterTabs: Array<{ id: FilterKey; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'uncensored', label: 'Uncensored' },
    { id: 'tools', label: 'Tools/Agent' },
    { id: 'code', label: 'Code' },
    { id: 'vision', label: 'Vision' },
    { id: 'av', label: 'Video/Audio' },
    { id: 'private', label: 'Private' },
  ];

  const handleModelContextMenu = (e: React.MouseEvent, m: VeniceModel) => {
    const priceIn = m.model_spec?.pricing?.input?.usd;
    const priceOut = m.model_spec?.pricing?.output?.usd;
    openContextMenu(e, {
      title: m.model_spec?.name || m.id,
      subtitle: priceIn !== undefined ? `${m.id} · $${priceIn}/$${priceOut}` : m.id,
      items: [
        {
          label: '이 모델 선택',
          icon: Check,
          checked: m.id === selectedId,
          onSelect: () => {
            onSelect(m.id);
            setOpen(false);
          },
        },
        { type: 'separator' },
        {
          label: '모델 ID 복사',
          icon: Copy,
          onSelect: () => copyText(m.id, `모델 ID(${m.id})를 복사했습니다.`),
        },
        {
          label: '모델 이름 복사',
          icon: Copy,
          onSelect: () => copyText(m.model_spec?.name || m.id, '모델 이름을 복사했습니다.'),
        },
      ],
    });
  };

  // 글래스 UI 판: 버튼이 펼쳐져 목록 판이 되는 GlassPopover (열림 상태는 그대로 open — 바깥 누름·Esc 도 setOpen(false))
  return (
    <div ref={containerRef} data-keep className="relative min-w-0 flex-1 sm:flex-initial lg:flex-[1_1_190px] lg:max-w-max">
      <GlassPopover open={open} onOpenChange={setOpen}>
        <GlassPopoverTrigger
          onContextMenu={(e) => selected && handleModelContextMenu(e, selected)}
          className="!h-11 !justify-between !shrink gap-2 !pl-4 !pr-3 text-left w-full max-w-full sm:max-w-[340px] lg:max-w-[420px] min-w-0 [&>span:last-child]:min-w-0 [&>span:last-child]:flex-1 [&>span:last-child]:!gap-2"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[12px] sm:text-[12.5px] font-semibold text-slate-100 truncate">
                {selected?.model_spec?.name || selected?.id || 'Select Model'}
              </span>
              {selected?.model_spec?.privacy === 'private' && (
                <span className="hidden xs:inline-block sm:inline-block px-1.5 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 shrink-0">
                  Private
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-normal text-slate-400 mt-0.5">
              <span className="font-mono truncate">{selected?.id}</span>
              {caps.supportsVision && <Eye className="!w-3 !h-3 text-sky-400 shrink-0" />}
              {caps.supportsVideoInput && <Film className="!w-3 !h-3 text-violet-400 shrink-0" />}
              {caps.supportsAudioInput && <Mic className="!w-3 !h-3 text-amber-400 shrink-0" />}
              {caps.supportsFunctionCalling && <Wrench className="!w-3 !h-3 text-emerald-400 shrink-0" />}
              {caps.supportsReasoning && <Brain className="!w-3 !h-3 text-indigo-400 shrink-0" />}
            </div>
          </div>
          <ChevronDown className={`text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </GlassPopoverTrigger>

        {/* 폰: 뒤를 어둡게 (누르면 닫힘) */}
        {open && (
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-xs z-40 sm:hidden"
            onClick={() => setOpen(false)}
          />
        )}

        <GlassPopoverContent
          over="edge"
          side="bottom"
          align="start"
          className="!w-[470px] !max-w-[calc(100vw-1.5rem)] !p-2.5"
        >
          {/* 검색 (40 px 줄) + 폰의 닫기 */}
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <GlassInput
                type="text"
                autoFocus
                value={query}
                onValueChange={(v: string) => setQuery(v)}
                placeholder="Search 130+ Venice models..."
                aria-label="모델 검색"
                clearLabel="지우기"
                start={<Search />}
                className="w-full"
                inputClassName="text-xs"
              />
            </div>
            <GlassPopoverClose aria-label="닫기" className="sm:hidden w-10 !px-0">
              <X />
            </GlassPopoverClose>
          </div>

          {/* 필터: 렌즈가 오가는 GlassTabs (넘치면 옆으로 밀어서) */}
          <div className="overflow-x-auto no-scrollbar -mx-0.5 px-0.5">
            <GlassTabs
              aria-label="모델 필터"
              size="sm"
              value={filter}
              onValueChange={(v) => setFilter(v)}
              options={filterTabs.map((t) => ({ value: t.id, label: t.label }))}
              highlightClassName="bg-white/90 dark:bg-indigo-500/45"
            />
          </div>

          {/* 모델 목록: 촘촘한 목록이라 평범한 행 + 부드러운 둥근 강조 */}
          <div className="min-h-0 max-h-[55dvh] sm:max-h-[380px] overflow-y-auto -mx-1 px-1 space-y-0.5">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No matching models found.</div>
            ) : (
              filtered.map((m) => {
                const c = m.model_spec?.capabilities || {};
                const active = m.id === selectedId;
                const priceIn = m.model_spec?.pricing?.input?.usd;
                const priceOut = m.model_spec?.pricing?.output?.usd;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onSelect(m.id);
                      setOpen(false);
                    }}
                    onContextMenu={(e) => handleModelContextMenu(e, m)}
                    className={`w-full px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                      active ? 'bg-indigo-500/20 ring-1 ring-inset ring-indigo-300/25' : 'hover:bg-[#33353d]/45'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[12.5px] font-semibold text-slate-100 truncate">
                          {m.model_spec?.name || m.id}
                        </span>
                        {m.model_spec?.privacy === 'private' && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-300">
                            <Lock className="w-2.5 h-2.5" /> Private
                          </span>
                        )}
                        {m.id.toLowerCase().includes('uncensored') && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 rounded-full text-[10px] bg-rose-500/15 text-rose-300">
                            <Flame className="w-2.5 h-2.5" /> Uncensored
                          </span>
                        )}
                        {c.optimizedForCode && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 rounded-full text-[10px] bg-cyan-500/15 text-cyan-300">
                            <Code2 className="w-2.5 h-2.5" /> Code
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">{m.id}</div>
                      <div className="flex items-center gap-2 flex-wrap mt-1.5 text-[10px] text-slate-400">
                        {m.model_spec?.availableContextTokens && (
                          <span className="px-1.5 rounded-full bg-[#2e3038]/45 font-mono">
                            {formatCtx(m.model_spec.availableContextTokens)} ctx
                          </span>
                        )}
                        {c.supportsVision && (
                          <span className="inline-flex items-center gap-0.5 text-sky-300">
                            <Eye className="w-2.5 h-2.5" /> Image
                          </span>
                        )}
                        {c.supportsVideoInput && (
                          <span className="inline-flex items-center gap-0.5 text-violet-300">
                            <Film className="w-2.5 h-2.5" /> Video
                          </span>
                        )}
                        {c.supportsAudioInput && (
                          <span className="inline-flex items-center gap-0.5 text-amber-300">
                            <Mic className="w-2.5 h-2.5" /> Audio
                          </span>
                        )}
                        {c.supportsFunctionCalling && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-300">
                            <Wrench className="w-2.5 h-2.5" /> Tools
                          </span>
                        )}
                        {c.supportsReasoning && (
                          <span className="inline-flex items-center gap-0.5 text-indigo-300">
                            <Brain className="w-2.5 h-2.5" /> Think
                          </span>
                        )}
                        {c.supportsWebSearch && (
                          <span className="inline-flex items-center gap-0.5 text-teal-300">
                            <Globe className="w-2.5 h-2.5" /> Web
                          </span>
                        )}
                        {priceIn !== undefined && (
                          <span className="ml-auto font-mono text-slate-500">
                            ${priceIn}/${priceOut}
                          </span>
                        )}
                      </div>
                    </div>
                    {active && <Check className="w-4 h-4 text-indigo-300 shrink-0 mt-1" />}
                  </button>
                );
              })
            )}
          </div>
        </GlassPopoverContent>
      </GlassPopover>
    </div>
  );
};

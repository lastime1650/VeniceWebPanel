import React, { useEffect, useRef, useState } from 'react';
import {
  Swords,
  Send,
  Square,
  Plus,
  X,
  Copy,
  Check,
  Clock,
  Flame,
  ArrowRight,
  Loader2,
  Brain,
} from 'lucide-react';
import { api, streamChat } from '../api';
import type { PublicSettings, VeniceModel } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판 (src/glass/ 겹침층): 프롬프트 방식 = GlassTabs, 모델 고르기 = GlassSelect, 모델 추가·빼기 = GlassButton,
// 결과 동작 = GlassButtonGroup, 동시 비교 = 이 화면의 GlassActionButton, 중지 = 빨간 유리 버튼
import { GlassActionButton } from './liquid-glass/glass-action-button';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from './liquid-glass/glass-button-group';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassTabs } from './liquid-glass/glass-tabs';

interface ArenaViewProps {
  textModels: VeniceModel[];
  settings: PublicSettings;
  onContinueInChat: (prompt: string) => void;
}

interface ArenaSlot {
  slotId: string;
  modelId: string;
  runId: string | null;
  status: 'idle' | 'streaming' | 'done' | 'error';
  content: string;
  reasoning: string;
  elapsedMs: number;
  tokens: number;
  error: string;
}

export const ArenaView: React.FC<ArenaViewProps> = ({ textModels, settings, onContinueInChat }) => {
  const { copyText } = useContextMenu();
  const [prompt, setPrompt] = useState('');
  const [uncensoredDirect, setUncensoredDirect] = useState(!settings.includeVeniceSystemPrompt);
  const [slots, setSlots] = useState<ArenaSlot[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (slots.length > 0 || textModels.length === 0) return;
    const m1 = settings.defaultChatModel || textModels[0]?.id || '';
    const m2 =
      textModels.find((m) => m.id !== m1 && m.model_spec?.capabilities?.supportsReasoning)?.id ||
      textModels.find((m) => m.id !== m1)?.id ||
      m1;
    setSlots([
      { slotId: 'slot-1', modelId: m1, runId: null, status: 'idle', content: '', reasoning: '', elapsedMs: 0, tokens: 0, error: '' },
      { slotId: 'slot-2', modelId: m2, runId: null, status: 'idle', content: '', reasoning: '', elapsedMs: 0, tokens: 0, error: '' },
    ]);
  }, [textModels, settings.defaultChatModel, slots.length]);

  const isRunning = slots.some((s) => s.status === 'streaming');

  const handleRunArena = async () => {
    const q = prompt.trim();
    if (!q || isRunning || slots.length === 0) return;

    const currentSlots = slots.map((s) => ({
      ...s,
      runId: `arena_${Date.now().toString(36)}_${s.slotId}`,
      status: 'streaming' as const,
      content: '',
      reasoning: '',
      elapsedMs: 0,
      tokens: 0,
      error: '',
    }));
    setSlots(currentSlots);

    await Promise.all(
      currentSlots.map(async (slot) => {
        const started = Date.now();
        const modelObj = textModels.find((m) => m.id === slot.modelId);
        let accContent = '';
        let accReasoning = '';
        let totalTok = 0;

        try {
          await streamChat(
            {
              runId: slot.runId,
              mode: 'chat',
              model: slot.modelId,
              messages: [{ role: 'user', content: q }],
              temperature: 0.5,
              modelCapabilities: modelObj?.model_spec?.capabilities || {},
              veniceParameters: {
                include_venice_system_prompt: !uncensoredDirect,
              },
            },
            (event, data) => {
              if (event === 'delta') {
                accContent += data.text || '';
                setSlots((prev) =>
                  prev.map((x) =>
                    x.slotId === slot.slotId
                      ? { ...x, content: accContent, elapsedMs: Date.now() - started }
                      : x
                  )
                );
              } else if (event === 'reasoning') {
                accReasoning += data.text || '';
                setSlots((prev) =>
                  prev.map((x) =>
                    x.slotId === slot.slotId
                      ? { ...x, reasoning: accReasoning, elapsedMs: Date.now() - started }
                      : x
                  )
                );
              } else if (event === 'usage') {
                totalTok = data.total_tokens || 0;
              } else if (event === 'error') {
                throw new Error(data.message || 'Stream error');
              }
            }
          );
          setSlots((prev) =>
            prev.map((x) =>
              x.slotId === slot.slotId
                ? { ...x, status: 'done', elapsedMs: Date.now() - started, tokens: totalTok, runId: null }
                : x
            )
          );
        } catch (err: any) {
          setSlots((prev) =>
            prev.map((x) =>
              x.slotId === slot.slotId
                ? {
                    ...x,
                    status: 'error',
                    error: err?.message || 'Error',
                    elapsedMs: Date.now() - started,
                    runId: null,
                  }
                : x
            )
          );
        }
      })
    );
  };

  const handleAbortAll = async () => {
    await Promise.all(slots.filter((s) => s.runId).map((s) => api.abortRun(s.runId!).catch(() => {})));
  };

  // 글래스 UI 판: Enter 로 보내도 '동시 비교' 유리 버튼을 눌러 같은 움직임(방울이 녹아듦 → 진행 → 완료)이 보이게.
  // 버튼이 쉬는 중이 아니면(진행·완료 표시 중) 원래처럼 바로 실행 (진행 중이면 handleRunArena 가 스스로 멈춤).
  const runWrapRef = useRef<HTMLSpanElement>(null);
  const runFromKeyboard = () => {
    const btn = runWrapRef.current?.querySelector('button');
    if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') btn.click();
    else handleRunArena();
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#0a0b0f] overflow-hidden">
      <header className="px-3.5 sm:px-6 py-2.5 border-b border-white/[0.08] bg-[#0d1018] flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div className="flex items-center gap-2">
          <Swords className="w-4 h-4 text-amber-400" />
          <h2 className="text-sm font-bold text-slate-100">Model Arena — 다중 모델 동시 비교</h2>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* 40 px 한 줄: 시스템 프롬프트 방식(두 갈래 = 렌즈가 오가는 GlassTabs) + 모델 추가 */}
          <GlassTabs
            aria-label="Venice 시스템 프롬프트 사용 방식"
            value={uncensoredDirect ? 'direct' : 'venice'}
            onValueChange={(v) => setUncensoredDirect(v === 'direct')}
            options={[
              { value: 'venice', label: 'Venice Prompt' },
              { value: 'direct', label: 'Direct Uncensored', icon: <Flame className="text-emerald-300" /> },
            ]}
            highlightClassName="bg-white/90 dark:bg-indigo-500/45"
          />
          {slots.length < 3 && (
            <GlassButton
              icon={<Plus />}
              iconPosition="start"
              disabled={isRunning}
              onClick={() => {
                const used = new Set(slots.map((s) => s.modelId));
                const nextModel = textModels.find((m) => !used.has(m.id))?.id || textModels[0]?.id || '';
                setSlots((prev) => [
                  ...prev,
                  {
                    slotId: `slot-${Date.now()}`,
                    modelId: nextModel,
                    runId: null,
                    status: 'idle',
                    content: '',
                    reasoning: '',
                    elapsedMs: 0,
                    tokens: 0,
                    error: '',
                  },
                ]);
              }}
            >
              모델 추가 (최대 3)
            </GlassButton>
          )}
        </div>
      </header>

      {/* Side-by-Side Comparison Columns */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
        <div
          className={`grid grid-cols-1 gap-3 h-full ${
            slots.length >= 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
          }`}
        >
          {slots.map((slot, idx) => (
            <div
              key={slot.slotId}
              className="flex flex-col rounded-2xl bg-[#11141e] border border-white/[0.08] overflow-hidden min-h-[320px]"
            >
              {/* 머리: 번호 + 모델 고르기(GlassSelect, 48 px 줄) + 슬롯 빼기 */}
              <div className="px-3 py-2.5 border-b border-white/[0.07] bg-[#0e111b] flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 text-[10px] font-mono font-semibold shrink-0">
                  #{idx + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <GlassSelect
                    label={<span className="sr-only">{`#${idx + 1} 모델`}</span>}
                    value={slot.modelId}
                    disabled={isRunning}
                    placeholder="모델 선택"
                    onValueChange={(v) => {
                      if (!v) return;
                      setSlots((prev) => prev.map((x) => (x.slotId === slot.slotId ? { ...x, modelId: v } : x)));
                    }}
                    options={textModels.map((m) => ({ value: m.id, label: m.model_spec?.name || m.id }))}
                    className="w-full !gap-0 [&_button]:text-[13px]"
                  />
                </div>
                {slots.length > 2 && !isRunning && (
                  <GlassButton
                    size="lg"
                    aria-label={`#${idx + 1} 모델 슬롯 빼기`}
                    title="이 슬롯 빼기"
                    icon={<X />}
                    onClick={() => setSlots((prev) => prev.filter((x) => x.slotId !== slot.slotId))}
                    className="w-12 !px-0 shrink-0"
                  />
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                {slot.reasoning && (
                  <details className="rounded-xl bg-[#0a0d16] border border-indigo-400/20 px-2.5 py-1.5 text-[11px] text-slate-400">
                    <summary className="cursor-pointer inline-flex items-center gap-1 text-indigo-300 font-medium">
                      <Brain className="w-3 h-3" /> Thinking ({slot.reasoning.length}자)
                    </summary>
                    <div className="mt-1.5 whitespace-pre-wrap">{slot.reasoning}</div>
                  </details>
                )}

                {slot.status === 'idle' ? (
                  <div className="py-16 text-center text-xs text-slate-400">
                    아래 입력창에서 프롬프트를 전송하면 동시에 스트리밍 비교가 시작됩니다.
                  </div>
                ) : slot.error ? (
                  <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300">
                    {slot.error}
                  </div>
                ) : slot.content ? (
                  <MarkdownRenderer content={slot.content} isStreaming={slot.status === 'streaming'} />
                ) : (
                  <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-400" /> 응답 대기 중...
                  </div>
                )}
              </div>

              {/* 바닥: 시간·토큰 + 결과 동작 (복사 · 이어가기 = 한 몸의 GlassButtonGroup) */}
              <div className="px-3 py-1.5 border-t border-white/[0.06] bg-[#0c0f18] flex items-center justify-between gap-2 min-h-11 text-[10.5px] text-slate-400">
                <div className="flex items-center gap-2 font-mono">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {(slot.elapsedMs / 1000).toFixed(1)}s
                  </span>
                  {slot.tokens > 0 && <span>{slot.tokens.toLocaleString()}t</span>}
                </div>
                {slot.content && (
                  <GlassButtonGroup size="sm" material="clear" aria-label={`#${idx + 1} 응답 동작`}>
                    <GlassButtonGroupItem
                      onClick={() => {
                        copyText(slot.content, '응답을 복사했습니다.');
                        setCopiedId(slot.slotId);
                        setTimeout(() => setCopiedId(null), 1200);
                      }}
                      className="gap-1.5"
                    >
                      {copiedId === slot.slotId ? <Check className="text-emerald-400" /> : <Copy />}
                      복사
                    </GlassButtonGroupItem>
                    <GlassButtonGroupSeparator />
                    <GlassButtonGroupItem
                      onClick={() =>
                        onContinueInChat(
                          `[Arena 결과 인용 (${slot.modelId})]\n\n${slot.content.slice(0, 3000)}\n\n위 답변을 바탕으로 이어서 더 깊이 발전시켜줘.`
                        )
                      }
                      className="gap-1.5"
                    >
                      이어가기 <ArrowRight />
                    </GlassButtonGroupItem>
                  </GlassButtonGroup>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Shared Prompt Bar */}
      <div className="px-3 sm:px-6 pb-3 pt-2.5 border-t border-white/[0.07] bg-[#0d1018] shrink-0">
        <div className="max-w-4xl mx-auto flex items-center gap-3">
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              // Enter that only finishes a Korean syllable does not send
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                runFromKeyboard();
              }
            }}
            placeholder="같은 프롬프트를 2~3개 Venice 모델에 동시에 던져 품질과 속도를 비교하세요..."
            className="flex-1 min-w-0 px-4 py-2.5 rounded-2xl bg-[#23252e]/45 border border-white/10 focus:border-[#3291FF]/60 text-sm text-slate-100 placeholder:text-slate-500 outline-none resize-none transition-colors"
          />
          {/* 달리는 동안만: 모두 중지 (빨간 유리) */}
          {isRunning && (
            <GlassButton
              size="lg"
              material="tinted"
              icon={<Square className="fill-current" />}
              iconPosition="start"
              onClick={handleAbortAll}
              className="bg-rose-600 text-white"
            >
              중지
            </GlassButton>
          )}
          {/* 이 화면의 단 하나의 비동기 동작: 동시 비교 (진행 중엔 '비교 중', 끝나면 '비교 완료' 뒤 다시 쉼) */}
          <span ref={runWrapRef} className="inline-flex shrink-0">
            <GlassActionButton
              size="lg"
              material="tinted"
              className="bg-indigo-500 text-white"
              icon={<Send />}
              disabled={!prompt.trim() || slots.length === 0}
              onAction={handleRunArena}
              pendingLabel="비교 중"
              successLabel="비교 완료"
              errorLabel="실패 · 다시 누르기"
              resetAfter={1600}
            >
              동시 비교
            </GlassActionButton>
          </span>
        </div>
      </div>
    </div>
  );
};

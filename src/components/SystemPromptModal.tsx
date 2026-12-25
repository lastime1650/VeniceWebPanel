import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Sparkles,
  Zap,
  Code2,
  Flame,
  ShieldAlert,
  Languages,
  FileText,
  Plus,
  Trash2,
  Check,
  RotateCcw,
  BookmarkPlus,
  FolderCode,
  Copy,
  ClipboardPaste,
  Eraser,
} from 'lucide-react';
import type { SystemPromptPreset } from '../types';
import { BUILTIN_PROMPT_PRESETS, estimateTokens } from '../data/promptPresets';
import { api } from '../api';
import { safeReadClipboard, useContextMenu, type ContextMenuItem } from './ContextMenu';
// 글래스 UI 판 (src/glass/ 겹침층): 창 = 떠오르는 GlassDialog, 폰의 목록/편집 전환 = GlassTabs,
// 편집 도구 = 작은 GlassButton, 프리셋 이름 = GlassInput, 권장 파라미터 = Checkbox, 취소·적용 = 유리판의 캡슐 버튼
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from './liquid-glass/glass-dialog';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { Checkbox } from './liquid-glass/controls/Checkbox';

interface SystemPromptModalProps {
  open: boolean;
  mode: 'chat' | 'agent';
  activePresetId: string;
  currentPrompt: string;
  customPresets: SystemPromptPreset[];
  workspacePath?: string;
  onClose: () => void;
  onApply: (opts: {
    presetId: string;
    prompt: string;
    applyRecommendedParams?: { temperature?: number; maxTokens?: number };
  }) => void;
  onSaveCustomPresets: (nextCustom: SystemPromptPreset[]) => Promise<void>;
}

const BADGE_STYLES: Record<string, string> = {
  고품질: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/35',
  절약형: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35',
  '코딩 특화': 'bg-cyan-500/20 text-cyan-200 border-cyan-400/35',
  무검열: 'bg-rose-500/20 text-rose-200 border-rose-400/35',
  '검증·감사': 'bg-amber-500/20 text-amber-200 border-amber-400/35',
  한국어: 'bg-sky-500/20 text-sky-200 border-sky-400/35',
  직접입력: 'bg-[#43454c]/45 text-slate-300 border-white/15',
  커스텀: 'bg-violet-500/20 text-violet-200 border-violet-400/35',
};

function presetIcon(id: string) {
  switch (id) {
    case 'ultra-quality':
      return Sparkles;
    case 'token-saver':
      return Zap;
    case 'principal-coder':
      return Code2;
    case 'uncensored-direct':
      return Flame;
    case 'critical-reviewer':
      return ShieldAlert;
    case 'korean-craft':
      return Languages;
    default:
      return FileText;
  }
}

export const SystemPromptModal: React.FC<SystemPromptModalProps> = ({
  open,
  mode,
  activePresetId,
  currentPrompt,
  customPresets,
  workspacePath,
  onClose,
  onApply,
  onSaveCustomPresets,
}) => {
  const allPresets = useMemo(
    () => [...BUILTIN_PROMPT_PRESETS, ...customPresets],
    [customPresets]
  );

  const { openContextMenu, copyText, showToast } = useContextMenu();
  const [selectedId, setSelectedId] = useState(activePresetId || 'none');
  const [draftText, setDraftText] = useState(currentPrompt);
  const [applyParams, setApplyParams] = useState(true);
  const [savingCustom, setSavingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [mobilePane, setMobilePane] = useState<'presets' | 'editor'>('presets');

  useEffect(() => {
    if (open) {
      setSelectedId(activePresetId || 'none');
      setDraftText(currentPrompt);
      setSavingCustom(false);
      setCustomName('');
      setStatusMsg('');
    }
  }, [open, activePresetId, currentPrompt]);

  // (닫혀 있어도 그림: 유리판이 가라앉는 움직임이 보이도록 — 열림/닫힘은 GlassDialog 의 open 으로만)
  const selectedPreset = allPresets.find((p) => p.id === selectedId);
  const tokens = estimateTokens(draftText);

  const handleSelectPreset = (p: SystemPromptPreset) => {
    setSelectedId(p.id);
    setDraftText(p.prompt);
    setStatusMsg('');
  };

  const handlePresetContextMenu = (e: React.MouseEvent, p: SystemPromptPreset) => {
    const items: ContextMenuItem[] = [
      {
        label: '이 프리셋 선택',
        icon: Check,
        checked: selectedId === p.id,
        onSelect: () => {
          handleSelectPreset(p);
          setMobilePane('editor');
        },
      },
      {
        label: '프롬프트 원문 복사',
        icon: Copy,
        disabled: !p.prompt,
        onSelect: () => copyText(p.prompt, `"${p.name}" 프롬프트를 복사했습니다.`),
      },
      {
        label: '내 커스텀 프리셋으로 복제',
        icon: BookmarkPlus,
        disabled: !p.prompt.trim(),
        onSelect: async () => {
          const clone: SystemPromptPreset = {
            ...p,
            id: `custom_${Date.now().toString(36)}`,
            name: `${p.name} (복사본)`,
            shortName: `${p.shortName}`.slice(0, 14) + ' 복사',
            badge: '커스텀',
            isCustom: true,
          };
          await onSaveCustomPresets([clone, ...customPresets]);
          setSelectedId(clone.id);
          setDraftText(clone.prompt);
          showToast(`"${clone.name}" 프리셋을 생성했습니다.`, 'success');
        },
      },
    ];
    if (p.isCustom) {
      items.push(
        { type: 'separator' },
        {
          label: '프리셋 삭제',
          icon: Trash2,
          danger: true,
          onSelect: async () => {
            const next = customPresets.filter((item) => item.id !== p.id);
            await onSaveCustomPresets(next);
            if (selectedId === p.id) setSelectedId('none');
            showToast('커스텀 프리셋을 삭제했습니다.', 'info');
          },
        }
      );
    }
    openContextMenu(e, { title: p.name, subtitle: `~${estimateTokens(p.prompt)} tokens`, items });
  };

  const handleEditorContextMenu = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    openContextMenu(e, {
      title: '시스템 프롬프트 편집기',
      items: [
        {
          label: sel ? '선택 영역 복사' : '전체 복사',
          icon: Copy,
          disabled: !ta.value,
          onSelect: () => copyText(sel || ta.value, '프롬프트를 복사했습니다.'),
        },
        {
          label: '클립보드 붙여넣기',
          icon: ClipboardPaste,
          onSelect: async () => {
            const clip = await safeReadClipboard();
            if (!clip) {
              showToast('클립보드에서 텍스트를 읽을 수 없습니다.', 'error');
              return;
            }
            const next = ta.value.slice(0, ta.selectionStart) + clip + ta.value.slice(ta.selectionEnd);
            setDraftText(next);
          },
        },
        { type: 'separator' },
        {
          label: '원본 템플릿으로 복원',
          icon: RotateCcw,
          disabled: !selectedPreset || draftText === selectedPreset.prompt,
          onSelect: () => selectedPreset && setDraftText(selectedPreset.prompt),
        },
        {
          label: '프롬프트 비우기',
          icon: Eraser,
          danger: true,
          disabled: !draftText,
          onSelect: () => setDraftText(''),
        },
      ],
    });
  };

  const handleImportClaudeMd = async () => {
    if (!workspacePath) return;
    setStatusMsg('');
    for (const candidate of ['CLAUDE.md', 'AGENTS.md', '.cursorrules']) {
      try {
        const res = await api.readFile(workspacePath, candidate);
        if (res.content) {
          setSelectedId('none');
          setDraftText((prev) =>
            prev.trim() ? `${prev.trim()}\n\n## PROJECT RULES (${candidate})\n${res.content}` : res.content
          );
          setStatusMsg(`${candidate} 파일을 불러왔습니다.`);
          return;
        }
      } catch {}
    }
    setStatusMsg('현재 워크스페이스 루트에 CLAUDE.md / AGENTS.md / .cursorrules 파일이 없습니다.');
  };

  const handleSaveAsCustom = async () => {
    const name = customName.trim();
    if (!name || !draftText.trim()) return;
    const newPreset: SystemPromptPreset = {
      id: `custom_${Date.now().toString(36)}`,
      name,
      shortName: name.slice(0, 18),
      badge: '커스텀',
      description: '사용자 정의 시스템 프롬프트',
      recommendedFor: 'both',
      prompt: draftText,
      isCustom: true,
    };
    const next = [newPreset, ...customPresets];
    await onSaveCustomPresets(next);
    setSelectedId(newPreset.id);
    setSavingCustom(false);
    setCustomName('');
    setStatusMsg(`"${name}" 프리셋이 저장되었습니다.`);
  };

  const handleDeleteCustom = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = customPresets.filter((p) => p.id !== id);
    await onSaveCustomPresets(next);
    if (selectedId === id) {
      setSelectedId('none');
    }
  };

  const handleConfirmApply = () => {
    const isModifiedFromBuiltin =
      selectedPreset && !selectedPreset.isCustom && selectedPreset.id !== 'none' && draftText !== selectedPreset.prompt;
    const finalPresetId = isModifiedFromBuiltin ? 'custom-edited' : selectedId;
    const recParams =
      applyParams && selectedPreset && (selectedPreset.suggestedTemp !== undefined || selectedPreset.suggestedMaxTokens !== undefined)
        ? {
            temperature: selectedPreset.suggestedTemp,
            maxTokens: selectedPreset.suggestedMaxTokens ?? 0,
          }
        : undefined;
    onApply({
      presetId: finalPresetId,
      prompt: draftText,
      applyRecommendedParams: recParams,
    });
    onClose();
  };

  const hasRecParams =
    !!selectedPreset &&
    (selectedPreset.suggestedTemp !== undefined || selectedPreset.suggestedMaxTokens !== undefined);

  return (
    <GlassDialog
      open={open}
      onOpenChange={(o) => {
        if (!o && open) onClose();
      }}
    >
      <GlassDialogContent className="!w-[min(64rem,calc(100%-1rem))] !h-[min(760px,92dvh)] md:!h-[min(760px,82vh)] !gap-3 !px-3 !pt-3 !pb-3 sm:!px-4 sm:!pt-4 sm:!pb-4">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 shrink-0 pl-1">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-indigo-200" />
            </div>
            <div className="min-w-0">
              <GlassDialogTitle className="!text-sm !leading-5 !font-bold truncate">
                System Prompt Manager ({mode === 'agent' ? '에이전트 코드' : '일반 대화'})
              </GlassDialogTitle>
              <GlassDialogDescription className="!mt-0 !text-[11px] !leading-4 truncate">
                검증된 4-Block 구조 프리셋을 선택하거나 직접 편집·저장할 수 있습니다.
              </GlassDialogDescription>
            </div>
          </div>
          <GlassDialogClose aria-label="닫기" className="w-12 !px-0 shrink-0">
            <X />
          </GlassDialogClose>
        </div>

        {/* Mobile Segmented Tab Switcher: 렌즈가 오가는 GlassTabs */}
        <div className="flex md:hidden shrink-0">
          <GlassTabs
            aria-label="프리셋 목록과 프롬프트 편집 전환"
            value={mobilePane}
            onValueChange={(v) => setMobilePane(v)}
            options={[
              { value: 'presets', label: `프리셋 목록 (${allPresets.length})` },
              { value: 'editor', label: `프롬프트 편집 (~${tokens}t)` },
            ]}
            highlightClassName="bg-white/90 dark:bg-indigo-500/45"
            className="w-full [&_[role=radio]]:flex-1"
          />
        </div>

        {/* Body 2-column layout on desktop, tabbed on mobile */}
        <div className="flex-1 flex gap-3 min-h-0 overflow-hidden">
          {/* Left Preset List (촘촘한 목록: 평범한 행 + 부드러운 둥근 강조) */}
          <div
            className={`${
              mobilePane === 'presets' ? 'flex' : 'hidden'
            } md:flex flex-col w-full md:w-[320px] shrink-0 min-h-0 overflow-y-auto rounded-2xl bg-[#1e2029]/45 border border-white/[0.07] p-2 space-y-4`}
          >
            <div className="space-y-1">
              <div className="px-2 pt-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                기본 전문 템플릿 ({BUILTIN_PROMPT_PRESETS.length})
              </div>
              {BUILTIN_PROMPT_PRESETS.map((p) => {
                const Icon = presetIcon(p.id);
                const active = selectedId === p.id;
                const tok = estimateTokens(p.prompt);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      handleSelectPreset(p);
                      setMobilePane('editor');
                    }}
                    onContextMenu={(e) => handlePresetContextMenu(e, p)}
                    className={`w-full p-2.5 rounded-xl text-left border transition-colors cursor-pointer ${
                      active
                        ? 'bg-indigo-500/20 border-indigo-300/40'
                        : 'bg-transparent border-transparent hover:bg-[#33353d]/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100 truncate">
                        <Icon className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                        <span className="truncate">{p.name}</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-medium border shrink-0 ${
                          BADGE_STYLES[p.badge] || BADGE_STYLES['커스텀']
                        }`}
                      >
                        {p.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 line-clamp-2 leading-snug">{p.description}</p>
                    <div className="flex items-center justify-between mt-1.5 text-[10px] font-mono text-slate-500">
                      <span>{tok > 0 ? `~${tok} tokens` : '0 tokens'}</span>
                      {p.suggestedTemp !== undefined && (
                        <span>
                          temp {p.suggestedTemp}
                          {p.suggestedMaxTokens ? ` · max ${p.suggestedMaxTokens}` : ''}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* User Custom Saved Presets */}
            <div className="space-y-1 pt-1">
              <div className="px-2 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                <span>내 커스텀 프리셋 ({customPresets.length})</span>
              </div>
              {customPresets.length === 0 ? (
                <div className="px-3 py-3 rounded-xl border border-dashed border-white/[0.1] text-[11px] text-slate-400 text-center">
                  오른쪽 편집기에서 프롬프트 작성 후 &quot;내 프리셋 저장&quot;을 누르면 여기에 보관됩니다.
                </div>
              ) : (
                customPresets.map((p) => {
                  const active = selectedId === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        handleSelectPreset(p);
                        setMobilePane('editor');
                      }}
                      onContextMenu={(e) => handlePresetContextMenu(e, p)}
                      className={`group p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-violet-500/20 border-violet-300/40'
                          : 'bg-transparent border-transparent hover:bg-[#33353d]/45'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">{p.name}</div>
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                          ~{estimateTokens(p.prompt)} tokens
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteCustom(p.id, e)}
                        className="opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                        title="삭제"
                        aria-label="삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Live Editor */}
          <div
            className={`${
              mobilePane === 'editor' ? 'flex' : 'hidden'
            } md:flex flex-1 flex-col min-w-0 min-h-0 gap-3`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-slate-100 truncate">
                  {selectedPreset ? selectedPreset.name : '수동 시스템 프롬프트'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] border shrink-0 ${
                    tokens === 0
                      ? 'bg-[#292a33]/45 border-white/10 text-slate-400'
                      : tokens <= 150
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : tokens <= 400
                      ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}
                >
                  ~{tokens} tokens {tokens <= 150 && tokens > 0 ? '(초경량)' : tokens > 400 ? '(긴 프롬프트)' : ''}
                </span>
              </div>

              {/* 편집 도구: 32 px 한 줄, 8 px 간격 */}
              <div className="flex items-center gap-2 flex-wrap">
                {mode === 'agent' && workspacePath && (
                  <GlassButton
                    size="sm"
                    icon={<FolderCode />}
                    iconPosition="start"
                    onClick={handleImportClaudeMd}
                    title="활성 워크스페이스에서 CLAUDE.md / AGENTS.md 불러오기"
                  >
                    CLAUDE.md 불러오기
                  </GlassButton>
                )}
                {selectedPreset && draftText !== selectedPreset.prompt && (
                  <GlassButton
                    size="sm"
                    icon={<RotateCcw />}
                    iconPosition="start"
                    onClick={() => setDraftText(selectedPreset.prompt)}
                  >
                    원본 복원
                  </GlassButton>
                )}
                <GlassButton
                  size="sm"
                  icon={<BookmarkPlus />}
                  iconPosition="start"
                  onClick={() => setSavingCustom((v) => !v)}
                  disabled={!draftText.trim()}
                >
                  내 프리셋 저장
                </GlassButton>
              </div>
            </div>

            {savingCustom && (
              <div className="flex items-center gap-2 p-2 rounded-2xl bg-violet-500/10 border border-violet-400/25">
                <div className="flex-1 min-w-0">
                  <GlassInput
                    size="sm"
                    value={customName}
                    onValueChange={(v: string) => setCustomName(v)}
                    placeholder="저장할 프리셋 이름 (예: 내 게임엔진 C++ 아키텍트)"
                    aria-label="저장할 프리셋 이름"
                    clearLabel="지우기"
                    className="w-full"
                    autoFocus
                  />
                </div>
                <GlassButton
                  size="sm"
                  material="tinted"
                  icon={<Plus />}
                  iconPosition="start"
                  onClick={handleSaveAsCustom}
                  disabled={!customName.trim()}
                  className="bg-violet-500 text-white"
                >
                  저장
                </GlassButton>
              </div>
            )}

            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onContextMenu={handleEditorContextMenu}
              spellCheck={false}
              placeholder="여기에 시스템 프롬프트를 직접 입력하거나 왼쪽 템플릿을 선택해 수정하세요... (비워두면 시스템 프롬프트 없이 실행)"
              className="flex-1 min-h-0 w-full p-3.5 rounded-2xl bg-[#23252e]/45 border border-white/10 focus:border-[#3291FF]/60 font-mono text-[12px] leading-relaxed text-slate-100 placeholder:text-slate-500 outline-none resize-none transition-colors"
            />

            {statusMsg && <div className="text-xs text-emerald-300">{statusMsg}</div>}

            {hasRecParams && selectedPreset && (
              <div className="px-3 py-2.5 rounded-xl bg-[#1e2029]/45 border border-white/[0.07] [&_label>span]:!text-slate-200 [&_label>span+span]:!text-indigo-300 [&_label>span+span]:font-mono">
                <Checkbox
                  size="sm"
                  checked={applyParams}
                  onChange={setApplyParams}
                  label="템플릿 권장 파라미터 함께 적용"
                  description={`Temp ${selectedPreset.suggestedTemp ?? '-'}${
                    selectedPreset.suggestedMaxTokens
                      ? `, Max Tokens ${selectedPreset.suggestedMaxTokens}`
                      : ', Max Tokens Auto'
                  }`}
                />
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 pl-1">
          <span className="text-[11px] text-slate-300/80">
            {mode === 'agent'
              ? 'Agent 모드에서는 기본 Windows 도구 시스템 프롬프트 하단에 이 지침이 결합됩니다.'
              : 'Chat 모드에서는 대화의 최상단 system 메시지로 주입됩니다.'}
          </span>
          <div className="flex items-center justify-end gap-2.5 shrink-0">
            <GlassDialogClose>취소</GlassDialogClose>
            {/* 적용은 늘 창을 닫음 (handleConfirmApply 가 onClose 도 부름) */}
            <GlassDialogClose variant="solid" onClick={handleConfirmApply}>
              <Check /> 적용 및 저장
            </GlassDialogClose>
          </div>
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
};

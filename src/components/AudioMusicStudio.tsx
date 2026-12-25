// 글래스 UI 판 (src/glass/ 겹침층): 하위 탭·도구/라이브러리 = GlassTabs, 탭마다 하나뿐인 실행 = GlassActionButton,
// 견적·복사 = GlassButton, 선택 = GlassSelect, 입력 = GlassInput, 속도 = RangeSlider, 체크 = Checkbox.
// 상태·효과·폴링·핸들러·API 호출은 원본(src/components/AudioMusicStudio.tsx)과 같음.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Volume2,
  Mic,
  Music,
  UserPlus,
  Upload,
  Download,
  Trash2,
  Loader2,
  Copy,
  Check,
  DollarSign,
  AlertTriangle,
  ClipboardPaste,
  Eraser,
  ExternalLink,
  MessageSquare,
  MoreVertical,
  Pencil,
  Maximize2,
} from 'lucide-react';
import { api } from '../api';
import type { GalleryItem, VeniceModel } from '../types';
import { safeReadClipboard, useContextMenu } from './ContextMenu';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassActionButton } from './liquid-glass/glass-action-button';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassInput } from './liquid-glass/glass-input';
import { Checkbox } from './liquid-glass/controls/Checkbox';
import { RangeSlider } from './liquid-glass/controls/RangeSlider';

// 글래스 판 공통 모양
const ACCENT = '#6366f1'; // 원래 강조색 (indigo-500)
const TAB_HIGHLIGHT = 'bg-white/90 dark:bg-indigo-500/45';
const FIELD_LABEL = 'text-[11px] leading-5 font-medium text-slate-400';
const FROSTED_TEXTAREA =
  'w-full mt-1 px-3.5 py-2.5 rounded-2xl bg-[#23252e]/45 border border-white/10 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#3291FF]/60 resize-none';
const DROPZONE =
  'w-full py-5 rounded-2xl border border-dashed border-white/15 hover:border-[#3291FF]/50 bg-[#1e2029]/45 hover:bg-[#2e3038]/45 flex flex-col items-center gap-1.5 text-xs text-slate-300 hover:text-slate-100 cursor-pointer transition';
/** 긴 모델·보이스 이름이 선택 버튼 밖으로 넘치지 않게 */
const SELECT_TRUNCATE = '[&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate';
/** Checkbox 글자색을 페이지에 맞춤 */
const CHECK_LABEL =
  '[&_label>span:first-child]:text-xs [&_label>span:first-child]:font-normal [&_label>span:first-child]:text-slate-300';
/** RangeSlider 의 이름표를 다른 이름표와 같게, 값은 오른쪽에 따로 (소수 그대로 보이게) */
const SLIDER_WRAP = 'relative [&_label]:text-[11px] [&_label]:font-normal [&_label]:text-slate-400';
const SLIDER_VALUE = 'absolute right-1 top-0 text-[11px] leading-5 font-mono text-indigo-300 pointer-events-none';

interface AudioMusicStudioProps {
  ttsModels: VeniceModel[];
  asrModels: VeniceModel[];
  musicModels: VeniceModel[];
  gallery: GalleryItem[];
  onGalleryUpdated: () => void;
  incomingTtsText?: string | null;
  onClearIncomingTts?: () => void;
  onSendToChat?: (promptText: string) => void;
}

type AudioSubTab = 'tts' | 'asr' | 'music' | 'clone';

export const AudioMusicStudio: React.FC<AudioMusicStudioProps> = ({
  ttsModels,
  asrModels,
  musicModels,
  gallery,
  onGalleryUpdated,
  incomingTtsText,
  onClearIncomingTts,
  onSendToChat,
}) => {
  const { openContextMenu, openMediaViewer, copyText, showToast, askConfirm } = useContextMenu();
  const [mobilePane, setMobilePane] = useState<'controls' | 'gallery'>('controls');
  const [subTab, setSubTab] = useState<AudioSubTab>('tts');
  const [error, setError] = useState('');

  // TTS
  const [ttsModelId, setTtsModelId] = useState('tts-kokoro');
  const [voice, setVoice] = useState('');
  const [ttsInput, setTtsInput] = useState('');
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [ttsFormat, setTtsFormat] = useState<string>('mp3');
  const [ttsBusy, setTtsBusy] = useState(false);

  // ASR
  const [asrModelId, setAsrModelId] = useState('openai/whisper-large-v3');
  const [asrFile, setAsrFile] = useState<File | null>(null);
  const [asrLang, setAsrLang] = useState('');
  const [asrTimestamps, setAsrTimestamps] = useState(false);
  const [asrResult, setAsrResult] = useState('');
  const [asrBusy, setAsrBusy] = useState(false);
  const [asrCopied, setAsrCopied] = useState(false);

  // Voice Clone
  const [cloneModel, setCloneModel] = useState('tts-chatterbox-hd');
  const [cloneFile, setCloneFile] = useState<File | null>(null);
  const [clonedVoices, setClonedVoices] = useState<Array<{ id: string; model: string }>>([]);
  const [cloneBusy, setCloneBusy] = useState(false);

  // Music
  const [musicModelId, setMusicModelId] = useState('ace-step-15');
  const [musicPrompt, setMusicPrompt] = useState('');
  const [musicLyrics, setMusicLyrics] = useState('');
  const [musicInstrumental, setMusicInstrumental] = useState(false);
  const [musicDuration, setMusicDuration] = useState(60);
  const [musicQuote, setMusicQuote] = useState('');
  const [musicBusy, setMusicBusy] = useState(false);
  const [musicJobs, setMusicJobs] = useState<Array<{ queue_id: string; model: string; prompt: string; status: string }>>([]);

  const asrInputRef = useRef<HTMLInputElement>(null);
  const cloneInputRef = useRef<HTMLInputElement>(null);
  const pollingMusicIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (incomingTtsText) {
      setSubTab('tts');
      setMobilePane('controls');
      setTtsInput(incomingTtsText);
      onClearIncomingTts?.();
    }
  }, [incomingTtsText, onClearIncomingTts]);

  useEffect(() => {
    if (ttsModels.length && !ttsModels.some((m) => m.id === ttsModelId)) {
      setTtsModelId(ttsModels[0].id);
    }
  }, [ttsModels, ttsModelId]);

  useEffect(() => {
    if (asrModels.length && !asrModels.some((m) => m.id === asrModelId)) {
      setAsrModelId(asrModels[0].id);
    }
  }, [asrModels, asrModelId]);

  useEffect(() => {
    if (musicModels.length && !musicModels.some((m) => m.id === musicModelId)) {
      setMusicModelId(musicModels[0].id);
    }
  }, [musicModels, musicModelId]);

  const activeTtsModel = useMemo(
    () => ttsModels.find((m) => m.id === ttsModelId),
    [ttsModels, ttsModelId]
  );

  const ttsFormats: string[] = useMemo(() => {
    const fmts = (activeTtsModel?.model_spec as any)?.supported_formats;
    return Array.isArray(fmts) && fmts.length > 0 ? fmts : ['mp3', 'wav', 'opus'];
  }, [activeTtsModel]);

  useEffect(() => {
    if (!ttsFormats.includes(ttsFormat)) {
      setTtsFormat((activeTtsModel?.model_spec as any)?.default_format || ttsFormats[0] || 'mp3');
    }
  }, [ttsFormats, ttsFormat, activeTtsModel]);

  const activeMusicModel = useMemo(
    () => musicModels.find((m) => m.id === musicModelId),
    [musicModels, musicModelId]
  );
  const musicSpec = (activeMusicModel?.model_spec || {}) as any;
  const musicDurationOptions: number[] = Array.isArray(musicSpec.duration_options) ? musicSpec.duration_options : [];
  const musicMinDur: number = Number(musicSpec.min_duration) || 5;
  const musicMaxDur: number = Number(musicSpec.max_duration) || 240;

  useEffect(() => {
    setMusicQuote('');
    const defDur =
      Number(musicSpec.default_duration) ||
      (musicDurationOptions.length > 0 ? musicDurationOptions[0] : Math.max(musicMinDur, 30));
    setMusicDuration(defDur);
    if (musicSpec.supports_force_instrumental === false) {
      setMusicInstrumental(false);
    }
  }, [activeMusicModel?.id]);

  const availableVoices = useMemo(() => {
    const spec = activeTtsModel?.model_spec;
    const raw = (spec as any)?.voices || (spec?.constraints as any)?.voices || [];
    const custom = clonedVoices.filter((v) => v.model === ttsModelId).map((v) => v.id);
    return [...custom, ...(Array.isArray(raw) ? raw : [])];
  }, [activeTtsModel, clonedVoices, ttsModelId]);

  useEffect(() => {
    if (availableVoices.length > 0 && !availableVoices.includes(voice)) {
      setVoice(availableVoices[0]);
    }
  }, [availableVoices]);

  // Poll music jobs with in-flight deduplication and failure cleanup
  useEffect(() => {
    if (musicJobs.length === 0) return;
    const timer = setInterval(async () => {
      for (const job of musicJobs) {
        if (pollingMusicIdsRef.current.has(job.queue_id)) continue;
        pollingMusicIdsRef.current.add(job.queue_id);
        try {
          const res = await api.retrieveMusic({
            queue_id: job.queue_id,
            model: job.model,
            prompt: job.prompt,
          });
          const upperStatus = String(res.status || '').toUpperCase();
          if (upperStatus === 'COMPLETED') {
            setMusicJobs((prev) => prev.filter((j) => j.queue_id !== job.queue_id));
            onGalleryUpdated();
          } else if (upperStatus === 'FAILED' || upperStatus === 'ERROR' || upperStatus === 'CANCELLED') {
            setMusicJobs((prev) => prev.filter((j) => j.queue_id !== job.queue_id));
            setError(`음악 생성 실패 (${job.model}): ${res.error || res.status}`);
          } else {
            setMusicJobs((prev) =>
              prev.map((j) => (j.queue_id === job.queue_id ? { ...j, status: res.status || 'PROCESSING' } : j))
            );
          }
        } catch (err: any) {
          const msg = String(err.message || '');
          setError(msg);
          if (msg.includes('(400)') || msg.includes('(404)') || msg.includes('(422)')) {
            setMusicJobs((prev) => prev.filter((j) => j.queue_id !== job.queue_id));
          }
        } finally {
          pollingMusicIdsRef.current.delete(job.queue_id);
        }
      }
    }, 4500);
    return () => clearInterval(timer);
  }, [musicJobs, onGalleryUpdated]);

  const audioGallery = useMemo(() => gallery.filter((g) => g.kind === 'audio'), [gallery]);

  // 글래스 판: 네 실행 핸들러는 성공/실패를 돌려줌 (실행 버튼이 그걸로 완료·오류 모양을 정함). 하는 일은 원본과 같음
  const handleTts = async (): Promise<boolean> => {
    if (!ttsInput.trim()) return false;
    setError('');
    setTtsBusy(true);
    try {
      await api.generateTts({
        model: ttsModelId,
        input: ttsInput.trim(),
        voice: voice || undefined,
        speed: ttsSpeed,
        response_format: ttsFormat,
      });
      onGalleryUpdated();
      setMobilePane('gallery');
      showToast('음성(TTS)이 생성되었습니다.', 'success');
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    } finally {
      setTtsBusy(false);
    }
  };

  const handleAsr = async (): Promise<boolean> => {
    if (!asrFile) return false;
    setError('');
    setAsrBusy(true);
    try {
      const res = await api.transcribeAudio(asrFile, {
        model: asrModelId,
        language: asrLang.trim() || undefined,
        timestamps: asrTimestamps,
      });
      setAsrResult(res.text || JSON.stringify(res, null, 2));
      setMobilePane('gallery');
      showToast('음성 받아쓰기(ASR) 완료', 'success');
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    } finally {
      setAsrBusy(false);
    }
  };

  const handleClone = async (): Promise<boolean> => {
    if (!cloneFile) return false;
    setError('');
    setCloneBusy(true);
    try {
      const res = await api.cloneVoice(cloneFile, cloneModel);
      const id = res.voice_id || res.id || res.voice || JSON.stringify(res);
      setClonedVoices((prev) => [{ id, model: cloneModel }, ...prev]);
      setTtsModelId(cloneModel);
      setVoice(id);
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    } finally {
      setCloneBusy(false);
    }
  };

  const handleMusicQueue = async (): Promise<boolean> => {
    if (!musicPrompt.trim()) return false;
    setError('');
    setMusicBusy(true);
    try {
      const res = await api.queueMusic({
        model: musicModelId,
        prompt: musicPrompt.trim(),
        duration_seconds: musicDuration,
        force_instrumental: musicInstrumental || undefined,
        lyrics_prompt: !musicInstrumental && musicLyrics.trim() ? musicLyrics.trim() : undefined,
      });
      if (res.queue_id) {
        setMusicJobs((prev) => [
          { queue_id: res.queue_id, model: res.model || musicModelId, prompt: musicPrompt.trim(), status: 'QUEUED' },
          ...prev,
        ]);
        setMobilePane('gallery');
        showToast('음악 생성이 대기열에 등록되었습니다.', 'success');
      }
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    } finally {
      setMusicBusy(false);
    }
  };

  const handleAudioItemContextMenu = (e: React.MouseEvent, item: GalleryItem) => {
    const absUrl = item.url.startsWith('http') ? item.url : `${window.location.origin}${item.url}`;
    const isMusic = item.action === 'music';
    openContextMenu(e, {
      title: item.prompt ? item.prompt.slice(0, 36) : item.model || '오디오 파일',
      subtitle: `${item.action || 'audio'} · ${item.model || ''}`,
      items: [
        {
          label: '크게 보기 (플레이어 뷰어)',
          icon: Maximize2,
          onSelect: () =>
            openMediaViewer({
              kind: 'audio',
              name: item.filename || 'venice-audio.mp3',
              url: item.url,
              prompt: item.prompt,
              text: item.prompt,
              size: item.bytes,
            }),
        },
        { type: 'separator' },
        ...(item.prompt
          ? [
              {
                label: isMusic ? '음악 프롬프트로 다시 채우기' : 'TTS 입력창에 다시 채우기',
                icon: Pencil,
                onSelect: () => {
                  if (isMusic) {
                    setSubTab('music');
                    setMusicPrompt(item.prompt || '');
                  } else {
                    setSubTab('tts');
                    setTtsInput(item.prompt || '');
                  }
                  setMobilePane('controls');
                  showToast('입력창에 내용을 채웠습니다.', 'info');
                },
              },
              {
                label: '프롬프트/텍스트 복사',
                icon: Copy,
                onSelect: () => copyText(item.prompt || '', '텍스트를 복사했습니다.'),
              },
            ]
          : []),
        {
          label: 'ASR(받아쓰기) 입력으로 불러오기',
          icon: Mic,
          onSelect: async () => {
            try {
              const res = await fetch(item.url);
              const blob = await res.blob();
              const file = new File([blob], item.filename || 'venice-audio.mp3', {
                type: blob.type || 'audio/mpeg',
              });
              setAsrFile(file);
              setSubTab('asr');
              setMobilePane('controls');
              showToast('ASR 탭에 오디오 파일을 불러왔습니다.', 'success');
            } catch (err: any) {
              showToast(`불러오기 실패: ${err.message}`, 'error');
            }
          },
        },
        { type: 'separator' },
        {
          label: '오디오 URL 복사',
          icon: Copy,
          onSelect: () => copyText(absUrl, '오디오 URL을 복사했습니다.'),
        },
        {
          label: '새 탭에서 열기',
          icon: ExternalLink,
          onSelect: () => window.open(item.url, '_blank', 'noopener,noreferrer'),
        },
        {
          label: '다운로드',
          icon: Download,
          onSelect: () => {
            const a = document.createElement('a');
            a.href = item.url;
            a.download = item.filename || 'venice-audio.mp3';
            a.click();
          },
        },
        { type: 'separator' },
        {
          label: '라이브러리에서 삭제',
          icon: Trash2,
          danger: true,
          onSelect: async () => {
            const ok = await askConfirm({
              title: '오디오 삭제',
              message: '이 오디오 파일을 로컬 라이브러리에서 영구 삭제할까요?',
              confirmText: '삭제',
              danger: true,
            });
            if (!ok) return;
            await api.deleteGalleryItem(item.id);
            onGalleryUpdated();
            showToast('오디오 파일을 삭제했습니다.', 'info');
          },
        },
      ],
    });
  };

  const handleTextAreaContextMenu = (
    e: React.MouseEvent<HTMLTextAreaElement>,
    title: string,
    setter: (next: string) => void
  ) => {
    const ta = e.currentTarget;
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    openContextMenu(e, {
      title,
      items: [
        {
          label: sel ? '선택 영역 복사' : '전체 복사',
          icon: Copy,
          disabled: !ta.value,
          onSelect: () => copyText(sel || ta.value, '텍스트를 복사했습니다.'),
        },
        {
          label: '클립보드 붙여넣기',
          icon: ClipboardPaste,
          onSelect: async () => {
            const clip = await safeReadClipboard();
            if (!clip) return showToast('클립보드를 읽을 수 없습니다.', 'error');
            setter(ta.value.slice(0, ta.selectionStart) + clip + ta.value.slice(ta.selectionEnd));
          },
        },
        { type: 'separator' },
        {
          label: '비우기',
          icon: Eraser,
          danger: true,
          disabled: !ta.value,
          onSelect: () => setter(''),
        },
      ],
    });
  };

  /** 실행 버튼(GlassActionButton)용: 핸들러가 실패로 끝나면 거절 → 버튼이 오류 상태로 (메시지는 오류 상자에 그대로) */
  const asAction = (run: () => Promise<boolean>) => async () => {
    const ok = await run();
    if (!ok) throw new Error('audio-action-failed');
  };

  return (
    <div className="flex flex-col lg:flex-row h-full w-full overflow-hidden bg-[#0a0b0f]">
      {/* Mobile / Tablet View Toggle */}
      <div className="flex lg:hidden items-center px-3 py-2 border-b border-white/[0.07] bg-[#0d0f16] shrink-0">
        <GlassTabs
          aria-label="도구 / 라이브러리 보기"
          value={mobilePane}
          onValueChange={(v) => setMobilePane(v)}
          options={[
            { value: 'controls', label: '오디오 / 음악 도구' },
            {
              value: 'gallery',
              label: `라이브러리 (${musicJobs.length > 0 ? `${musicJobs.length} 진행 · ` : ''}${audioGallery.length})`,
            },
          ]}
          highlightClassName={TAB_HIGHLIGHT}
          className="w-full [&_[role=radio]]:flex-1"
        />
      </div>

      <aside
        className={`${
          mobilePane === 'controls' ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-[390px] shrink-0 bg-[#0d0f16] lg:border-r border-white/[0.07] flex-col flex-1 lg:flex-initial min-h-0 lg:h-full overflow-y-auto p-4 space-y-4`}
      >
        <div>
          <h2 className="text-base font-bold ag-gradient-text">Audio &amp; Music Studio</h2>
          <p className="text-xs text-slate-400 mt-0.5">음성 합성(TTS) · 받아쓰기(ASR) · 음악 생성 · 보이스 클론</p>
        </div>

        {/* 하위 탭: 렌즈가 오가는 GlassTabs (바꾸면 오류 문구도 지움 — 원본과 같음) */}
        <GlassTabs
          aria-label="오디오 작업 모드"
          value={subTab}
          onValueChange={(v) => {
            setSubTab(v);
            setError('');
          }}
          options={[
            { value: 'tts', label: 'TTS', icon: <Volume2 /> },
            { value: 'asr', label: 'ASR', icon: <Mic /> },
            { value: 'music', label: '음악', icon: <Music /> },
            { value: 'clone', label: '보이스복제', icon: <UserPlus /> },
          ]}
          highlightClassName={TAB_HIGHLIGHT}
          className="w-full [&_[role=radio]]:flex-1 [&_[role=radio]]:px-2"
        />

        {subTab === 'tts' && (
          <div className="space-y-3">
            <GlassSelect
              label={<span className={FIELD_LABEL}>TTS Model ({ttsModels.length})</span>}
              value={ttsModelId}
              onValueChange={(v) => {
                if (v != null) setTtsModelId(v);
              }}
              options={ttsModels.map((m) => ({ value: m.id, label: m.model_spec?.name || m.id }))}
              placeholder="모델 선택"
              className={`w-full ${SELECT_TRUNCATE}`}
            />

            {availableVoices.length > 0 ? (
              <GlassSelect
                label={<span className={FIELD_LABEL}>Voice</span>}
                value={voice || null}
                onValueChange={(v) => {
                  if (v != null) setVoice(v);
                }}
                options={availableVoices.map((v: string) => ({ value: v, label: v }))}
                placeholder="보이스 선택"
                className={`w-full ${SELECT_TRUNCATE}`}
              />
            ) : (
              <div className="flex flex-col gap-1">
                <label className={FIELD_LABEL}>Voice</label>
                <GlassInput
                  aria-label="Voice ID"
                  value={voice}
                  onValueChange={(v) => setVoice(v)}
                  placeholder="Voice ID (예: af_sky 또는 vv_...)"
                  clearLabel="지우기"
                  className="w-full"
                />
              </div>
            )}

            <div>
              <label className={FIELD_LABEL}>Text to Speak</label>
              <textarea
                rows={5}
                value={ttsInput}
                onChange={(e) => setTtsInput(e.target.value)}
                onContextMenu={(e) => handleTextAreaContextMenu(e, 'TTS 텍스트', setTtsInput)}
                placeholder="음성으로 변환할 텍스트를 입력하세요..."
                className={FROSTED_TEXTAREA}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
              <div className={SLIDER_WRAP}>
                <RangeSlider
                  label="Speed"
                  min={0.5}
                  max={2}
                  step={0.1}
                  value={ttsSpeed}
                  onChange={(v) => setTtsSpeed(Number(v.toFixed(1)))}
                  showValue={false}
                  color={ACCENT}
                />
                <span className={SLIDER_VALUE}>{ttsSpeed}x</span>
              </div>
              <GlassSelect
                label={<span className={FIELD_LABEL}>Format</span>}
                value={ttsFormat}
                onValueChange={(v) => {
                  if (v != null) setTtsFormat(v);
                }}
                options={ttsFormats.map((fmt) => ({ value: fmt, label: fmt.toUpperCase() }))}
                placeholder="선택"
                className="w-full"
              />
            </div>

            <GlassActionButton
              size="lg"
              material="tinted"
              className="w-full bg-indigo-500 text-white"
              disabled={!ttsInput.trim()}
              icon={<Volume2 />}
              onAction={asAction(handleTts)}
              pendingLabel="음성 생성 중…"
              successLabel="음성 생성 완료"
              errorLabel="실패 · 다시 시도"
              resetAfter={1600}
            >
              음성 생성
            </GlassActionButton>
          </div>
        )}

        {subTab === 'asr' && (
          <div className="space-y-3">
            <GlassSelect
              label={<span className={FIELD_LABEL}>ASR Model ({asrModels.length})</span>}
              value={asrModelId}
              onValueChange={(v) => {
                if (v != null) setAsrModelId(v);
              }}
              options={asrModels.map((m) => ({ value: m.id, label: m.model_spec?.name || m.id }))}
              placeholder="모델 선택"
              className={`w-full ${SELECT_TRUNCATE}`}
            />

            <input
              ref={asrInputRef}
              type="file"
              accept="audio/*,video/*"
              className="hidden"
              onChange={(e) => setAsrFile(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              onClick={() => asrInputRef.current?.click()}
              className={DROPZONE}
            >
              <Upload className="w-4 h-4 text-amber-400" />
              {asrFile ? asrFile.name : '오디오 / 영상 파일 선택'}
            </button>

            <div className="grid grid-cols-2 gap-3 items-center">
              <GlassInput
                aria-label="언어 코드"
                value={asrLang}
                onValueChange={(v) => setAsrLang(v)}
                placeholder="언어 코드 (예: ko, en)"
                clearLabel="지우기"
                className="w-full"
              />
              <div className={`flex justify-center ${CHECK_LABEL}`}>
                <Checkbox
                  size="sm"
                  label="타임스탬프"
                  checked={asrTimestamps}
                  onChange={(on) => setAsrTimestamps(on)}
                  color={ACCENT}
                />
              </div>
            </div>

            <GlassActionButton
              size="lg"
              material="tinted"
              className="w-full bg-indigo-500 text-white"
              disabled={!asrFile}
              icon={<Mic />}
              onAction={asAction(handleAsr)}
              pendingLabel="받아쓰는 중…"
              successLabel="받아쓰기 완료"
              errorLabel="실패 · 다시 시도"
              resetAfter={1600}
            >
              음성 받아쓰기 실행
            </GlassActionButton>
          </div>
        )}

        {subTab === 'music' && (
          <div className="space-y-3">
            <GlassSelect
              label={<span className={FIELD_LABEL}>Music Model ({musicModels.length})</span>}
              value={musicModelId}
              onValueChange={(v) => {
                if (v != null) setMusicModelId(v);
              }}
              options={musicModels.map((m) => ({ value: m.id, label: m.model_spec?.name || m.id }))}
              placeholder="모델 선택"
              className={`w-full ${SELECT_TRUNCATE}`}
            />

            <div>
              <label className={FIELD_LABEL}>Music Style / Prompt</label>
              <textarea
                rows={3}
                value={musicPrompt}
                onChange={(e) => setMusicPrompt(e.target.value)}
                onContextMenu={(e) => handleTextAreaContextMenu(e, '음악 프롬프트', setMusicPrompt)}
                placeholder="예: Dark synthwave cyberpunk soundtrack, heavy analog bass, 118 BPM..."
                className={FROSTED_TEXTAREA}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
              {musicDurationOptions.length > 0 ? (
                <GlassSelect
                  label={
                    <span className={FIELD_LABEL}>
                      Duration ({musicMinDur}–{musicMaxDur}s)
                    </span>
                  }
                  value={String(musicDuration)}
                  onValueChange={(v) => {
                    if (v != null) setMusicDuration(Number(v));
                  }}
                  options={musicDurationOptions.map((sec) => ({ value: String(sec), label: `${sec}s` }))}
                  placeholder="선택"
                  className="w-full"
                />
              ) : (
                <div className="flex flex-col gap-2">
                  <label className={FIELD_LABEL}>
                    Duration ({musicMinDur}–{musicMaxDur}s)
                  </label>
                  <GlassInput
                    size="lg"
                    type="number"
                    min={musicMinDur}
                    max={musicMaxDur}
                    aria-label="Duration (초)"
                    value={String(musicDuration)}
                    onValueChange={(v) =>
                      setMusicDuration(Math.max(musicMinDur, Math.min(musicMaxDur, Number(v) || musicMinDur)))
                    }
                    clearable={false}
                    inputClassName="font-mono"
                    className="w-full"
                  />
                </div>
              )}
              {musicSpec.supports_force_instrumental !== false && (
                <div className={`flex items-center h-12 ${CHECK_LABEL}`}>
                  <Checkbox
                    size="sm"
                    label="Instrumental Only"
                    checked={musicInstrumental}
                    onChange={(on) => setMusicInstrumental(on)}
                    color={ACCENT}
                  />
                </div>
              )}
            </div>

            {musicSpec.supports_lyrics !== false && !musicInstrumental && (
              <div>
                <label className={FIELD_LABEL}>Lyrics (Optional)</label>
                <textarea
                  rows={3}
                  value={musicLyrics}
                  onChange={(e) => setMusicLyrics(e.target.value)}
                  placeholder="가사를 직접 입력하거나 비워두세요..."
                  className={FROSTED_TEXTAREA}
                />
              </div>
            )}

            {musicQuote && (
              <div className="px-3 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-xs font-mono text-emerald-200">
                {musicQuote}
              </div>
            )}

            {/* 견적 = 보조 버튼(옅은 색 유리), 음악 생성 = GlassActionButton. 한 줄 48px */}
            <div className="flex items-center gap-2">
              <GlassButton
                size="lg"
                material="tinted"
                className="bg-[#262831] text-slate-100"
                icon={<DollarSign className="text-emerald-400" />}
                iconPosition="start"
                onClick={async () => {
                  try {
                    const r = await api.quoteMusic({ model: musicModelId, duration_seconds: musicDuration });
                    setMusicQuote(typeof r.quote === 'number' ? `예상 비용: $${r.quote.toFixed(4)}` : JSON.stringify(r));
                  } catch (e: any) {
                    setError(e.message);
                  }
                }}
              >
                견적
              </GlassButton>
              <GlassActionButton
                size="lg"
                material="tinted"
                className="flex-1 min-w-0 bg-indigo-500 text-white"
                disabled={!musicPrompt.trim()}
                icon={<Music />}
                onAction={asAction(handleMusicQueue)}
                pendingLabel="대기열 등록 중…"
                successLabel="대기열에 등록됨"
                errorLabel="실패 · 다시 시도"
                resetAfter={1600}
              >
                음악 생성 시작
              </GlassActionButton>
            </div>
          </div>
        )}

        {subTab === 'clone' && (
          <div className="space-y-3">
            <GlassSelect
              label={<span className={FIELD_LABEL}>Clone Target Model</span>}
              value={cloneModel}
              onValueChange={(v) => {
                if (v != null) setCloneModel(v);
              }}
              options={[
                { value: 'tts-chatterbox-hd', label: 'tts-chatterbox-hd (MP3/WAV/FLAC/M4A)' },
                { value: 'tts-minimax-speech-02-hd', label: 'tts-minimax-speech-02-hd (MP3/WAV)' },
              ]}
              className={`w-full ${SELECT_TRUNCATE}`}
            />
            <input
              ref={cloneInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => setCloneFile(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              onClick={() => cloneInputRef.current?.click()}
              className={DROPZONE}
            >
              <Upload className="w-4 h-4 text-sky-400" />
              {cloneFile ? cloneFile.name : '목소리 샘플 오디오 선택 (10~30초 권장)'}
            </button>
            <GlassActionButton
              size="lg"
              material="tinted"
              className="w-full bg-indigo-500 text-white"
              disabled={!cloneFile}
              icon={<UserPlus />}
              onAction={asAction(handleClone)}
              pendingLabel="등록 중…"
              successLabel="클론 등록 완료"
              errorLabel="실패 · 다시 시도"
              resetAfter={1600}
            >
              보이스 클론 등록
            </GlassActionButton>
            {clonedVoices.length > 0 && (
              <div className="space-y-1.5 pt-2">
                <div className="text-[11px] text-emerald-300 font-semibold">등록된 클론 보이스 (TTS에서 바로 선택 가능)</div>
                {clonedVoices.map((cv) => (
                  <div key={cv.id} className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 font-mono text-[11px] text-emerald-200">
                    {cv.id} ({cv.model})
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </aside>

      <main
        className={`${
          mobilePane === 'gallery' ? 'block' : 'hidden'
        } lg:block flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6`}
      >
        {asrResult && (
          <div
            onContextMenu={(e) =>
              openContextMenu(e, {
                title: 'ASR 전사 결과',
                items: [
                  {
                    label: '전사 텍스트 복사',
                    icon: Copy,
                    onSelect: () => copyText(asrResult, '전사 결과를 복사했습니다.'),
                  },
                  ...(onSendToChat
                    ? [
                        {
                          label: '채팅으로 보내서 요약·정리 요청',
                          icon: MessageSquare,
                          onSelect: () =>
                            onSendToChat(`다음 음성 전사 내용을 핵심 요약 및 정리해줘:\n\n${asrResult}`),
                        },
                      ]
                    : []),
                  {
                    label: 'TTS 입력창으로 보내기',
                    icon: Volume2,
                    onSelect: () => {
                      setSubTab('tts');
                      setTtsInput(asrResult);
                      setMobilePane('controls');
                    },
                  },
                ],
              })
            }
            className="p-4 rounded-2xl bg-[#111520] border border-indigo-500/30 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-indigo-300">ASR 전사 결과</span>
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-[#262831] text-slate-100"
                icon={asrCopied ? <Check className="text-emerald-400" /> : <Copy />}
                iconPosition="start"
                onClick={() => {
                  copyText(asrResult, '전사 결과를 복사했습니다.');
                  setAsrCopied(true);
                  setTimeout(() => setAsrCopied(false), 1200);
                }}
              >
                복사
              </GlassButton>
            </div>
            <pre className="text-xs text-slate-200 whitespace-pre-wrap break-words leading-relaxed font-sans max-h-72 overflow-y-auto m-0">
              {asrResult}
            </pre>
          </div>
        )}

        {musicJobs.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-indigo-300">생성 중인 음악 ({musicJobs.length})</h3>
            {musicJobs.map((j) => (
              <div key={j.queue_id} className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-400/30 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs text-white truncate">{j.prompt}</div>
                  <div className="text-[11px] font-mono text-indigo-200 truncate">{j.model} · {j.status}</div>
                </div>
                <Loader2 className="w-4 h-4 text-indigo-300 animate-spin shrink-0" />
              </div>
            ))}
          </div>
        )}

        <div>
          <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
            <h3 className="text-sm font-semibold text-slate-200">로컬 오디오 &amp; 음악 라이브러리 ({audioGallery.length})</h3>
            <span className="text-[11px] font-mono text-slate-500">data/media/audio/ 자동 저장</span>
          </div>

          {audioGallery.length === 0 ? (
            <div className="h-[50vh] flex flex-col items-center justify-center text-slate-500 text-xs gap-2 text-center">
              <Music className="w-8 h-8 opacity-30" />
              생성된 음성이나 음악이 여기에 표시됩니다.
            </div>
          ) : (
            <div className="space-y-3">
              {audioGallery.map((item) => (
                <div
                  key={item.id}
                  onContextMenu={(e) => handleAudioItemContextMenu(e, item)}
                  className="p-3.5 rounded-2xl bg-[#111520] border border-white/[0.08] flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 text-[10px] font-mono mr-2">
                        {item.action || 'audio'}
                      </span>
                      <span className="text-xs text-slate-200 break-words">{item.prompt || item.model}</span>
                    </div>
                    {/* 촘촘한 줄: 평범한 아이콘 버튼 + 부드러운 둥근 hover */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          openMediaViewer({
                            kind: 'audio',
                            name: item.filename || 'venice-audio.mp3',
                            url: item.url,
                            prompt: item.prompt,
                            text: item.prompt,
                            size: item.bytes,
                          })
                        }
                        className="p-1.5 rounded-xl hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer transition"
                        title="크게 보기 (플레이어 뷰어)"
                        aria-label="크게 보기"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleAudioItemContextMenu(e, item)}
                        className="p-1.5 rounded-xl hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer transition"
                        title="오디오 액션 메뉴 (우클릭)"
                        aria-label="오디오 액션 메뉴"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                      <a
                        href={item.url}
                        download={item.filename || 'venice-audio.mp3'}
                        className="p-1.5 rounded-xl hover:bg-[#33353d]/45 text-slate-300 hover:text-white transition"
                        title="다운로드"
                        aria-label="다운로드"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteGalleryItem(item.id);
                          onGalleryUpdated();
                        }}
                        className="p-1.5 rounded-xl hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer transition"
                        title="삭제"
                        aria-label="삭제"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <audio src={item.url} controls className="w-full h-9" />
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

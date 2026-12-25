// 글래스 UI 판 (src/glass/ 겹침층): 모델 종류·스튜디오/갤러리 = GlassTabs, 영상 생성 = GlassActionButton, 견적 = GlassButton,
// 선택 = GlassSelect, 입력 = GlassInput, 켬/끔 = Switch, 그림 위 빼기 버튼 = 맑은 GlassButton.
// 상태·효과·폴링·핸들러·API 호출은 원본(src/components/VideoStudio.tsx)과 같음.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Upload,
  DollarSign,
  Play,
  Download,
  Trash2,
  Loader2,
  X,
  AlertTriangle,
  Volume2,
  Image as ImageIcon,
  Copy,
  ClipboardPaste,
  Eraser,
  ExternalLink,
  MessageSquare,
  MoreVertical,
  Pencil,
  Maximize2,
} from 'lucide-react';
import { api, fileToDataUrl, urlToDataUrl } from '../api';
import type { Attachment, GalleryItem, VeniceModel } from '../types';
import { safeReadClipboard, useContextMenu } from './ContextMenu';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassActionButton } from './liquid-glass/glass-action-button';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassInput } from './liquid-glass/glass-input';
import { Switch } from './liquid-glass/controls/Switch';

// 글래스 판 공통 모양
const ACCENT = '#6366f1'; // 원래 강조색 (indigo-500)
const TAB_HIGHLIGHT = 'bg-white/90 dark:bg-indigo-500/45';
const FIELD_LABEL = 'text-[11px] leading-5 font-medium text-slate-400';
const FROSTED_TEXTAREA =
  'w-full mt-1 px-3.5 py-2.5 rounded-2xl bg-[#23252e]/45 border border-white/10 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#3291FF]/60 resize-none';
const DROPZONE =
  'w-full rounded-2xl border border-dashed border-white/15 hover:border-[#3291FF]/50 bg-[#1e2029]/45 hover:bg-[#2e3038]/45 flex flex-col items-center text-slate-400 hover:text-slate-100 cursor-pointer transition';
/** 긴 모델 이름이 선택 버튼 밖으로 넘치지 않게 */
const SELECT_TRUNCATE = '[&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate';
/** Switch 를 줄 전체로 펴고(글자 왼쪽·스위치 오른쪽) 글자색을 페이지에 맞춤 */
const SWITCH_ROW =
  'flex-1 min-w-0 [&>div]:flex [&>div]:w-full [&>div]:justify-between [&_label>span:first-child]:text-xs [&_label>span:first-child]:font-normal [&_label>span:first-child]:text-slate-300';

interface VideoStudioProps {
  videoModels: VeniceModel[];
  gallery: GalleryItem[];
  onGalleryUpdated: () => void;
  incomingImageDataUrl?: string | null;
  onClearIncomingImage?: () => void;
  onSendToChat?: (attachment: Attachment, promptText?: string) => void;
}

interface ActiveJob {
  queue_id: string;
  model: string;
  prompt: string;
  status: string;
  elapsed?: number;
  eta?: number;
}

export const VideoStudio: React.FC<VideoStudioProps> = ({
  videoModels,
  gallery,
  onGalleryUpdated,
  incomingImageDataUrl,
  onClearIncomingImage,
  onSendToChat,
}) => {
  const { openContextMenu, openMediaViewer, copyText, showToast, askConfirm } = useContextMenu();
  const [mobilePane, setMobilePane] = useState<'controls' | 'gallery'>('controls');
  const [typeFilter, setTypeFilter] = useState<'all' | 'text-to-video' | 'image-to-video' | 'video-to-video'>('all');
  const [modelId, setModelId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [duration, setDuration] = useState('4s');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [resolution, setResolution] = useState('720p');
  const [audioEnabled, setAudioEnabled] = useState(true);

  // Media inputs driven by model constraints
  const [startImage, setStartImage] = useState<string>('');
  const [endImage, setEndImage] = useState<string>('');
  const [refImages, setRefImages] = useState<string[]>([]);
  const [inputVideo, setInputVideo] = useState<string>('');
  const [inputAudio, setInputAudio] = useState<string>('');

  const [quote, setQuote] = useState<string>('');
  const [quoting, setQuoting] = useState(false);
  const [queuing, setQueuing] = useState(false);
  const [error, setError] = useState('');
  const [jobs, setJobs] = useState<ActiveJob[]>([]);

  const startImgRef = useRef<HTMLInputElement>(null);
  const endImgRef = useRef<HTMLInputElement>(null);
  const refImgsRef = useRef<HTMLInputElement>(null);
  const videoInRef = useRef<HTMLInputElement>(null);
  const audioInRef = useRef<HTMLInputElement>(null);
  const pollingIdsRef = useRef<Set<string>>(new Set());

  // Accept handoff image from Image Studio
  useEffect(() => {
    if (incomingImageDataUrl) {
      setStartImage(incomingImageDataUrl);
      setTypeFilter('image-to-video');
      const i2v = videoModels.find((m) => m.model_spec?.constraints?.model_type === 'image-to-video');
      if (i2v) setModelId(i2v.id);
      onClearIncomingImage?.();
    }
  }, [incomingImageDataUrl, videoModels]);

  const filteredModels = useMemo(() => {
    return videoModels.filter((m) => {
      if (typeFilter === 'all') return true;
      const mt = m.model_spec?.constraints?.model_type || '';
      if (typeFilter === 'video-to-video') {
        return (
          mt === 'video' ||
          mt.includes('video-to-video') ||
          Boolean(m.model_spec?.constraints?.video_input) ||
          m.id.includes('edit-video') ||
          m.id.includes('upscale')
        );
      }
      return mt === typeFilter;
    });
  }, [videoModels, typeFilter]);

  useEffect(() => {
    if (filteredModels.length > 0 && !filteredModels.some((m) => m.id === modelId)) {
      setModelId(filteredModels[0].id);
    }
  }, [filteredModels, modelId]);

  const activeModel = useMemo(
    () => videoModels.find((m) => m.id === modelId),
    [videoModels, modelId]
  );
  const constraints = activeModel?.model_spec?.constraints || {};
  const isI2V = constraints.model_type === 'image-to-video' || modelId.includes('image-to-video') || modelId.includes('reference-to-video');
  const isR2V = modelId.includes('reference-to-video');
  const supportsVideoIn =
    Boolean(constraints.video_input) ||
    constraints.model_type === 'video' ||
    modelId.includes('video-to-video') ||
    modelId.includes('edit-video') ||
    modelId.includes('upscale');
  const supportsAudioIn = Boolean(constraints.audio_input);
  const hasAspectRatios = Array.isArray(constraints.aspect_ratios) && constraints.aspect_ratios.length > 0;

  useEffect(() => {
    if (constraints.durations?.length) setDuration(constraints.durations[0]);
    if (constraints.aspect_ratios?.length) setAspectRatio(constraints.aspect_ratios[0]);
    if (constraints.resolutions?.length) setResolution(constraints.resolutions[0]);
    setQuote('');
  }, [activeModel?.id]);

  // Poll active video jobs every 5s with in-flight deduplication and failure cleanup
  useEffect(() => {
    if (jobs.length === 0) return;
    const timer = setInterval(async () => {
      for (const job of jobs) {
        if (pollingIdsRef.current.has(job.queue_id)) continue;
        pollingIdsRef.current.add(job.queue_id);
        try {
          const res = await api.retrieveVideo({
            queue_id: job.queue_id,
            model: job.model,
            prompt: job.prompt,
            delete_media_on_completion: true,
          });
          const upperStatus = String(res.status || '').toUpperCase();
          if (upperStatus === 'COMPLETED') {
            setJobs((prev) => prev.filter((j) => j.queue_id !== job.queue_id));
            onGalleryUpdated();
          } else if (upperStatus === 'FAILED' || upperStatus === 'ERROR' || upperStatus === 'CANCELLED') {
            setJobs((prev) => prev.filter((j) => j.queue_id !== job.queue_id));
            setError(`영상 생성 실패 (${job.model}): ${res.error || res.status}`);
          } else {
            setJobs((prev) =>
              prev.map((j) =>
                j.queue_id === job.queue_id
                  ? {
                      ...j,
                      status: res.status || 'PROCESSING',
                      elapsed: res.execution_duration ? Math.round(res.execution_duration / 1000) : j.elapsed,
                      eta: res.average_execution_time ? Math.round(res.average_execution_time / 1000) : j.eta,
                    }
                  : j
              )
            );
          }
        } catch (err: any) {
          const msg = String(err.message || '');
          setError(`Job ${job.queue_id}: ${msg}`);
          if (msg.includes('(400)') || msg.includes('(404)') || msg.includes('(422)')) {
            setJobs((prev) => prev.filter((j) => j.queue_id !== job.queue_id));
          }
        } finally {
          pollingIdsRef.current.delete(job.queue_id);
        }
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [jobs, onGalleryUpdated]);

  const buildPayload = () => {
    const payload: Record<string, any> = {
      model: modelId,
      prompt: prompt.trim(),
      duration,
    };
    if (constraints.aspect_ratios?.length) payload.aspect_ratio = aspectRatio;
    if (constraints.resolutions?.length) payload.resolution = resolution;
    if (constraints.audio_configurable) payload.audio = audioEnabled;
    if (negativePrompt.trim()) payload.negative_prompt = negativePrompt.trim();
    if (startImage) payload.image_url = startImage;
    if (endImage) payload.end_image_url = endImage;
    if (refImages.length > 0) payload.reference_image_urls = refImages;
    if (inputVideo) payload.video_url = inputVideo;
    if (inputAudio) payload.audio_url = inputAudio;
    return payload;
  };

  const handleQuote = async () => {
    setQuoting(true);
    setError('');
    try {
      const res = await api.quoteVideo(buildPayload());
      setQuote(typeof res.quote === 'number' ? `예상 비용: $${res.quote.toFixed(4)}` : JSON.stringify(res));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setQuoting(false);
    }
  };

  // 글래스 판: 성공/실패를 돌려줌 (생성 버튼이 그걸로 완료·오류 모양을 정함). 하는 일은 원본과 같음
  const handleQueue = async (): Promise<boolean> => {
    if (!prompt.trim()) {
      setError('영상 프롬프트를 입력하세요.');
      return false;
    }
    setQueuing(true);
    setError('');
    try {
      const res = await api.queueVideo(buildPayload());
      if (res.queue_id) {
        setJobs((prev) => [
          { queue_id: res.queue_id, model: res.model || modelId, prompt: prompt.trim(), status: 'QUEUED' },
          ...prev,
        ]);
        setMobilePane('gallery');
        showToast('영상 생성 작업이 대기열에 등록되었습니다.', 'success');
      }
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    } finally {
      setQueuing(false);
    }
  };

  const videoGallery = useMemo(() => gallery.filter((g) => g.kind === 'video'), [gallery]);

  const handleVideoContextMenu = (e: React.MouseEvent, item: GalleryItem) => {
    const absUrl = item.url.startsWith('http') ? item.url : `${window.location.origin}${item.url}`;
    openContextMenu(e, {
      title: item.prompt ? item.prompt.slice(0, 36) : item.model || '생성 영상',
      subtitle: item.model,
      items: [
        {
          label: '크게 보기 (전체 화면)',
          icon: Maximize2,
          onSelect: () =>
            openMediaViewer({
              kind: 'video',
              name: item.filename || 'venice-video.mp4',
              url: item.url,
              prompt: item.prompt,
              size: item.bytes,
            }),
        },
        { type: 'separator' },
        ...(item.prompt
          ? [
              {
                label: '프롬프트 다시 입력창에 채우기',
                icon: Pencil,
                onSelect: () => {
                  setPrompt(item.prompt || '');
                  setMobilePane('controls');
                  showToast('영상 프롬프트를 입력창에 채웠습니다.', 'info');
                },
              },
              {
                label: '프롬프트 복사',
                icon: Copy,
                onSelect: () => copyText(item.prompt || '', '프롬프트를 복사했습니다.'),
              },
            ]
          : []),
        ...(onSendToChat
          ? [
              {
                label: '채팅으로 보내서 영상 분석',
                icon: MessageSquare,
                onSelect: async () => {
                  try {
                    const dataUrl = await urlToDataUrl(item.url);
                    onSendToChat(
                      {
                        id: `vid_${Date.now()}`,
                        kind: 'video',
                        name: item.filename || 'venice-video.mp4',
                        mimeType: 'video/mp4',
                        dataUrl,
                      },
                      '이 영상의 장면과 연출을 분석해줘.'
                    );
                  } catch (err: any) {
                    showToast(`전송 실패: ${err.message}`, 'error');
                  }
                },
              },
            ]
          : []),
        { type: 'separator' },
        {
          label: '영상 URL 복사',
          icon: Copy,
          onSelect: () => copyText(absUrl, '영상 URL을 복사했습니다.'),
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
            a.download = item.filename || 'venice-video.mp4';
            a.click();
          },
        },
        { type: 'separator' },
        {
          label: '갤러리에서 삭제',
          icon: Trash2,
          danger: true,
          onSelect: async () => {
            const ok = await askConfirm({
              title: '영상 삭제',
              message: '이 영상을 로컬 갤러리에서 영구 삭제할까요?',
              confirmText: '삭제',
              danger: true,
            });
            if (!ok) return;
            await api.deleteGalleryItem(item.id);
            onGalleryUpdated();
            showToast('영상을 삭제했습니다.', 'info');
          },
        },
      ],
    });
  };

  const handlePromptContextMenu = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    openContextMenu(e, {
      title: '영상 프롬프트',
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
            if (!clip) return showToast('클립보드를 읽을 수 없습니다.', 'error');
            setPrompt(ta.value.slice(0, ta.selectionStart) + clip + ta.value.slice(ta.selectionEnd));
          },
        },
        { type: 'separator' },
        {
          label: '프롬프트 비우기',
          icon: Eraser,
          danger: true,
          disabled: !prompt,
          onSelect: () => setPrompt(''),
        },
      ],
    });
  };

  /** 생성 버튼(GlassActionButton)용: handleQueue 가 실패로 끝나면 거절 → 버튼이 오류 상태로 (메시지는 오류 상자에 그대로) */
  const queueAction = async () => {
    const ok = await handleQueue();
    if (!ok) throw new Error('video-queue-failed');
  };

  return (
    <div className="flex flex-col lg:flex-row h-full w-full overflow-hidden bg-[#0a0b0f]">
      {/* Mobile / Tablet View Toggle */}
      <div className="flex lg:hidden items-center px-3 py-2 border-b border-white/[0.07] bg-[#0d0f16] shrink-0">
        <GlassTabs
          aria-label="스튜디오 / 갤러리 보기"
          value={mobilePane}
          onValueChange={(v) => setMobilePane(v)}
          options={[
            { value: 'controls', label: '영상 스튜디오' },
            {
              value: 'gallery',
              label: `갤러리 (${jobs.length > 0 ? `${jobs.length} 진행 · ` : ''}${videoGallery.length})`,
            },
          ]}
          highlightClassName={TAB_HIGHLIGHT}
          className="w-full [&_[role=radio]]:flex-1"
        />
      </div>

      <aside
        className={`${
          mobilePane === 'controls' ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-[390px] shrink-0 bg-[#0d0f16] lg:border-r border-white/[0.07] flex-col flex-1 lg:flex-initial min-h-0 lg:h-full overflow-hidden`}
      >
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        <div>
          <h2 className="text-base font-bold ag-gradient-text">Venice Video Studio</h2>
          <p className="text-xs text-slate-400 mt-0.5">T2V · I2V · R2V · V2V 모델별 자동 입력 슬롯</p>
        </div>

        {/* Model Type Filter: 렌즈가 오가는 GlassTabs */}
        <GlassTabs
          aria-label="영상 모델 종류"
          value={typeFilter}
          onValueChange={(v) => setTypeFilter(v)}
          options={[
            { value: 'all', label: 'All' },
            { value: 'text-to-video', label: 'Text→Vid' },
            { value: 'image-to-video', label: 'Img→Vid' },
            { value: 'video-to-video', label: 'Vid→Vid' },
          ]}
          highlightClassName={TAB_HIGHLIGHT}
          className="w-full [&_[role=radio]]:flex-1 [&_[role=radio]]:px-2"
        />

        {/* Model Select */}
        <div>
          <GlassSelect
            label={<span className={FIELD_LABEL}>Video Model ({filteredModels.length})</span>}
            value={modelId || null}
            onValueChange={(v) => {
              if (v != null) setModelId(v);
            }}
            options={filteredModels.map((m) => ({
              value: m.id,
              label: `${m.model_spec?.name || m.id} (${m.model_spec?.constraints?.model_type || 'video'})`,
            }))}
            placeholder="모델 선택"
            className={`w-full ${SELECT_TRUNCATE}`}
          />
          <div className="flex flex-wrap gap-1.5 mt-2 text-[10px]">
            {constraints.model_type && (
              <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 font-mono">{constraints.model_type}</span>
            )}
            {constraints.audio && (
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300">Audio Gen</span>
            )}
            {supportsVideoIn && (
              <span className="px-1.5 py-0.5 rounded-md bg-violet-500/15 text-violet-300">Video Input</span>
            )}
            {supportsAudioIn && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300">Audio Input</span>
            )}
          </div>
        </div>

        {/* Prompt */}
        <div>
          <label className={FIELD_LABEL}>Prompt</label>
          <textarea
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onContextMenu={handlePromptContextMenu}
            placeholder="카메라 움직임, 장면, 분위기, 조명을 상세히 입력하세요..."
            className={FROSTED_TEXTAREA}
          />
        </div>

        {/* Dynamic Media Input Slots */}
        {(isI2V || startImage) && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10.5px] text-slate-400 block mb-1">시작 프레임 (Start Image)</label>
              <input
                ref={startImgRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setStartImage(await fileToDataUrl(f));
                }}
              />
              {startImage ? (
                <div className="relative rounded-xl overflow-hidden border border-white/10 aspect-video">
                  <img src={startImage} alt="" className="w-full h-full object-cover" />
                  {/* 그림 위의 맑은 유리 버튼 */}
                  <GlassButton
                    size="sm"
                    aria-label="시작 프레임 빼기"
                    title="빼기"
                    icon={<X />}
                    onClick={() => setStartImage('')}
                    className="absolute top-1.5 right-1.5 w-8 !px-0"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => startImgRef.current?.click()}
                  className={`${DROPZONE} py-4 text-[11px] gap-1`}
                >
                  <ImageIcon className="w-4 h-4" /> 이미지 올리기
                </button>
              )}
            </div>

            <div>
              <label className="text-[10.5px] text-slate-400 block mb-1">끝 프레임 (선택)</label>
              <input
                ref={endImgRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setEndImage(await fileToDataUrl(f));
                }}
              />
              {endImage ? (
                <div className="relative rounded-xl overflow-hidden border border-white/10 aspect-video">
                  <img src={endImage} alt="" className="w-full h-full object-cover" />
                  <GlassButton
                    size="sm"
                    aria-label="끝 프레임 빼기"
                    title="빼기"
                    icon={<X />}
                    onClick={() => setEndImage('')}
                    className="absolute top-1.5 right-1.5 w-8 !px-0"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => endImgRef.current?.click()}
                  className={`${DROPZONE} py-4 text-[11px] gap-1`}
                >
                  <Upload className="w-4 h-4" /> 끝 프레임
                </button>
              )}
            </div>
          </div>
        )}

        {isR2V && (
          <div>
            <label className="text-[10.5px] text-slate-400 block mb-1">레퍼런스 이미지 (최대 9장)</label>
            <input
              ref={refImgsRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={async (e) => {
                const files = Array.from(e.target.files || []);
                const urls = await Promise.all(files.map(fileToDataUrl));
                setRefImages((prev) => [...prev, ...urls].slice(0, 9));
              }}
            />
            <button
              type="button"
              onClick={() => refImgsRef.current?.click()}
              className={`${DROPZONE} py-2.5 text-xs`}
            >
              + 레퍼런스 이미지 추가 ({refImages.length})
            </button>
          </div>
        )}

        {supportsVideoIn && (
          <div>
            <label className="text-[10.5px] text-slate-400 block mb-1">입력 영상 (MP4 / MOV / WebM)</label>
            <input
              ref={videoInRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setInputVideo(await fileToDataUrl(f));
              }}
            />
            <button
              type="button"
              onClick={() => videoInRef.current?.click()}
              className="w-full py-2.5 rounded-2xl border border-dashed border-violet-400/35 bg-violet-500/5 hover:bg-violet-500/10 text-xs text-violet-200 cursor-pointer transition"
            >
              {inputVideo ? '영상 파일 준비됨 (클릭해 변경)' : '+ 입력 영상 업로드'}
            </button>
          </div>
        )}

        {supportsAudioIn && (
          <div>
            <label className="text-[10.5px] text-slate-400 block mb-1">배경 오디오 입력 (WAV/MP3)</label>
            <input
              ref={audioInRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setInputAudio(await fileToDataUrl(f));
              }}
            />
            <button
              type="button"
              onClick={() => audioInRef.current?.click()}
              className="w-full py-2 rounded-2xl border border-dashed border-amber-400/35 bg-amber-500/5 hover:bg-amber-500/10 text-xs text-amber-200 cursor-pointer transition"
            >
              {inputAudio ? '오디오 준비됨' : '+ 오디오 업로드'}
            </button>
          </div>
        )}

        {/* Constraints Controls: GlassSelect (48px 줄) */}
        <div className="grid grid-cols-3 gap-2">
          <GlassSelect
            label={<span className={FIELD_LABEL}>Duration</span>}
            value={duration}
            onValueChange={(v) => {
              if (v != null) setDuration(v);
            }}
            options={(constraints.durations || ['4s', '5s', '6s', '8s']).map((d: string) => ({ value: d, label: d }))}
            placeholder="선택"
            className="w-full"
          />

          {hasAspectRatios && (
            <GlassSelect
              label={<span className={FIELD_LABEL}>Aspect</span>}
              value={aspectRatio}
              onValueChange={(v) => {
                if (v != null) setAspectRatio(v);
              }}
              options={constraints.aspect_ratios.map((a: string) => ({ value: a, label: a }))}
              placeholder="선택"
              className="w-full"
            />
          )}

          <GlassSelect
            label={<span className={FIELD_LABEL}>Resolution</span>}
            value={resolution}
            onValueChange={(v) => {
              if (v != null) setResolution(v);
            }}
            options={(constraints.resolutions || ['720p', '1080p']).map((r: string) => ({ value: r, label: r }))}
            placeholder="선택"
            className="w-full"
          />
        </div>

        {constraints.audio_configurable && (
          <div className="flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <div className={SWITCH_ROW}>
              <Switch
                size="sm"
                labelSide="left"
                label="오디오 동시 생성"
                checked={audioEnabled}
                onChange={(on) => setAudioEnabled(on)}
                color={ACCENT}
              />
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label className={FIELD_LABEL}>Negative Prompt (Optional)</label>
          <GlassInput
            aria-label="Negative Prompt"
            value={negativePrompt}
            onValueChange={(v) => setNegativePrompt(v)}
            placeholder="피할 요소..."
            clearLabel="지우기"
            className="w-full"
          />
        </div>

        {quote && (
          <div className="px-3 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-xs font-mono text-emerald-200">
            {quote}
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        </div>

        {/* 견적 = 보조 버튼(옅은 색 유리), 영상 생성 = 이 화면의 GlassActionButton. 한 줄 48px */}
        <div className="shrink-0 p-3 sm:p-4 border-t border-white/[0.07] bg-[#0d0f16] flex items-center gap-2">
          <GlassButton
            size="lg"
            material="tinted"
            className="bg-[#262831] text-slate-100"
            disabled={quoting || !modelId}
            onClick={handleQuote}
            icon={quoting ? <Loader2 className="animate-spin" /> : <DollarSign className="text-emerald-400" />}
            iconPosition="start"
          >
            견적
          </GlassButton>
          <GlassActionButton
            size="lg"
            material="tinted"
            className="flex-1 min-w-0 bg-indigo-500 text-white"
            disabled={!modelId}
            icon={<Play />}
            onAction={queueAction}
            pendingLabel="대기열 등록 중…"
            successLabel="대기열에 등록됨"
            errorLabel="실패 · 다시 시도"
            resetAfter={1600}
          >
            영상 생성 시작
          </GlassActionButton>
        </div>
      </aside>

      {/* Right Queue & Video Gallery */}
      <main
        className={`${
          mobilePane === 'gallery' ? 'block' : 'hidden'
        } lg:block flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6`}
      >
        {jobs.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
              진행 중인 영상 작업 ({jobs.length})
            </h3>
            {jobs.map((job) => (
              <div
                key={job.queue_id}
                className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-400/30 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{job.prompt}</div>
                  <div className="text-[11px] font-mono text-indigo-200 mt-0.5">
                    {job.model} · {job.status}
                    {job.elapsed ? ` · ${job.elapsed}s elapsed` : ''}
                    {job.eta ? ` / ~${job.eta}s ETA` : ''}
                  </div>
                </div>
                <Loader2 className="w-5 h-5 text-indigo-300 animate-spin shrink-0" />
              </div>
            ))}
          </div>
        )}

        <div>
          <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
            <h3 className="text-sm font-semibold text-slate-200">로컬 영상 갤러리 ({videoGallery.length})</h3>
            <span className="text-[11px] font-mono text-slate-500">data/media/videos/ 자동 저장</span>
          </div>

          {videoGallery.length === 0 ? (
            <div className="h-[55vh] flex flex-col items-center justify-center text-slate-500 text-xs gap-2 text-center">
              <Film className="w-8 h-8 opacity-30" />
              생성된 영상이 여기에 표시됩니다.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {videoGallery.map((item) => (
                <div
                  key={item.id}
                  onContextMenu={(e) => handleVideoContextMenu(e, item)}
                  className="rounded-2xl overflow-hidden bg-[#111520] border border-white/[0.08] flex flex-col"
                >
                  <video src={item.url} controls playsInline className="w-full aspect-video bg-black" />
                  <div className="p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs text-slate-200 truncate">{item.prompt || item.model}</div>
                      <div className="text-[10.5px] font-mono text-slate-500 truncate">{item.model}</div>
                    </div>
                    {/* 촘촘한 줄: 평범한 아이콘 버튼 + 부드러운 둥근 hover */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          openMediaViewer({
                            kind: 'video',
                            name: item.filename || 'venice-video.mp4',
                            url: item.url,
                            prompt: item.prompt,
                            size: item.bytes,
                          })
                        }
                        className="p-1.5 rounded-xl hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer transition"
                        title="크게 보기 (전체 화면)"
                        aria-label="크게 보기"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleVideoContextMenu(e, item)}
                        className="p-1.5 rounded-xl hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer transition"
                        title="영상 액션 메뉴 (우클릭)"
                        aria-label="영상 액션 메뉴"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                      <a
                        href={item.url}
                        download={item.filename || 'venice-video.mp4'}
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
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

// 글래스 UI 판 (src/glass/ 겹침층): 모드 탭·스튜디오/갤러리 = GlassTabs, 실행 = GlassActionButton, 선택 = GlassSelect,
// 입력 = GlassInput, 범위 = RangeSlider, 켬/끔 = Switch, 그림 위 작은 버튼 = 맑은 GlassButton, 그림 위 캡션 = GlassCard.
// 상태·효과·핸들러·API 호출은 원본(src/components/ImageStudio.tsx)과 같음.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Wand2,
  Maximize2,
  Eraser,
  Upload,
  Download,
  Trash2,
  Film,
  X,
  Flame,
  AlertTriangle,
  Copy,
  ClipboardPaste,
  MessageSquare,
  Eye,
  MoreVertical,
  ExternalLink,
  Pencil,
} from 'lucide-react';
import { api, fileToDataUrl, urlToDataUrl } from '../api';
import type { Attachment, GalleryItem, VeniceModel } from '../types';
import { safeReadClipboard, useContextMenu, type OpenContextMenuOptions } from './ContextMenu';
import { MediaInteractiveWrapper } from './MediaViewer';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassActionButton } from './liquid-glass/glass-action-button';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { GlassCard } from './liquid-glass/glass-card';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassInput } from './liquid-glass/glass-input';
import { Switch } from './liquid-glass/controls/Switch';
import { RangeSlider } from './liquid-glass/controls/RangeSlider';

// 글래스 판 공통 모양
const ACCENT = '#6366f1'; // 원래 강조색 (indigo-500)
const TAB_HIGHLIGHT = 'bg-white/90 dark:bg-indigo-500/45';
const FIELD_LABEL = 'text-[11px] leading-5 font-medium text-slate-400';
const FROSTED_TEXTAREA =
  'w-full mt-1 px-3.5 py-2.5 rounded-2xl bg-[#23252e]/45 border border-white/10 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#3291FF]/60 resize-none';
const DROPZONE =
  'w-full py-4 rounded-2xl border border-dashed border-white/15 hover:border-[#3291FF]/50 bg-[#1e2029]/45 hover:bg-[#2e3038]/45 flex flex-col items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100 cursor-pointer transition';
/** 긴 모델 이름이 선택 버튼 밖으로 넘치지 않게 */
const SELECT_TRUNCATE = '[&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate';
/** Switch 를 줄 전체로 펴고(글자 왼쪽·스위치 오른쪽) 글자색을 페이지에 맞춤 */
const SWITCH_ROW =
  'flex-1 min-w-0 [&>div]:flex [&>div]:w-full [&>div]:justify-between [&_label>span:first-child]:text-xs [&_label>span:first-child]:font-normal [&_label>span:first-child]:text-slate-300';
/** RangeSlider 의 이름표를 다른 이름표와 같게, 값은 오른쪽에 따로 (소수 그대로 보이게) */
const SLIDER_WRAP = 'relative [&_label]:text-[11px] [&_label]:font-normal [&_label]:text-slate-400';
const SLIDER_VALUE = 'absolute right-1 top-0 text-[11px] leading-5 font-mono text-indigo-300 pointer-events-none';
/** 스타일 없음 (빈 문자열 대신 쓰는 값) */
const NO_STYLE = '__none__';

interface ImageStudioProps {
  imageModels: VeniceModel[];
  editModels: VeniceModel[];
  styles: string[];
  gallery: GalleryItem[];
  onGalleryUpdated: () => void;
  incomingPrompt?: string | null;
  onClearIncomingPrompt?: () => void;
  onSendToVideo: (imageDataUrl: string) => void;
  onSendToChat?: (attachment: Attachment, promptText?: string) => void;
}

type ImageSubTab = 'generate' | 'edit' | 'upscale' | 'remove-bg';

export const ImageStudio: React.FC<ImageStudioProps> = ({
  imageModels,
  editModels,
  styles,
  gallery,
  onGalleryUpdated,
  incomingPrompt,
  onClearIncomingPrompt,
  onSendToVideo,
  onSendToChat,
}) => {
  const { openContextMenu, openContextMenuAt, copyText, copyImage, openMediaViewer, showToast, askConfirm } = useContextMenu();
  const [subTab, setSubTab] = useState<ImageSubTab>('generate');
  const [mobilePane, setMobilePane] = useState<'controls' | 'gallery'>('controls');
  const [genModelId, setGenModelId] = useState('seedream-v5-5');
  const [editModelId, setEditModelId] = useState('qwen-edit-uncensored');

  // Generate controls
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [resolution, setResolution] = useState('1K');
  const [quality, setQuality] = useState('medium');
  const [stylePreset, setStylePreset] = useState('');
  const [variants, setVariants] = useState(1);
  const [steps, setSteps] = useState(25);
  const [seed, setSeed] = useState('');
  const [safeMode, setSafeMode] = useState(false);
  const [enhancePrompt, setEnhancePrompt] = useState(false);

  // Edit / Upscale / Remove-BG inputs
  const [sourceImages, setSourceImages] = useState<string[]>([]);
  const [upscaleScale, setUpscaleScale] = useState(2);
  const [upscaleCreativity, setUpscaleCreativity] = useState(0.01);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewItem, setPreviewItem] = useState<GalleryItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (incomingPrompt) {
      setSubTab('generate');
      setMobilePane('controls');
      setPrompt(incomingPrompt);
      onClearIncomingPrompt?.();
    }
  }, [incomingPrompt, onClearIncomingPrompt]);

  useEffect(() => {
    if (imageModels.length && !imageModels.some((m) => m.id === genModelId)) {
      setGenModelId(imageModels[0].id);
    }
  }, [imageModels, genModelId]);

  useEffect(() => {
    if (editModels.length && !editModels.some((m) => m.id === editModelId)) {
      const pref = editModels.find((m) => m.id.includes('uncensored')) || editModels[0];
      if (pref) setEditModelId(pref.id);
    }
  }, [editModels, editModelId]);

  const activeGenModel = useMemo(
    () => imageModels.find((m) => m.id === genModelId),
    [imageModels, genModelId]
  );
  const activeEditModel = useMemo(
    () => editModels.find((m) => m.id === editModelId),
    [editModels, editModelId]
  );

  const genConstraints = activeGenModel?.model_spec?.constraints || {};
  const editConstraints = activeEditModel?.model_spec?.constraints || {};
  const imageGallery = useMemo(() => gallery.filter((g) => g.kind === 'image'), [gallery]);

  useEffect(() => {
    if (genConstraints.defaultAspectRatio) setAspectRatio(genConstraints.defaultAspectRatio);
    else if (genConstraints.aspectRatios?.length) setAspectRatio(genConstraints.aspectRatios[0]);
    if (genConstraints.defaultResolution) setResolution(genConstraints.defaultResolution);
    if (genConstraints.defaultQuality) setQuality(genConstraints.defaultQuality);
  }, [activeGenModel?.id]);

  const handleUploadSource = async (files: FileList | null) => {
    if (!files?.length) return;
    const urls: string[] = [];
    for (const f of Array.from(files)) {
      urls.push(await fileToDataUrl(f));
    }
    if (subTab === 'edit') {
      setSourceImages((prev) => [...prev, ...urls].slice(0, 8));
    } else {
      setSourceImages([urls[0]]);
    }
  };

  // 글래스 판: 성공/실패를 돌려줌 (실행 버튼이 그걸로 완료·오류 모양을 정함). 하는 일은 원본과 같음
  const handleRun = async (): Promise<boolean> => {
    setError('');
    setBusy(true);
    try {
      if (subTab === 'generate') {
        if (!prompt.trim()) throw new Error('프롬프트를 입력하세요.');
        const payload: Record<string, any> = {
          model: genModelId,
          prompt: prompt.trim(),
          safe_mode: safeMode,
          variants,
          enhance_prompt: enhancePrompt,
        };
        if (negativePrompt.trim()) payload.negative_prompt = negativePrompt.trim();
        if (stylePreset) payload.style_preset = stylePreset;
        if (seed.trim() && Number.isFinite(Number(seed))) payload.seed = Number(seed);
        if (genConstraints.aspectRatios?.length) payload.aspect_ratio = aspectRatio;
        else {
          payload.width = aspectRatio === '16:9' ? 1280 : aspectRatio === '9:16' ? 768 : 1024;
          payload.height = aspectRatio === '16:9' ? 768 : aspectRatio === '9:16' ? 1280 : 1024;
        }
        if (genConstraints.resolutions?.length) payload.resolution = resolution;
        if (genConstraints.qualities?.length) payload.quality = quality;
        if (genConstraints.steps?.max > 0) payload.steps = Math.min(genConstraints.steps.max, steps);

        const res = await api.generateImage(payload);
        if (res.items?.[0]) setPreviewItem(res.items[0]);
        onGalleryUpdated();
      } else if (subTab === 'edit') {
        if (sourceImages.length === 0) throw new Error('편집할 이미지를 업로드하세요.');
        if (!prompt.trim()) throw new Error('편집 지시 프롬프트를 입력하세요.');
        const res = await api.editImage({
          model: editModelId,
          images: sourceImages,
          image: sourceImages[0],
          prompt: prompt.trim(),
          aspect_ratio: editConstraints.aspectRatios?.includes(aspectRatio) ? aspectRatio : undefined,
          resolution: editConstraints.resolutions?.includes(resolution) ? resolution : undefined,
          safe_mode: safeMode,
          enhance_prompt: enhancePrompt,
        });
        if (res.item) setPreviewItem(res.item);
        onGalleryUpdated();
      } else if (subTab === 'upscale') {
        if (sourceImages.length === 0) throw new Error('업스케일할 이미지를 업로드하세요.');
        const res = await api.upscaleImage({
          imageDataUrl: sourceImages[0],
          scale: upscaleScale,
          creativity: upscaleCreativity,
        });
        if (res.item) setPreviewItem(res.item);
        onGalleryUpdated();
      } else if (subTab === 'remove-bg') {
        if (sourceImages.length === 0) throw new Error('배경을 제거할 이미지를 업로드하세요.');
        const res = await api.removeBg(sourceImages[0]);
        if (res.item) setPreviewItem(res.item);
        onGalleryUpdated();
      }
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const reuseGalleryImage = async (item: GalleryItem, target: ImageSubTab | 'video') => {
    try {
      const dataUrl = await urlToDataUrl(item.url);
      if (target === 'video') {
        onSendToVideo(dataUrl);
      } else {
        setSubTab(target);
        setSourceImages([dataUrl]);
        setMobilePane('controls');
        showToast(`${target} 모드로 이미지를 불러왔습니다.`, 'info');
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const openGalleryContextMenuForItem = (
    posOrEvent: React.MouseEvent | { x: number; y: number },
    item: GalleryItem
  ) => {
    const absUrl = item.url.startsWith('http') ? item.url : `${window.location.origin}${item.url}`;
    const isMouseEvt = 'preventDefault' in posOrEvent && typeof posOrEvent.preventDefault === 'function';
    const menuOptions: OpenContextMenuOptions = {
      title: item.prompt ? item.prompt.slice(0, 36) : item.model || '생성 이미지',
      subtitle: `${item.action || 'image'} · ${item.model || ''}`,
      items: [
        {
          label: '크게 보기 (전체 화면)',
          icon: Eye,
          onSelect: () =>
            openMediaViewer({
              kind: 'image',
              name: item.filename || 'venice-image.png',
              url: item.url,
              prompt: item.prompt,
              size: item.bytes,
            }),
        },
        {
          label: '이미지 복사',
          icon: Copy,
          onSelect: () => {
            void copyImage(item.url);
          },
        },
        { type: 'separator' as const },
        {
          label: '이미지 편집(Edit)에 불러오기',
          icon: Wand2,
          onSelect: () => reuseGalleryImage(item, 'edit'),
        },
        {
          label: '업스케일(2x~4x)에 불러오기',
          icon: Maximize2,
          onSelect: () => reuseGalleryImage(item, 'upscale'),
        },
        {
          label: '배경 제거에 불러오기',
          icon: Eraser,
          onSelect: () => reuseGalleryImage(item, 'remove-bg'),
        },
        {
          label: '영상 스튜디오로 보내기 (Img→Vid)',
          icon: Film,
          onSelect: () => reuseGalleryImage(item, 'video'),
        },
        ...(onSendToChat
          ? [
              {
                label: '채팅으로 보내서 이미지 분석',
                icon: MessageSquare,
                onSelect: async () => {
                  try {
                    const dataUrl = await urlToDataUrl(item.url);
                    onSendToChat(
                      {
                        id: `img_${Date.now()}`,
                        kind: 'image',
                        name: item.filename || 'venice-image.png',
                        mimeType: 'image/png',
                        dataUrl,
                      },
                      '이 이미지를 자세히 분석하고 개선 포인트를 알려줘.'
                    );
                  } catch (err: any) {
                    showToast(`전송 실패: ${err.message}`, 'error');
                  }
                },
              },
            ]
          : []),
        { type: 'separator' },
        ...(item.prompt
          ? [
              {
                label: '프롬프트 다시 입력창에 채우기',
                icon: Pencil,
                onSelect: () => {
                  setSubTab('generate');
                  setPrompt(item.prompt || '');
                  setMobilePane('controls');
                  showToast('프롬프트를 입력창에 채웠습니다.', 'info');
                },
              },
              {
                label: '프롬프트 복사',
                icon: Copy,
                onSelect: () => copyText(item.prompt || '', '프롬프트를 복사했습니다.'),
              },
            ]
          : []),
        {
          label: '이미지 URL 복사',
          icon: Copy,
          onSelect: () => copyText(absUrl, '이미지 URL을 복사했습니다.'),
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
            a.download = item.filename || 'venice-image.png';
            a.click();
          },
        },
        { type: 'separator' as const },
        {
          label: '갤러리에서 삭제',
          icon: Trash2,
          danger: true,
          onSelect: async () => {
            const ok = await askConfirm({
              title: '이미지 삭제',
              message: '이 이미지를 로컬 갤러리에서 영구 삭제할까요?',
              confirmText: '삭제',
              danger: true,
            });
            if (!ok) return;
            await api.deleteGalleryItem(item.id);
            if (previewItem?.id === item.id) setPreviewItem(null);
            onGalleryUpdated();
            showToast('이미지를 삭제했습니다.', 'info');
          },
        },
      ],
    };

    if (isMouseEvt) {
      openContextMenu(posOrEvent as React.MouseEvent, menuOptions);
    } else {
      openContextMenuAt({ ...menuOptions, x: (posOrEvent as { x: number; y: number }).x, y: (posOrEvent as { x: number; y: number }).y });
    }
  };

  const handleGalleryContextMenu = (e: React.MouseEvent, item: GalleryItem) => {
    openGalleryContextMenuForItem(e, item);
  };

  const handlePromptContextMenu = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    openContextMenu(e, {
      title: '이미지 프롬프트',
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

  const runLabel =
    subTab === 'generate'
      ? '이미지 생성'
      : subTab === 'edit'
      ? '이미지 편집 실행'
      : subTab === 'upscale'
      ? `${upscaleScale}x 업스케일 실행`
      : '배경 제거 실행';
  const runDoneLabel =
    subTab === 'generate'
      ? '생성 완료'
      : subTab === 'edit'
      ? '편집 완료'
      : subTab === 'upscale'
      ? '업스케일 완료'
      : '배경 제거 완료';

  /** 실행 버튼(GlassActionButton)용: handleRun 이 실패로 끝나면 거절 → 버튼이 오류 상태로 (메시지는 아래 오류 상자에 그대로) */
  const runAction = async () => {
    const ok = await handleRun();
    if (!ok) throw new Error('image-run-failed');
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
            { value: 'controls', label: '이미지 스튜디오' },
            { value: 'gallery', label: `갤러리 (${imageGallery.length})` },
          ]}
          highlightClassName={TAB_HIGHLIGHT}
          className="w-full [&_[role=radio]]:flex-1"
        />
      </div>

      {/* Left Controls Panel */}
      <aside
        className={`${
          mobilePane === 'controls' ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-[370px] shrink-0 bg-[#0d0f16] lg:border-r border-white/[0.07] flex-col flex-1 lg:flex-initial min-h-0 lg:h-full overflow-hidden`}
      >
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        <div>
          <h2 className="text-base font-bold ag-gradient-text">Venice Image Studio</h2>
          <p className="text-xs text-slate-400 mt-0.5">생성 · 멀티 이미지 편집 · 업스케일 · 배경 제거</p>
        </div>

        {/* Sub-tabs: 렌즈가 오가는 GlassTabs */}
        <GlassTabs
          aria-label="이미지 작업 모드"
          value={subTab}
          onValueChange={(v) => setSubTab(v)}
          options={[
            { value: 'generate', label: '생성', icon: <Sparkles /> },
            { value: 'edit', label: '편집', icon: <Wand2 /> },
            { value: 'upscale', label: '업스케일', icon: <Maximize2 /> },
            { value: 'remove-bg', label: '배경제거', icon: <Eraser /> },
          ]}
          highlightClassName={TAB_HIGHLIGHT}
          className="w-full [&_[role=radio]]:flex-1 [&_[role=radio]]:px-2"
        />

        {/* Model Selector */}
        {subTab === 'generate' && (
          <GlassSelect
            label={<span className={FIELD_LABEL}>Image Model ({imageModels.length})</span>}
            value={genModelId}
            onValueChange={(v) => {
              if (v != null) setGenModelId(v);
            }}
            options={imageModels.map((m) => ({ value: m.id, label: `${m.model_spec?.name || m.id} (${m.id})` }))}
            placeholder="모델 선택"
            className={`w-full ${SELECT_TRUNCATE}`}
          />
        )}

        {subTab === 'edit' && (
          <GlassSelect
            label={<span className={FIELD_LABEL}>Edit / Inpaint Model ({editModels.length})</span>}
            value={editModelId}
            onValueChange={(v) => {
              if (v != null) setEditModelId(v);
            }}
            options={editModels.map((m) => ({ value: m.id, label: `${m.model_spec?.name || m.id} (${m.id})` }))}
            placeholder="모델 선택"
            className={`w-full ${SELECT_TRUNCATE}`}
          />
        )}

        {/* Source Image Upload for Edit / Upscale / Remove BG */}
        {subTab !== 'generate' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className={FIELD_LABEL}>
                {subTab === 'edit' ? `원본 이미지 (최대 ${editConstraints.maxInputImages || 8}장 합성 가능)` : '원본 이미지'}
              </label>
              {sourceImages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSourceImages([])}
                  className="px-2 py-0.5 rounded-xl text-[11px] text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 cursor-pointer transition"
                >
                  초기화
                </button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple={subTab === 'edit'}
              className="hidden"
              onChange={(e) => handleUploadSource(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={DROPZONE}
            >
              <Upload className="w-4 h-4" />
              클릭해서 이미지 업로드
            </button>
            {sourceImages.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {sourceImages.map((src, i) => (
                  <div key={i} className="relative rounded-xl overflow-hidden border border-white/10 aspect-square">
                    <img src={src} alt="" className="w-full h-full object-cover" />
                    {/* 이미지 위의 맑은 유리 버튼 (뒤의 그림을 휘어 보임) */}
                    <GlassButton
                      size="sm"
                      aria-label="이 이미지 빼기"
                      title="빼기"
                      icon={<X />}
                      onClick={() => setSourceImages((prev) => prev.filter((_, idx) => idx !== i))}
                      className="absolute top-1.5 right-1.5 w-8 !px-0"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Prompt */}
        {(subTab === 'generate' || subTab === 'edit') && (
          <>
            <div>
              <label className={FIELD_LABEL}>Prompt</label>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onContextMenu={handlePromptContextMenu}
                placeholder={
                  subTab === 'generate'
                    ? '생성할 이미지를 자유롭게 묘사하세요...'
                    : '이미지를 어떻게 수정/합성할지 입력하세요...'
                }
                className={FROSTED_TEXTAREA}
              />
            </div>

            {subTab === 'generate' && (
              <div className="flex flex-col gap-1">
                <label className={FIELD_LABEL}>Negative Prompt (Optional)</label>
                <GlassInput
                  aria-label="Negative Prompt"
                  value={negativePrompt}
                  onValueChange={(v) => setNegativePrompt(v)}
                  placeholder="제외할 요소..."
                  clearLabel="지우기"
                  className="w-full"
                />
              </div>
            )}

            {/* 선택(48px)이 있는 줄: 입력도 lg(48px) */}
            <div className="grid grid-cols-2 gap-3">
              <GlassSelect
                label={<span className={FIELD_LABEL}>Aspect Ratio</span>}
                value={aspectRatio}
                onValueChange={(v) => {
                  if (v != null) setAspectRatio(v);
                }}
                options={(
                  (subTab === 'generate' ? genConstraints.aspectRatios : editConstraints.aspectRatios) || [
                    '1:1',
                    '16:9',
                    '9:16',
                    '4:3',
                    '3:4',
                  ]
                ).map((r: string) => ({ value: r, label: r }))}
                placeholder="선택"
                className="w-full"
              />

              {((subTab === 'generate' && genConstraints.resolutions?.length) ||
                (subTab === 'edit' && editConstraints.resolutions?.length)) && (
                <GlassSelect
                  label={<span className={FIELD_LABEL}>Resolution</span>}
                  value={resolution}
                  onValueChange={(v) => {
                    if (v != null) setResolution(v);
                  }}
                  options={(subTab === 'generate' ? genConstraints.resolutions : editConstraints.resolutions).map(
                    (r: string) => ({ value: r, label: r })
                  )}
                  placeholder="선택"
                  className="w-full"
                />
              )}

              {subTab === 'generate' && genConstraints.qualities?.length && (
                <GlassSelect
                  label={<span className={FIELD_LABEL}>Quality</span>}
                  value={quality}
                  onValueChange={(v) => {
                    if (v != null) setQuality(v);
                  }}
                  options={genConstraints.qualities.map((q: string) => ({ value: q, label: q }))}
                  placeholder="선택"
                  className="w-full"
                />
              )}

              {subTab === 'generate' && (
                <div className="flex flex-col gap-2">
                  <label className={FIELD_LABEL}>Variants (1-4)</label>
                  <GlassInput
                    size="lg"
                    type="number"
                    min={1}
                    max={4}
                    aria-label="Variants (1-4)"
                    value={String(variants)}
                    onValueChange={(v) => setVariants(Math.max(1, Math.min(4, Number(v) || 1)))}
                    clearable={false}
                    inputClassName="font-mono"
                    className="w-full"
                  />
                </div>
              )}
            </div>

            {subTab === 'generate' && styles.length > 0 && (
              <GlassSelect
                label={<span className={FIELD_LABEL}>Style Preset ({styles.length})</span>}
                value={stylePreset || NO_STYLE}
                onValueChange={(v) => setStylePreset(!v || v === NO_STYLE ? '' : v)}
                options={[{ value: NO_STYLE, label: 'None' }, ...styles.map((st) => ({ value: st, label: st }))]}
                className={`w-full ${SELECT_TRUNCATE}`}
              />
            )}

            {subTab === 'generate' && (
              <div className="grid grid-cols-2 gap-3">
                {genConstraints.steps?.max > 0 && (
                  <div className="flex flex-col gap-1">
                    <label className={FIELD_LABEL}>Steps (max {genConstraints.steps.max})</label>
                    <GlassInput
                      type="number"
                      min={1}
                      max={genConstraints.steps.max}
                      aria-label="Steps"
                      value={String(steps)}
                      onValueChange={(v) => setSteps(Number(v))}
                      clearable={false}
                      inputClassName="font-mono"
                      className="w-full"
                    />
                  </div>
                )}
                <div className="flex flex-col gap-1">
                  <label className={FIELD_LABEL}>Seed (Optional)</label>
                  <GlassInput
                    aria-label="Seed"
                    value={seed}
                    onValueChange={(v) => setSeed(v)}
                    placeholder="Random"
                    clearLabel="지우기"
                    inputClassName="font-mono"
                    className="w-full"
                  />
                </div>
              </div>
            )}

            {/* 켬/끔: Switch (글자 왼쪽, 스위치 오른쪽 — 원래 배치 그대로) */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <div className={SWITCH_ROW}>
                  <Switch
                    size="sm"
                    labelSide="left"
                    label="Uncensored (Safe Mode OFF)"
                    checked={!safeMode}
                    onChange={(on) => setSafeMode(!on)}
                    color={ACCENT}
                  />
                </div>
              </div>
              <div className={SWITCH_ROW}>
                <Switch
                  size="sm"
                  labelSide="left"
                  label="AI Prompt Enhance"
                  checked={enhancePrompt}
                  onChange={(on) => setEnhancePrompt(on)}
                  color={ACCENT}
                />
              </div>
            </div>
          </>
        )}

        {/* Upscale options: RangeSlider (값은 원래처럼 소수까지 오른쪽에 표시) */}
        {subTab === 'upscale' && (
          <div className="space-y-4">
            <div className={SLIDER_WRAP}>
              <RangeSlider
                label="Upscale Factor"
                min={2}
                max={4}
                step={1}
                value={upscaleScale}
                onChange={(v) => setUpscaleScale(Math.round(v))}
                showValue={false}
                color={ACCENT}
              />
              <span className={SLIDER_VALUE}>{upscaleScale}x</span>
            </div>
            <div className={SLIDER_WRAP}>
              <RangeSlider
                label="Creativity"
                min={0}
                max={0.02}
                step={0.002}
                value={upscaleCreativity}
                onChange={(v) => setUpscaleCreativity(Number(v.toFixed(3)))}
                showValue={false}
                color={ACCENT}
              />
              <span className={SLIDER_VALUE}>{upscaleCreativity}</span>
            </div>
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        </div>

        {/* 이 화면이 있는 이유인 한 가지 동작: GlassActionButton (방울이 녹아들고, 끝나면 1.6초 뒤 다시 떨어짐) */}
        <div className="shrink-0 p-3 sm:p-4 border-t border-white/[0.07] bg-[#0d0f16]">
          <GlassActionButton
            size="lg"
            material="tinted"
            className="w-full bg-indigo-500 text-white"
            icon={<Sparkles />}
            onAction={runAction}
            pendingLabel="Venice 처리 중…"
            successLabel={runDoneLabel}
            errorLabel="실패 · 다시 시도"
            resetAfter={1600}
          >
            {runLabel}
          </GlassActionButton>
        </div>
      </aside>

      {/* Right Local Gallery & Lightbox */}
      <main
        className={`${
          mobilePane === 'gallery' ? 'block' : 'hidden'
        } lg:block flex-1 min-h-0 overflow-y-auto p-4 sm:p-6`}
      >
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <h3 className="text-sm font-semibold text-slate-200">로컬 이미지 갤러리 ({imageGallery.length})</h3>
          <span className="text-[11px] font-mono text-slate-500">data/media/images/ 에 자동 저장됨</span>
        </div>

        {imageGallery.length === 0 ? (
          <div className="h-[55vh] flex flex-col items-center justify-center text-slate-500 text-xs gap-2 text-center px-4">
            <Sparkles className="w-8 h-8 opacity-30" />
            아직 생성된 이미지가 없습니다. 프롬프트를 입력해 생성해 보세요.
          </div>
        ) : (
          <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-4">
            {imageGallery.map((item) => (
              <div
                key={item.id}
                onContextMenu={(e) => handleGalleryContextMenu(e, item)}
                className="group rounded-2xl overflow-hidden bg-[#111520] border border-white/[0.08] hover:border-indigo-400/40 transition flex flex-col"
              >
                <MediaInteractiveWrapper
                  className="aspect-square bg-[#080a0f] overflow-hidden cursor-zoom-in relative"
                  title="좌클릭/터치로 크게 보기 · 우클릭/길게 눌러 메뉴"
                  onOpen={() =>
                    openMediaViewer({
                      kind: 'image',
                      name: item.filename || 'venice-image.png',
                      url: item.url,
                      prompt: item.prompt,
                      size: item.bytes,
                    })
                  }
                  onContextAction={(pos, evt) => openGalleryContextMenuForItem(evt || pos, item)}
                >
                  <img src={item.url} alt={item.prompt || ''} draggable={false} className="w-full h-full object-cover" />
                  {/* 그림 위의 작은 글래스 카드 (작업 종류) */}
                  <GlassCard className="absolute top-2 left-2 rounded-lg px-2 py-0.5 text-[10px] font-mono">
                    {item.action || 'image'}
                  </GlassCard>
                  {/* 그림 위의 맑은 유리 아이콘 버튼 */}
                  <GlassButton
                    size="sm"
                    data-no-media-trigger="true"
                    aria-label="이미지 액션 메뉴"
                    title="이미지 액션 메뉴 (우클릭)"
                    icon={<MoreVertical />}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleGalleryContextMenu(e, item);
                    }}
                    className="absolute top-2 right-2 w-8 !px-0"
                  />
                </MediaInteractiveWrapper>
                <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                  <div className="text-[11.5px] text-slate-300 line-clamp-2">{item.prompt || item.model}</div>
                  {/* 촘촘한 줄: 평범한 버튼 + 부드러운 둥근 hover */}
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => reuseGalleryImage(item, 'edit')}
                      className="px-2 py-1 rounded-xl bg-[#292a33]/45 hover:bg-[#43454c]/45 text-[10.5px] text-slate-300 hover:text-white cursor-pointer transition"
                    >
                      편집
                    </button>
                    <button
                      type="button"
                      onClick={() => reuseGalleryImage(item, 'upscale')}
                      className="px-2 py-1 rounded-xl bg-[#292a33]/45 hover:bg-[#43454c]/45 text-[10.5px] text-slate-300 hover:text-white cursor-pointer transition"
                    >
                      업스케일
                    </button>
                    <button
                      type="button"
                      onClick={() => reuseGalleryImage(item, 'video')}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-xl bg-violet-500/15 hover:bg-violet-500/30 text-[10.5px] text-violet-200 cursor-pointer transition"
                    >
                      <Film className="w-3 h-3" /> 영상화
                    </button>
                    <a
                      href={item.url}
                      download={item.filename || 'venice-image.png'}
                      className="ml-auto p-1 rounded-xl hover:bg-[#33353d]/45 text-slate-400 hover:text-white transition"
                      title="다운로드"
                      aria-label="다운로드"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteGalleryItem(item.id);
                        onGalleryUpdated();
                      }}
                      className="p-1 rounded-xl hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer transition"
                      title="삭제"
                      aria-label="삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Lightbox Modal (큰 그림 보기 — 구조는 그대로, 버튼만 유리) */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="max-w-4xl w-full max-h-[92dvh] flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => handleGalleryContextMenu(e, previewItem)}
          >
            <img
              src={previewItem.url}
              alt={previewItem.prompt || ''}
              className="max-h-[72dvh] sm:max-h-[76vh] w-full rounded-2xl border border-white/15 object-contain bg-[#090b10]"
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-2 text-xs text-slate-300">
              <span className="truncate">{previewItem.prompt}</span>
              <div className="flex items-center justify-end gap-2 shrink-0">
                <GlassButton
                  asChild
                  size="sm"
                  material="tinted"
                  className="bg-[#32343c] text-white"
                  icon={<Download />}
                  iconPosition="start"
                >
                  <a href={previewItem.url} download={previewItem.filename || 'venice.png'}>
                    다운로드
                  </a>
                </GlassButton>
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-[#32343c] text-white"
                  onClick={() => setPreviewItem(null)}
                >
                  닫기
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

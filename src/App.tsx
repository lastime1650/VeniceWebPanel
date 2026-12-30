import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { StudioTabs } from './glass/StudioTabs';
import { ScreenSweep, playSweep } from './glass/ScreenSweep';
import {
  Smile,
  MessageSquare,
  TerminalSquare,
  Image as ImageIcon,
  Film,
  Music,
  Settings,
  Sparkles,
  Wifi,
  WifiOff,
  Copy,
  RefreshCw,
  Volume2,
  Wand2,
  Plus,
  Swords,
  Brain,
} from 'lucide-react';
import { api } from './api';
import { onLive } from './liveEvents';
import { ErrorBoundary, ScreenError } from './components/ErrorBoundary';
import type {
  Attachment,
  GalleryItem,
  PublicSettings,
  StudioTab,
  VeniceCharacter,
  VeniceModel,
} from './types';
import { ContextMenuProvider, useContextMenu, type ContextMenuItem } from './components/ContextMenu';
import { ChatAgentView } from './components/ChatAgentView';
import { SecureContextBanner } from './components/SecureContextBanner';
import { ArenaView } from './components/ArenaView';
import { CommandHubView, type HubSection } from './components/CommandHubView';
import { ImageStudio } from './components/ImageStudio';
import { VideoStudio } from './components/VideoStudio';
import { AudioMusicStudio } from './components/AudioMusicStudio';
import { SettingsView } from './components/SettingsView';
import { QuestionCenter } from './components/QuestionCenter';
import { StartScreen, useServerStart } from './components/StartScreen';
import { refreshPush, startPushPresence } from './push';
import { scheduleRunView, scheduleToastKind } from './components/scheduleStatus';
// three.js/VRM은 무거우므로 캐릭터 탭을 처음 열 때만 불러온다
const CharacterTalkView = lazy(() => import('./character/CharacterTalkView'));

export interface ChatIncomingPayload {
  id: string;
  mode?: 'chat' | 'agent';
  prompt?: string;
  attachment?: Attachment;
  newSession?: boolean;
  /** Open this session (from a notification) */
  openSessionId?: string;
  /** Open this side panel (from a notification) */
  openPanel?: 'browser';
}

export default function App() {
  return (
    <ErrorBoundary fallback={(error, retry) => <ScreenError error={error} onRetry={retry} />}>
      <ContextMenuProvider>
        <VeniceStudioShell />
      </ContextMenuProvider>
    </ErrorBoundary>
  );
}

function VeniceStudioShell() {
  const { openContextMenu, copyText, showToast } = useContextMenu();
  const [tab, setTab] = useState<StudioTab>('agent');
  const [characterVisited, setCharacterVisited] = useState(false);
  useEffect(() => {
    if (tab === 'character') setCharacterVisited(true);
  }, [tab]);
  const [chatAgentMode, setChatAgentMode] = useState<'chat' | 'agent'>('agent');
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [textModels, setTextModels] = useState<VeniceModel[]>([]);
  const [imageModels, setImageModels] = useState<VeniceModel[]>([]);
  const [editModels, setEditModels] = useState<VeniceModel[]>([]);
  const [videoModels, setVideoModels] = useState<VeniceModel[]>([]);
  const [ttsModels, setTtsModels] = useState<VeniceModel[]>([]);
  const [asrModels, setAsrModels] = useState<VeniceModel[]>([]);
  const [musicModels, setMusicModels] = useState<VeniceModel[]>([]);
  const [imageStyles, setImageStyles] = useState<string[]>([]);
  const [characters, setCharacters] = useState<VeniceCharacter[]>([]);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);

  // Cross-studio handoffs (used by right-click context menus and quick actions)
  const [videoIncomingImage, setVideoIncomingImage] = useState<string | null>(null);
  const [imageIncomingPrompt, setImageIncomingPrompt] = useState<string | null>(null);
  const [audioIncomingTts, setAudioIncomingTts] = useState<string | null>(null);
  const [chatIncoming, setChatIncoming] = useState<ChatIncomingPayload | null>(null);
  const [hubSection, setHubSection] = useState<HubSection>('memory');

  // tag: the same tag as the server's push for this event, so the two collapse into one notification.
  const notifyIfBackgrounded = useCallback(
    (title: string, body: string, tag = 'venice-agent') => {
      if (settings?.notificationsEnabled === false) return;
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
        const options = { body: body.slice(0, 140), tag, icon: '/icon-192.png', badge: '/badge-96.png' };
        // Android browsers only show notifications through the service worker.
        const viaWorker = navigator.serviceWorker?.getRegistration?.().then((reg) => {
          if (!reg) throw new Error('no service worker');
          return reg.showNotification(title, options);
        });
        Promise.resolve(viaWorker)
          .then((done) => {
            if (viaWorker === undefined) throw new Error('no service worker');
            return done;
          })
          .catch(() => {
            try {
              new Notification(title, options);
            } catch {}
          });
      }
    },
    [settings?.notificationsEnabled]
  );

  // Subscribe to Cron Automation Scheduler completion notifications
  useEffect(() => {
    return onLive('schedule_done', (run: { jobId?: string; jobName: string; status: string; outcome?: string; verified?: boolean }) => {
      const view = scheduleRunView(run);
      showToast(`예약 작업 "${run.jobName}" ${view.label}`, scheduleToastKind(view.tone));
      notifyIfBackgrounded(`Venice 예약 작업 ${view.label}: ${run.jobName}`, `결과: ${view.label}`, `schedule-${run.jobId || run.jobName}`);
    });
  }, [showToast, notifyIfBackgrounded]);

  const loadGallery = useCallback(async () => {
    try {
      setGallery(await api.getGallery());
    } catch {}
  }, []);

  const loadCatalog = useCallback(async (refresh = false): Promise<boolean> => {
    try {
      const [allModels, styles, chars] = await Promise.all([
        api.getModels('all', refresh),
        api.getImageStyles().catch(() => []),
        api.getCharacters().catch(() => []),
      ]);
      setTextModels(allModels.filter((m) => m.type === 'text'));
      setImageModels(allModels.filter((m) => m.type === 'image'));
      setEditModels(allModels.filter((m) => m.type === 'inpaint'));
      setVideoModels(allModels.filter((m) => m.type === 'video'));
      setTtsModels(allModels.filter((m) => m.type === 'tts'));
      setAsrModels(allModels.filter((m) => m.type === 'asr'));
      setMusicModels(allModels.filter((m) => m.type === 'music'));
      setImageStyles(styles);
      setCharacters(chars);
      if (refresh) showToast('모델 카탈로그를 새로고침했습니다.', 'success');
      return true;
    } catch (err) {
      console.error('Failed to load Venice catalog:', err);
      if (refresh) showToast('카탈로그 새로고침에 실패했습니다.', 'error');
      return false;
    }
  }, [showToast]);

  const { start, askNow } = useServerStart((next, waited) => {
    setSettings(next);
    if (waited) loadGallery();
  });

  const firstCatalog = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    firstCatalog.current = loadCatalog(false);
    loadGallery();
  }, [loadCatalog, loadGallery]);

  // Without the list of models there is nothing to choose: asked for again until it is there (a server or a
  // connection that has just started)
  const online = settings !== null;
  useEffect(() => {
    if (!online) return;
    let over = false;
    let timer: number | undefined;
    const waits = [0, 2000, 5000, 15_000, 30_000];
    const again = async (last: Promise<boolean> | null) => {
      if ((await last) || over) return;
      timer = window.setTimeout(() => void again(loadCatalog(false)), waits.shift() ?? 60_000);
    };
    void again(firstCatalog.current);
    return () => {
      over = true;
      window.clearTimeout(timer);
    };
  }, [online, loadCatalog]);

  const sendToChat = useCallback(
    (payload: Omit<ChatIncomingPayload, 'id'>) => {
      const targetMode = payload.mode || chatAgentMode;
      setChatAgentMode(targetMode);
      setTab(targetMode);
      setChatIncoming({ ...payload, mode: targetMode, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` });
    },
    [chatAgentMode]
  );

  // Web Push: keep this device's subscription current and tell the server when the app is on screen.
  useEffect(() => {
    const stop = startPushPresence();
    void refreshPush();
    return stop;
  }, []);

  // Opened from a notification: ?open=<sessionId>&mode=agent|chat&panel=browser on a new window, or
  // a message from the service worker to a window that is already open.
  useEffect(() => {
    const apply = (search: string) => {
      const p = new URLSearchParams(search);
      const open = p.get('open') || undefined;
      const panel = p.get('panel') === 'browser' ? ('browser' as const) : undefined;
      if (!open && !panel) return false;
      const mode = p.get('mode') === 'chat' ? 'chat' : 'agent';
      if (open) {
        try {
          localStorage.setItem(`venice.activeSession.${mode}`, open);
        } catch {}
      }
      sendToChat({ mode, openSessionId: open, openPanel: panel });
      return true;
    };
    if (apply(window.location.search)) window.history.replaceState(null, '', window.location.pathname);
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'venice-open' && typeof e.data.url === 'string') apply(new URL(e.data.url, window.location.origin).search);
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendToImagePrompt = useCallback(
    (prompt: string) => {
      setImageIncomingPrompt(prompt);
      setTab('image');
      showToast('이미지 스튜디오 프롬프트로 보냈습니다.', 'info');
    },
    [showToast]
  );

  const sendToAudioTts = useCallback(
    (text: string) => {
      setAudioIncomingTts(text);
      setTab('audio');
      showToast('오디오 스튜디오(TTS)로 보냈습니다.', 'info');
    },
    [showToast]
  );

  const navItems: Array<{
    id: StudioTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'chat', label: '일반 대화', shortLabel: '대화', icon: MessageSquare },
    { id: 'character', label: '캐릭터 대화', shortLabel: '캐릭터', icon: Smile },
    { id: 'agent', label: '에이전트', shortLabel: '에이전트', icon: TerminalSquare },
    { id: 'arena', label: '아레나', shortLabel: '아레나', icon: Swords },
    { id: 'hub', label: '메모리·허브', shortLabel: '허브', icon: Brain },
    { id: 'image', label: '이미지', shortLabel: '이미지', icon: ImageIcon },
    { id: 'video', label: '영상', shortLabel: '영상', icon: Film },
    { id: 'audio', label: '오디오', shortLabel: '오디오', icon: Music },
  ];

  const applyTab = (next: StudioTab) => {
    if (next === 'chat' || next === 'agent') {
      setChatAgentMode(next);
    }
    setTab(next);
  };
  const sweepRef = useRef<HTMLCanvasElement>(null);
  const switchTab = (next: StudioTab, from: 'left' | 'bottom' = 'left') => {
    if (next === tab) return;
    applyTab(next);
    playSweep(sweepRef.current, from);
  };

  const handleGlobalContextMenu = (e: React.MouseEvent) => {
    const selectedText = window.getSelection()?.toString().trim() || '';
    const items: ContextMenuItem[] = [];

    if (selectedText) {
      items.push(
        { type: 'header', label: `선택한 텍스트 (${selectedText.length}자)` },
        {
          label: '선택 텍스트 복사',
          icon: Copy,
          shortcut: 'Ctrl+C',
          onSelect: () => copyText(selectedText, '선택한 텍스트를 복사했습니다.'),
        },
        {
          label: '선택 텍스트로 AI에게 질문',
          icon: MessageSquare,
          onSelect: () =>
            sendToChat({
              prompt: `다음 내용에 대해 자세히 설명해줘:\n\n> ${selectedText.replace(/\n/g, '\n> ')}`,
            }),
        },
        {
          label: '선택 텍스트로 음성(TTS) 생성',
          icon: Volume2,
          onSelect: () => sendToAudioTts(selectedText),
        },
        {
          label: '선택 텍스트로 이미지 생성',
          icon: Wand2,
          onSelect: () => sendToImagePrompt(selectedText),
        },
        { type: 'separator' }
      );
    }

    items.push(
      { type: 'header', label: 'Venice Studio 빠른 이동' },
      ...navItems.map((item) => ({
        label: item.label,
        icon: item.icon,
        checked: tab === item.id,
        onSelect: () => switchTab(item.id),
      })),
      {
        label: '설정',
        icon: Settings,
        checked: tab === 'settings',
        onSelect: () => setTab('settings'),
      },
      { type: 'separator' },
      {
        label: '새 에이전트 세션 시작',
        icon: Plus,
        onSelect: () => sendToChat({ mode: 'agent', newSession: true }),
      },
      {
        label: '새 일반 대화 시작',
        icon: MessageSquare,
        onSelect: () => sendToChat({ mode: 'chat', newSession: true }),
      },
      { type: 'separator' },
      {
        label: '모델 카탈로그 새로고침',
        icon: RefreshCw,
        onSelect: () => loadCatalog(true),
      }
    );

    openContextMenu(e, {
      title: 'Venice Studio',
      subtitle: settings?.apiKeyConfigured ? 'Private AI Workbench' : 'API Key 미설정',
      items,
    });
  };

  const handleNavContextMenu = (e: React.MouseEvent, targetTab: StudioTab, label: string) => {
    const items: ContextMenuItem[] = [
      {
        label: `${label} 열기`,
        icon: Sparkles,
        checked: tab === targetTab,
        onSelect: () => switchTab(targetTab),
      },
    ];
    if (targetTab === 'chat' || targetTab === 'agent') {
      items.push({
        label: targetTab === 'agent' ? '새 에이전트 세션 시작' : '새 대화 시작',
        icon: Plus,
        onSelect: () => sendToChat({ mode: targetTab, newSession: true }),
      });
    }
    if (targetTab === 'image' || targetTab === 'video' || targetTab === 'audio') {
      items.push({
        label: '로컬 갤러리 새로고침',
        icon: RefreshCw,
        onSelect: async () => {
          await loadGallery();
          showToast('갤러리를 새로고침했습니다.', 'success');
        },
      });
    }
    items.push(
      { type: 'separator' },
      {
        label: '모델 카탈로그 새로고침',
        icon: RefreshCw,
        onSelect: () => loadCatalog(true),
      },
      {
        label: '설정 열기',
        icon: Settings,
        onSelect: () => setTab('settings'),
      }
    );
    openContextMenu(e, { title: label, items });
  };

  const railOptions = [...navItems, { id: 'settings' as StudioTab, label: '설정', shortLabel: '설정', icon: Settings }].map((item) => {
    const Icon = item.icon;
    return { value: item.id, label: item.shortLabel, icon: <Icon className="w-4 h-4" />, 'aria-label': item.label };
  });

  return (
    <div
      onContextMenu={handleGlobalContextMenu}
      className="glass-shell flex flex-col md:flex-row h-[var(--app-h,100dvh)] w-full overflow-hidden text-[#e6e8ef]"
    >
      <div className="glass-backdrop" aria-hidden />
      <QuestionCenter />
      <ScreenSweep stripRef={sweepRef} />
      {/* 데스크톱 왼쪽 레일: 젖빛 판 + 렌즈가 오가는 세로 탭 */}
      <nav
        className="glass-panel hidden md:flex w-[118px] tall:w-[82px] shrink-0 m-2 mr-0 rounded-[26px] flex-col items-stretch py-2.5 px-2 gap-2.5 z-30 relative"
        onContextMenu={(e) => {
          const el = (e.target as HTMLElement).closest('[data-value]') as HTMLElement | null;
          const id = el?.dataset.value as StudioTab | undefined;
          const item = id && [...navItems, { id: 'settings' as StudioTab, label: '설정' }].find((n) => n.id === id);
          if (item) handleNavContextMenu(e, item.id, item.label);
        }}
      >
        <div
          className="mx-auto w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-400 p-[1px] shadow-lg shadow-indigo-950/60"
          title="Venice Studio — Private AI & Agent IDE"
        >
          <div className="w-full h-full rounded-[15px] bg-[#0c0f18]/80 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-indigo-200" />
          </div>
        </div>
        <StudioTabs
          aria-label="스튜디오 화면"
          orientation="vertical"
          size="lg"
          value={tab}
          onValueChange={(v) => switchTab(v as StudioTab, 'left')}
          options={railOptions}
          highlightClassName="bg-white/90 dark:bg-indigo-500/45"
          className="w-full flex-1 min-h-0 justify-evenly !rounded-[20px] [&_[role=radio]]:px-2 [&_[role=radio]]:!h-12 max-tall:[&_[role=radio]]:justify-start tall:[&_[role=radio]]:flex-col tall:[&_[role=radio]]:!gap-1 tall:[&_[role=radio]]:!px-0 tall:[&_[role=radio]]:!h-14 tall:[&_[role=radio]]:!rounded-2xl tall:[&_[role=radio]>span]:!rounded-2xl tall:[&_[role=radio]]:!text-xs"
        />
        <div className="flex justify-center">
          <div
            title={!settings ? '서버를 기다리는 중' : settings.apiKeyConfigured ? `Venice API 연결됨 (${settings.apiKeySource})` : 'Venice API 키 미설정'}
            className={`w-9 h-9 rounded-2xl flex items-center justify-center border ${
              !settings
                ? 'bg-white/5 border-white/10 text-slate-500'
                : settings.apiKeyConfigured
                  ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                  : 'bg-rose-500/15 border-rose-400/30 text-rose-300'
            }`}
          >
            {settings?.apiKeyConfigured ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
          </div>
        </div>
      </nav>

      {/* Main Content Surface */}
      <div className="relative z-10 flex-1 min-w-0 min-h-0 h-full overflow-hidden">
        {!settings ? (
          <StartScreen start={start} onAskNow={askNow} />
        ) : (
          <>
            <div className={tab === 'chat' || tab === 'agent' ? 'flex h-full w-full min-h-0' : 'hidden'}>
              <ErrorBoundary fallback={(error, retry) => <ScreenError error={error} onRetry={retry} />}>
              <ChatAgentView
                mode={chatAgentMode}
                textModels={textModels}
                characters={characters}
                settings={settings}
                onSettingsChange={setSettings}
                onGalleryUpdated={loadGallery}
                incomingPayload={chatIncoming}
                onConsumeIncoming={() => setChatIncoming(null)}
                onSendToAudioTts={sendToAudioTts}
                onSendToImagePrompt={sendToImagePrompt}
                onOpenHub={(sec) => {
                  setHubSection(sec);
                  setTab('hub');
                }}
                onOpenArena={() => setTab('arena')}
                onNotifyComplete={notifyIfBackgrounded}
              />
              </ErrorBoundary>
            </div>
            {/* 캐릭터 대화: 한 번 열면 탭을 옮겨도 유지 (VRM·오디오 재로딩 방지) */}
            {characterVisited && (
              <div className={tab === 'character' ? 'h-full w-full' : 'hidden'}>
                <ErrorBoundary fallback={(error, retry) => <ScreenError error={error} onRetry={retry} />}>
                  <Suspense fallback={<div className="h-full flex items-center justify-center text-xs text-slate-400">캐릭터 대화 불러오는 중…</div>}>
                    <CharacterTalkView />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}
            {/* 이 아래 탭들은 옮길 때마다 새로 그려진다: 오류도 그 탭에만 남는다 */}
            <ErrorBoundary resetKey={tab} fallback={(error, retry) => <ScreenError error={error} onRetry={retry} />}>
            {tab === 'arena' && (
              <ArenaView
                textModels={textModels}
                settings={settings}
                onContinueInChat={(p) => sendToChat({ mode: 'chat', prompt: p })}
              />
            )}
            {tab === 'hub' && (
              <CommandHubView
                settings={settings}
                onSettingsChange={setSettings}
                textModels={textModels}
                initialSection={hubSection}
                onSendToChat={(payload) => sendToChat(payload)}
              />
            )}
            {tab === 'image' && (
              <ImageStudio
                imageModels={imageModels}
                editModels={editModels}
                styles={imageStyles}
                gallery={gallery}
                onGalleryUpdated={loadGallery}
                incomingPrompt={imageIncomingPrompt}
                onClearIncomingPrompt={() => setImageIncomingPrompt(null)}
                onSendToVideo={(dataUrl) => {
                  setVideoIncomingImage(dataUrl);
                  setTab('video');
                }}
                onSendToChat={(attachment, promptText) => {
                  sendToChat({ mode: 'chat', attachment, prompt: promptText });
                  showToast('채팅 입력창에 이미지를 첨부했습니다.', 'success');
                }}
              />
            )}
            {tab === 'video' && (
              <VideoStudio
                videoModels={videoModels}
                gallery={gallery}
                onGalleryUpdated={loadGallery}
                incomingImageDataUrl={videoIncomingImage}
                onClearIncomingImage={() => setVideoIncomingImage(null)}
                onSendToChat={(attachment, promptText) => {
                  sendToChat({ mode: 'chat', attachment, prompt: promptText });
                  showToast('채팅 입력창에 영상을 보냈습니다.', 'success');
                }}
              />
            )}
            {tab === 'audio' && (
              <AudioMusicStudio
                ttsModels={ttsModels}
                asrModels={asrModels}
                musicModels={musicModels}
                gallery={gallery}
                onGalleryUpdated={loadGallery}
                incomingTtsText={audioIncomingTts}
                onClearIncomingTts={() => setAudioIncomingTts(null)}
                onSendToChat={(promptText) => {
                  sendToChat({ mode: 'chat', prompt: promptText });
                  showToast('채팅 입력창으로 텍스트를 보냈습니다.', 'success');
                }}
              />
            )}
            {tab === 'settings' && (
              <SettingsView
                settings={settings}
                textModels={textModels}
                onSettingsChange={setSettings}
                onRefreshCatalog={() => loadCatalog(true)}
              />
            )}
            </ErrorBoundary>
          </>
        )}
      </div>

      {/* 폰 아래 탭: 가로 StudioTabs (아이콘) — 넘치면 옆으로 밀어서 */}
      <nav
        aria-label="Mobile Navigation"
        className="kb-hide glass-panel flex md:hidden shrink-0 z-30 mx-2 mb-2 rounded-[24px] px-1 py-1 pb-safe relative"
      >
        <StudioTabs
          aria-label="스튜디오 화면"
          size="md"
          value={tab}
          onValueChange={(v) => switchTab(v as StudioTab, 'bottom')}
          options={railOptions.map((o) => ({ ...o, label: '' }))}
          highlightClassName="bg-white/90 dark:bg-indigo-500/45"
          className="w-full [touch-action:pan-y_pinch-zoom] [&_[role=radio]]:flex-1 [&_[role=radio]]:min-w-0 [&_[role=radio]]:!px-0"
        />
      </nav>
      <SecureContextBanner />
    </div>
  );
}

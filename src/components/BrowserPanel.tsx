import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Globe,
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Plus,
  X,
  Monitor,
  Smartphone,
  Camera,
  Power,
  PowerOff,
  Loader2,
  Send,
  ArrowUp,
  ArrowDown,
  Bug,
  Copy,
  Download,
  Radio,
  ExternalLink,
  AlertTriangle,
  CornerDownLeft,
  Plug,
  AppWindow,
  FolderInput,
  Keyboard,
  Sparkles,
} from 'lucide-react';
import { api } from '../api';
import { usePageShown } from '../liveEvents';
import type {
  Attachment,
  BrowserCursorState,
  BrowserDialogItem,
  BrowserDownloadItem,
  BrowserStatus,
} from '../types';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판: 연결 방식·뷰포트·다이얼로그 정책 = GlassTabs, 헤드리스·실시간 = Switch, 주소창·원격 입력 = GlassInput,
// 탐색·도구 = 유리 버튼 묶음, 연결/이동/전송 = 색 유리 버튼. 라이브 화면·탭 줄·로그·다운로드 목록은 평범한 판 그대로.
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { Switch } from './liquid-glass/controls/Switch';

interface BrowserPanelProps {
  defaultMode?: 'managed' | 'cdp';
  defaultCdpUrl?: string;
  defaultHeadless?: boolean;
  activeWorkspace?: string;
  onWorkspaceFileAdded?: () => void;
  onAttachScreenshot?: (attachment: Attachment, suggestedPrompt?: string) => void;
  onSendPrompt?: (prompt: string) => void;
}

function formatBytes(n: number) {
  if (!n || n < 1024) return `${n || 0} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const BrowserPanel: React.FC<BrowserPanelProps> = ({
  defaultMode = 'cdp',
  defaultCdpUrl = 'http://127.0.0.1:9222',
  defaultHeadless = false,
  activeWorkspace,
  onWorkspaceFileAdded,
  onAttachScreenshot,
  onSendPrompt,
}) => {
  const { openContextMenu, copyText, showToast } = useContextMenu();

  const [status, setStatus] = useState<BrowserStatus | null>(null);
  const [connectMode, setConnectMode] = useState<'managed' | 'cdp'>(defaultMode);
  const [cdpUrl, setCdpUrl] = useState(defaultCdpUrl);
  const [headless, setHeadless] = useState(defaultHeadless);
  const [urlInput, setUrlInput] = useState('https://www.google.com');
  const [remoteText, setRemoteText] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [liveSync, setLiveSync] = useState(true);
  const [streamConnected, setStreamConnected] = useState(false);
  const [liveFps, setLiveFps] = useState(0);
  const [cursorState, setCursorState] = useState<BrowserCursorState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadMsg, setUploadMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffMsg, setHandoffMsg] = useState('');
  const [srSaid, setSrSaid] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const prevHandoffIdRef = useRef<string | null>(null);
  const handoffRef = useRef<HTMLElement | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloads, setDownloads] = useState<BrowserDownloadItem[]>([]);
  const [dialogs, setDialogs] = useState<BrowserDialogItem[]>([]);
  const [dialogPolicy, setDialogPolicy] = useState<'accept' | 'dismiss'>('accept');
  const [viewportFocused, setViewportFocused] = useState(false);
  const [dragGuide, setDragGuide] = useState<{
    x1Pct: number;
    y1Pct: number;
    x2Pct: number;
    y2Pct: number;
  } | null>(null);
  const [logs, setLogs] = useState<{
    consoleLogs: Array<{ type: string; text: string; url: string; time: string }>;
    networkErrors: Array<{ method: string; url: string; status?: number; reason: string; time: string }>;
  }>({ consoleLogs: [], networkErrors: [] });
  const [clickRipple, setClickRipple] = useState<{ xPct: number; yPct: number; id: number; actor: 'ai' | 'user' } | null>(null);

  const imgRef = useRef<HTMLImageElement>(null);
  const viewportBoxRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; xPct: number; yPct: number; clientX: number; clientY: number } | null>(null);
  const wheelPendingRef = useRef<{ dx: number; dy: number; timer: number | null }>({ dx: 0, dy: 0, timer: null });
  const pollingRef = useRef(false);
  const frameTimesRef = useRef<number[]>([]);
  const lastPulseIdRef = useRef<number>(0);
  const viewportRef = useRef<{ width: number; height: number }>({ width: 1280, height: 800 });
  // Real page size in CSS px: the screencast frame metadata (deviceWidth/Height), else the page's own
  // innerWidth/innerHeight. status.viewport is only the configured default for a browser attached over
  // CDP (1280×800), so mapping taps with it put them in the wrong place (mobile QA 2026-12-12).
  const frameSizeRef = useRef<{ width: number; height: number } | null>(null);
  const evalSizeRef = useRef<{ width: number; height: number } | null>(null);
  const [, setPageSizeTick] = useState(0);
  const pageSize = () => frameSizeRef.current || evalSizeRef.current || status?.viewport || viewportRef.current;
  // Live remote typing: after a tap on a text field in the remote page, the phone's own keyboard writes
  // straight into it (the strip below mirrors its value; edits are sent as keystrokes).
  const remoteWrapRef = useRef<HTMLDivElement>(null);
  const [remoteLive, setRemoteLive] = useState(false);
  const [remoteSecret, setRemoteSecret] = useState(false);
  const remoteSentRef = useRef('');
  const remoteQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const remoteTimerRef = useRef<number | null>(null);

  const refreshFrame = useCallback(async (silent = false) => {
    if (pollingRef.current) return;
    pollingRef.current = true;
    try {
      const st = await api.getBrowserStatus();
      setStatus(st);
      if (st.viewport) viewportRef.current = st.viewport;
      if (st.cursor) setCursorState(st.cursor);
      if (st.connected) {
        if (st.url && st.url !== 'about:blank') {
          setUrlInput((prev) => (document.activeElement?.getAttribute('data-browser-url') ? prev : st.url));
        }
        const shot = await api.getBrowserScreenshot(false, 'jpeg');
        setScreenshotUrl(shot.dataUrl);
        setStatus((prev) => ({ ...(prev || shot), ...shot }));
      } else {
        setScreenshotUrl('');
      }
      if (!silent) setError('');
    } catch (err: any) {
      if (!silent) setError(err.message);
    } finally {
      pollingRef.current = false;
    }
  }, []);

  const refreshLogs = useCallback(async () => {
    try {
      const [logRes, dlgRes] = await Promise.all([api.getBrowserLogs(), api.getBrowserDialogs()]);
      setLogs(logRes);
      setDialogs(dlgRes.dialogs || []);
      if (dlgRes.policy?.action) setDialogPolicy(dlgRes.policy.action);
    } catch {}
  }, []);

  const refreshDownloads = useCallback(async () => {
    try {
      const res = await api.getBrowserDownloads();
      setDownloads(res.downloads || []);
    } catch {}
  }, []);

  // Real-time CDP Screencast + AI Cursor SSE Subscription
  const pageShown = usePageShown();
  useEffect(() => {
    if (!liveSync || !pageShown) {
      setStreamConnected(false);
      setLiveFps(0);
      return;
    }

    let closed = false;
    const es = new EventSource('/api/browser/stream');

    es.onopen = () => {
      if (!closed) setStreamConnected(true);
    };

    es.onerror = () => {
      if (!closed) setStreamConnected(false);
    };

    es.addEventListener('status', (evt) => {
      if (closed) return;
      try {
        const st = JSON.parse((evt as MessageEvent).data) as BrowserStatus;
        setStatus(st);
        if (st.viewport) viewportRef.current = st.viewport;
        if (st.cursor) setCursorState(st.cursor);
        if (st.connected && st.url && st.url !== 'about:blank') {
          setUrlInput((prev) => (document.activeElement?.getAttribute('data-browser-url') ? prev : st.url));
        }
        if (!st.connected) {
          setScreenshotUrl('');
          setLiveFps(0);
        }
      } catch {}
    });

    es.addEventListener('frame', (evt) => {
      if (closed) return;
      try {
        const frame = JSON.parse((evt as MessageEvent).data) as {
          dataUrl: string;
          width?: number;
          height?: number;
          timestamp?: number;
          source?: string;
        };
        if (frame.dataUrl) {
          setScreenshotUrl(frame.dataUrl);
        }
        if (frame.width && frame.height) {
          viewportRef.current = { width: frame.width, height: frame.height };
          // Only screencast frames carry the page's real size (snapshot frames repeat the configured default)
          if (frame.source === 'screencast') {
            const prev = frameSizeRef.current;
            if (!prev || prev.width !== frame.width || prev.height !== frame.height) {
              frameSizeRef.current = { width: frame.width, height: frame.height };
              setPageSizeTick((n) => n + 1);
            }
          }
        }
        const now = Date.now();
        frameTimesRef.current.push(now);
        const cutoff = now - 1500;
        while (frameTimesRef.current.length > 0 && frameTimesRef.current[0] < cutoff) {
          frameTimesRef.current.shift();
        }
        setLiveFps(Math.round((frameTimesRef.current.length / 1.5) * 10) / 10);
      } catch {}
    });

    es.addEventListener('cursor', (evt) => {
      if (closed) return;
      try {
        const c = JSON.parse((evt as MessageEvent).data) as BrowserCursorState;
        setCursorState(c);
        if (c.clickPulseId && c.clickPulseId !== lastPulseIdRef.current) {
          lastPulseIdRef.current = c.clickPulseId;
          const vp = frameSizeRef.current || evalSizeRef.current || viewportRef.current;
          const xPct = Math.max(0, Math.min(100, (c.x / Math.max(1, vp.width)) * 100));
          const yPct = Math.max(0, Math.min(100, (c.y / Math.max(1, vp.height)) * 100));
          const pulseId = Date.now() + c.clickPulseId;
          setClickRipple({ xPct, yPct, id: pulseId, actor: c.actor || 'ai' });
          window.setTimeout(() => {
            setClickRipple((curr) => (curr && curr.id === pulseId ? null : curr));
          }, 560);
        }
      } catch {}
    });

    es.addEventListener('downloads', (evt) => {
      if (closed) return;
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          downloads?: BrowserDownloadItem[];
          latest?: BrowserDownloadItem;
        };
        if (Array.isArray(data.downloads)) setDownloads(data.downloads);
        if (data.latest?.status === 'completed') {
          showToast(`브라우저 다운로드 완료: ${data.latest.filename}`, 'success');
        }
      } catch {}
    });

    es.addEventListener('dialog', (evt) => {
      if (closed) return;
      try {
        const rec = JSON.parse((evt as MessageEvent).data) as BrowserDialogItem;
        setDialogs((prev) => [rec, ...prev].slice(0, 30));
      } catch {}
    });

    es.addEventListener('logs', (evt) => {
      if (closed) return;
      try {
        const counts = JSON.parse((evt as MessageEvent).data) as {
          consoleErrorCount: number;
          networkErrorCount: number;
        };
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                consoleErrorCount: counts.consoleErrorCount,
                networkErrorCount: counts.networkErrorCount,
              }
            : prev
        );
      } catch {}
    });

    const fpsDecay = window.setInterval(() => {
      const now = Date.now();
      const cutoff = now - 1500;
      while (frameTimesRef.current.length > 0 && frameTimesRef.current[0] < cutoff) {
        frameTimesRef.current.shift();
      }
      setLiveFps(Math.round((frameTimesRef.current.length / 1.5) * 10) / 10);
    }, 1000);

    return () => {
      closed = true;
      window.clearInterval(fpsDecay);
      es.close();
      setStreamConnected(false);
    };
  }, [liveSync, pageShown]);

  useEffect(() => {
    if (!liveSync) {
      refreshFrame(true);
    }
  }, [liveSync, refreshFrame]);

  useEffect(() => {
    if (!status?.connected || !logsOpen) return;
    refreshLogs();
    const timer = window.setInterval(refreshLogs, 2000);
    return () => window.clearInterval(timer);
  }, [status?.connected, logsOpen, refreshLogs]);

  const handleConnect = async () => {
    setBusy(true);
    setError('');
    try {
      const st = await api.connectBrowser({
        mode: connectMode,
        cdpUrl: '',
        headless,
      });
      setStatus(st);
      if ((!st.url || st.url === 'about:blank') && urlInput.trim()) {
        await api.navigateBrowser(urlInput.trim());
      }
      await refreshFrame();
      showToast(
        connectMode === 'cdp' ? '내장 브라우저에 연결했습니다.' : 'Playwright 모드 브라우저를 시작했습니다.',
        'success'
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConnectCustom = async () => {
    setBusy(true);
    setError('');
    try {
      const st = await api.connectBrowser({ mode: 'cdp', cdpUrl: cdpUrl.trim() });
      setStatus(st);
      await refreshFrame();
      showToast(`CDP 주소(${cdpUrl.trim()})에 연결했습니다.`, 'success');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // The page asked for files (its file chooser is held): send files from this device.
  const handlePickFiles = async (list: FileList | null) => {
    const files = list ? Array.from(list) : [];
    if (!files.length) return;
    setUploadMsg('');
    setUploadPct(0);
    try {
      const total = files.reduce((n, f) => n + f.size, 0);
      const st = await api.uploadBrowserFiles(files, (sent, all) => setUploadPct(Math.round((sent / (all || total || 1)) * 100)));
      setStatus(st);
      setUploadMsg(`${files.length}개 파일을 페이지에 넣었어요 (${formatBytes(total)}).`);
      // The banner closes as soon as the page has its files, so say it where it stays visible.
      showToast(`${files.length}개 파일을 페이지에 넣었어요 (${formatBytes(total)}).`, 'success');
    } catch (err: any) {
      setUploadMsg(err.message);
    } finally {
      setUploadPct(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCancelDownload = async (id: string) => {
    try {
      await api.cancelBrowserDownload(id);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAdblockSite = async (allow: boolean) => {
    const site = status?.adblock?.site;
    if (!site) return;
    try {
      const ab = await api.setBrowserAdblock({ site, allow });
      setStatus((prev) => (prev ? { ...prev, adblock: ab } : prev));
      showToast(allow ? `${site}에서는 광고를 막지 않아요. 새로고침하면 적용돼요.` : `${site}에서도 다시 광고를 막아요.`, 'info');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleHandoffDone = async () => {
    const h = status?.handoff;
    if (!h || handoffBusy) return;
    setHandoffBusy(true);
    setHandoffMsg('');
    try {
      const st = await api.resolveBrowserHandoff(h.kind === 'user' ? 'done' : 'check', h.id);
      setStatus(st);
      if (st.handoff && h.kind !== 'user') setHandoffMsg('아직 확인 화면이에요. 화면의 확인을 끝낸 뒤 다시 눌러 주세요.');
    } catch (err: any) {
      setHandoffMsg(err.message);
    } finally {
      setHandoffBusy(false);
    }
  };

  const handleHandoffExtend = async () => {
    const h = status?.handoff;
    if (!h || handoffBusy) return;
    setHandoffBusy(true);
    try {
      setStatus(await api.resolveBrowserHandoff('extend', h.id));
    } catch (err: any) {
      setHandoffMsg(err.message);
    } finally {
      setHandoffBusy(false);
    }
  };

  // Countdown while an agent waits; announce the end; enlarge a shrunk screen for the check.
  const handoffId = status?.handoff?.id || null;
  const waitUntil = status?.handoff?.waitUntil;
  useEffect(() => {
    if (!waitUntil) return;
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [waitUntil]);
  useEffect(() => {
    const prev = prevHandoffIdRef.current;
    prevHandoffIdRef.current = handoffId;
    if (handoffId && handoffId !== prev) {
      setHandoffMsg('');
      setSrSaid('');
      // The person has to see and tap the check: close the drawers that cover the page, and
      // enlarge a shrunk screen (on a phone even before the first frame has arrived).
      setDownloadsOpen(false);
      setLogsOpen(false);
      const img = imgRef.current;
      const shrunk = img && img.naturalWidth ? img.clientWidth < img.naturalWidth * 0.6 : window.innerWidth < 768;
      if (shrunk) setZoom(2);
      window.setTimeout(() => handoffRef.current?.focus(), 50);
    } else if (!handoffId && prev) {
      setSrSaid('확인이 끝났어요. 에이전트가 이어서 진행해요.');
      setZoom(1);
    }
  }, [handoffId]);

  const handleLaunchVisibleCdp = async () => {
    setBusy(true);
    setError('');
    try {
      const portMatch = cdpUrl.match(/:(\d+)/);
      const port = portMatch ? Number(portMatch[1]) : 9222;
      const st = await api.launchCdpBrowser({ port, startUrl: urlInput.trim() || 'https://www.google.com' });
      setConnectMode('cdp');
      setStatus(st);
      await refreshFrame();
      showToast(`디버깅 브라우저(포트 ${port})를 열고 연결했습니다.`, 'success');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (wheelPendingRef.current.timer !== null) {
      window.clearTimeout(wheelPendingRef.current.timer);
      wheelPendingRef.current = { dx: 0, dy: 0, timer: null };
    }
    setBusy(true);
    try {
      const st = await api.disconnectBrowser();
      setStatus(st);
      setScreenshotUrl('');
      setCursorState(null);
      setLiveFps(0);
      showToast('브라우저 연결을 해제했습니다.', 'info');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleNavigate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const target = urlInput.trim();
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      const st = await api.navigateBrowser(target);
      setStatus(st);
      await refreshFrame();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (payload: Record<string, any>) => {
    setError('');
    try {
      const st = await api.browserAction(payload);
      setStatus(st);
      await refreshFrame();
    } catch (err: any) {
      setError(err.message);
    }
  };

  // The page's own size, measured once per connection / page (backs up the screencast metadata)
  const connectedUrl = status?.connected ? status?.url || 'about:blank' : '';
  useEffect(() => {
    if (!connectedUrl) {
      frameSizeRef.current = null;
      evalSizeRef.current = null;
      setRemoteLive(false);
      return;
    }
    let gone = false;
    const t = window.setTimeout(() => {
      api
        .evalBrowserJs('[window.innerWidth, window.innerHeight]')
        .then((r) => {
          if (gone) return;
          const v = JSON.parse(r.result || 'null');
          if (Array.isArray(v) && v[0] > 0 && v[1] > 0) {
            evalSizeRef.current = { width: Number(v[0]), height: Number(v[1]) };
            setPageSizeTick((n) => n + 1);
          }
        })
        .catch(() => {});
    }, 700);
    return () => {
      gone = true;
      window.clearTimeout(t);
    };
  }, [connectedUrl]);

  // Is a text field focused in the remote page? Puts its caret at the end and reads its value.
  const REMOTE_FOCUS_JS = `(() => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    if (!a || a === document.body) return null;
    const tag = a.tagName, t = String(a.type || '').toLowerCase();
    const field = tag === 'TEXTAREA' || (tag === 'INPUT' && !['button','submit','checkbox','radio','range','color','file','image','reset','hidden'].includes(t));
    if (!field && !a.isContentEditable) return null;
    if (field) { try { a.setSelectionRange(a.value.length, a.value.length); } catch (e) {} }
    return { value: field && t !== 'password' ? a.value : '', secret: t === 'password', append: !field || t === 'password' };
  })()`;

  const focusRemoteStrip = () => {
    // Focus at once (keeps the tap's user activation, so the phone keyboard opens), then put the
    // caret at the end once React has written the remote value into the field
    const go = () => {
      const el = remoteWrapRef.current?.querySelector('input, textarea') as HTMLInputElement | null;
      if (!el) return;
      if (document.activeElement !== el) el.focus();
      try {
        const n = el.value.length;
        el.setSelectionRange(n, n);
      } catch {}
    };
    go();
    window.setTimeout(go, 60);
  };

  const checkRemoteFocus = async () => {
    try {
      const r = await api.evalBrowserJs(REMOTE_FOCUS_JS);
      const info = JSON.parse(r.result || 'null') as { value: string; secret: boolean; append: boolean } | null;
      if (info && typeof info.value === 'string') {
        // Append mode (password, rich editors): the strip starts empty and only what you type is sent
        remoteSentRef.current = info.append ? '' : info.value;
        setRemoteText(remoteSentRef.current);
        setRemoteSecret(Boolean(info.secret));
        setRemoteLive(true);
        focusRemoteStrip();
      } else {
        setRemoteLive(false);
        // Tapped something that isn't a text field: put the phone keyboard away
        const act = document.activeElement as HTMLElement | null;
        if (act && remoteWrapRef.current?.contains(act)) act.blur();
      }
    } catch {
      setRemoteLive(false);
    }
  };

  // Send the difference between what the remote field has and the strip's text: Backspace back to the
  // first changed character, then type the rest (keystrokes, so page scripts and frameworks see input).
  const syncRemote = (next: string) => {
    remoteQueueRef.current = remoteQueueRef.current
      .then(async () => {
        const prev = remoteSentRef.current;
        if (next === prev) return;
        let p = 0;
        while (p < prev.length && p < next.length && prev[p] === next[p]) p++;
        const del = prev.length - p;
        if (del > 8) {
          await api.browserAction({ action: 'type', text: next, clear: true, pressEnter: false, actor: 'user' });
        } else {
          for (let i = 0; i < del; i++) await api.browserAction({ action: 'press', key: 'Backspace', actor: 'user' });
          const add = next.slice(p);
          if (add) await api.browserAction({ action: 'type', text: add, clear: false, pressEnter: false, actor: 'user' });
        }
        remoteSentRef.current = next;
      })
      .catch((err: any) => setError(err?.message || String(err)));
    return remoteQueueRef.current;
  };

  const scheduleRemoteSync = (next: string) => {
    if (remoteTimerRef.current !== null) window.clearTimeout(remoteTimerRef.current);
    remoteTimerRef.current = window.setTimeout(() => {
      remoteTimerRef.current = null;
      void syncRemote(next);
    }, 220);
  };

  const flushRemoteSync = (next: string) => {
    if (remoteTimerRef.current !== null) {
      window.clearTimeout(remoteTimerRef.current);
      remoteTimerRef.current = null;
    }
    return syncRemote(next);
  };

  const mapPointerToViewport = (e: React.MouseEvent<HTMLImageElement>) => {
    const img = imgRef.current;
    const vp = pageSize();
    if (!img || !vp) return null;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return {
      x: Math.round(relX * vp.width),
      y: Math.round(relY * vp.height),
      xPct: relX * 100,
      yPct: relY * 100,
    };
  };

  const handleScreenPointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    if (e.button !== 0) return;
    const pt = mapPointerToViewport(e);
    if (!pt) return;
    // Desktop keys go through the focused viewport; on touch keep the phone keyboard on the strip
    if (e.pointerType !== 'touch') viewportBoxRef.current?.focus();
    dragStartRef.current = { ...pt, clientX: e.clientX, clientY: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleScreenPointerMove = (e: React.PointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const moved = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    if (moved < 12) return;
    const pt = mapPointerToViewport(e);
    if (!pt) return;
    setDragGuide({ x1Pct: start.xPct, y1Pct: start.yPct, x2Pct: pt.xPct, y2Pct: pt.yPct });
  };

  const handleScreenPointerUp = async (e: React.PointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    setDragGuide(null);
    if (!start || e.button !== 0) return;
    const pt = mapPointerToViewport(e);
    if (!pt) return;
    const moved = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    if (moved >= 14) {
      await runAction({
        action: 'drag',
        fromX: start.x,
        fromY: start.y,
        toX: pt.x,
        toY: pt.y,
        actor: 'user',
      });
    } else {
      const pulseId = Date.now();
      setClickRipple({ xPct: pt.xPct, yPct: pt.yPct, id: pulseId, actor: 'user' });
      window.setTimeout(() => {
        setClickRipple((curr) => (curr && curr.id === pulseId ? null : curr));
      }, 520);
      if (remoteLive && remoteText !== remoteSentRef.current) await flushRemoteSync(remoteText);
      await runAction({ action: 'click', x: pt.x, y: pt.y, actor: 'user' });
      void checkRemoteFocus();
    }
  };

  // Native non-passive wheel listener so preventDefault() never triggers Chromium passive-listener console errors
  const connectedFlag = Boolean(status?.connected);
  useEffect(() => {
    const el = viewportBoxRef.current;
    if (!el || !connectedFlag) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const pending = wheelPendingRef.current;
      pending.dx += e.deltaX;
      pending.dy += e.deltaY;
      if (pending.timer === null) {
        pending.timer = window.setTimeout(() => {
          const dx = Math.round(pending.dx);
          const dy = Math.round(pending.dy);
          pending.dx = 0;
          pending.dy = 0;
          pending.timer = null;
          if (dx !== 0 || dy !== 0) {
            api.browserAction({ action: 'scroll', deltaX: dx, deltaY: dy, actor: 'user' }).catch(() => {});
          }
        }, 140);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      if (wheelPendingRef.current.timer !== null) {
        window.clearTimeout(wheelPendingRef.current.timer);
        wheelPendingRef.current = { dx: 0, dy: 0, timer: null };
      }
    };
  }, [connectedFlag, Boolean(screenshotUrl)]);

  const handleViewportKeyDown = async (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!status?.connected) return;
    // Shift+Esc leaves the live view (every other key goes to the remote page).
    if (e.key === 'Escape' && e.shiftKey) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).blur();
      return;
    }
    // Allow browser DevTools / reload shortcuts to pass through if meta/alt held alone
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
    e.preventDefault();
    e.stopPropagation();

    if (e.ctrlKey && e.key.length === 1) {
      await runAction({ action: 'press', key: `Control+${e.key.toLowerCase()}`, actor: 'user' });
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      await runAction({ action: 'type', text: e.key, clear: false, pressEnter: false, actor: 'user' });
      return;
    }
    const specialKeys = new Set([
      'Enter',
      'Backspace',
      'Tab',
      'Escape',
      'Delete',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Home',
      'End',
      'PageUp',
      'PageDown',
      'Space',
    ]);
    if (specialKeys.has(e.key)) {
      const mods = [e.shiftKey && 'Shift', e.altKey && 'Alt'].filter(Boolean).join('+');
      await runAction({ action: 'press', key: mods ? `${mods}+${e.key}` : e.key, actor: 'user' });
    }
  };

  const handleCopyDownloadToWorkspace = async (item: BrowserDownloadItem) => {
    try {
      const res = await api.copyBrowserDownloadToWorkspace({
        filename: item.filename,
        workspace: activeWorkspace,
      });
      onWorkspaceFileAdded?.();
      showToast(`"${res.path}"(으)로 워크스페이스에 복사했습니다.`, 'success');
    } catch (err: any) {
      showToast(`복사 실패: ${err.message}`, 'error');
    }
  };

  const handleSendScreenshotToChat = async (annotate = false) => {
    if (!onAttachScreenshot) return;
    try {
      const shot = await api.getBrowserScreenshot(false, 'png', annotate);
      onAttachScreenshot(
        {
          id: `bshot_${Date.now()}`,
          kind: 'image',
          name: `browser-${annotate ? 'som-' : ''}${(shot.title || 'page').slice(0, 22).replace(/[^a-zA-Z0-9가-힣_-]+/g, '_')}.png`,
          mimeType: 'image/png',
          dataUrl: shot.dataUrl,
        },
        annotate
          ? `현재 제어 중인 브라우저 화면(${shot.url})의 Set-of-Mark 번호([ref])가 표시된 스크린샷을 보고 다음 작업을 진행해줘.`
          : `현재 제어 중인 브라우저 화면(${shot.url})을 보고 UI/동작 상태를 분석해줘.`
      );
      showToast(
        annotate ? 'Set-of-Mark 번호 캡처를 채팅에 첨부했습니다.' : '브라우저 스크린샷을 채팅 입력창에 첨부했습니다.',
        'success'
      );
    } catch (err: any) {
      showToast(`스크린샷 첨부 실패: ${err.message}`, 'error');
    }
  };

  const handleScreenContextMenu = (e: React.MouseEvent<HTMLImageElement>) => {
    const pt = mapPointerToViewport(e);
    openContextMenu(e, {
      title: status?.title || '라이브 브라우저',
      subtitle: status?.url || '',
      items: [
        ...(pt
          ? [
              {
                label: `이 위치 클릭 (${pt.x}, ${pt.y})`,
                icon: Globe,
                onSelect: () => runAction({ action: 'click', x: pt.x, y: pt.y, actor: 'user' }),
              },
              {
                label: `이 위치에 마우스 올리기 (Hover)`,
                icon: Radio,
                onSelect: () => runAction({ action: 'hover', x: pt.x, y: pt.y, actor: 'user' }),
              },
            ]
          : []),
        {
          label: '페이지 새로고침',
          icon: RotateCw,
          onSelect: () => runAction({ action: 'reload' }),
        },
        {
          label: '새 탭 열기',
          icon: Plus,
          onSelect: () => runAction({ action: 'newTab', url: 'https://www.google.com' }),
        },
        { type: 'separator' },
        ...(onAttachScreenshot
          ? [
              {
                label: '스크린샷 채팅 첨부 (AI 시각 분석)',
                icon: Camera,
                onSelect: () => handleSendScreenshotToChat(false),
              },
              {
                label: 'Set-of-Mark([번호]) Vision 캡처 첨부',
                icon: Camera,
                onSelect: () => handleSendScreenshotToChat(true),
              },
            ]
          : []),
        {
          label: '스크린샷 PNG 다운로드',
          icon: Download,
          onSelect: async () => {
            try {
              const shot = await api.getBrowserScreenshot(false, 'png');
              const a = document.createElement('a');
              a.href = shot.dataUrl;
              a.download = 'venice-browser.png';
              a.click();
              showToast('브라우저 스크린샷을 저장했습니다.', 'success');
            } catch (err: any) {
              showToast(err.message, 'error');
            }
          },
        },
        {
          label: 'DOM 스냅샷 복사',
          icon: Copy,
          onSelect: async () => {
            try {
              const snap = await api.getBrowserSnapshot();
              await copyText(JSON.stringify(snap, null, 2), 'DOM 스냅샷을 복사했습니다.');
            } catch (err: any) {
              showToast(err.message, 'error');
            }
          },
        },
        {
          label: '현재 URL 복사',
          icon: Copy,
          disabled: !status?.url,
          onSelect: () => copyText(status?.url || '', 'URL을 복사했습니다.'),
        },
        { type: 'separator' },
        {
          label: '데스크톱 뷰포트 (1280×800)',
          icon: Monitor,
          checked: status?.viewport?.width === 1280,
          onSelect: () => runAction({ action: 'viewport', width: 1280, height: 800 }),
        },
        {
          label: '모바일 뷰포트 (390×844)',
          icon: Smartphone,
          checked: status?.viewport?.width === 390,
          onSelect: () => runAction({ action: 'viewport', width: 390, height: 844 }),
        },
        { type: 'separator' },
        {
          label: '브라우저 연결 해제',
          icon: PowerOff,
          danger: true,
          onSelect: handleDisconnect,
        },
      ],
    });
  };

  const handoff = status?.handoff || null;
  let handoffHost = '';
  try {
    handoffHost = handoff?.url ? new URL(handoff.url).host : '';
  } catch {}
  const secondsLeft = handoff?.waitUntil ? Math.max(0, Math.round((Date.parse(handoff.waitUntil) - nowTick) / 1000)) : null;
  const handoffBanner = handoff ? (
    <section
      ref={handoffRef}
      tabIndex={-1}
      aria-labelledby="handoff-title"
      className="px-3 py-2.5 border-b border-amber-300/40 bg-amber-950/80 text-amber-50 space-y-2 shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
    >
      <div role="alert" className="text-[12.5px] leading-relaxed">
        <b id="handoff-title">{handoff.kind === 'user' ? '직접 해 주세요' : '사람 확인이 필요해요'}</b>
        {handoffHost ? (
          <>
            {' · '}
            <b className="font-mono">{handoffHost}</b>
          </>
        ) : null}
        <br />
        {handoff.kind === 'user'
          ? `에이전트 요청: ${handoff.reason}`
          : '아래 화면에서 직접 확인을 끝내 주세요. 통과하면 에이전트가 이어서 진행해요.'}
      </div>
      {handoff.kind !== 'user' && (
        <p className="text-[11.5px] text-amber-100">
          진짜 사람 확인은 체크박스를 누르거나 그림을 고르는 것뿐이에요. 명령어 붙여넣기, 프로그램 설치, 비밀번호나 카드 번호를 요구하면 가짜예요. 그때는 아무것도 하지 마세요.
        </p>
      )}
      {handoffMsg && <p className="text-[11.5px] text-amber-200">{handoffMsg}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <GlassButton size="lg" disabled={handoffBusy} onClick={() => void handleHandoffDone()} className="bg-amber-400 text-amber-950 font-semibold">
          {handoff.kind === 'user' ? '다 했어요' : '확인 끝났어요'}
        </GlassButton>
        {secondsLeft !== null && (
          <>
            <span className="text-[11.5px] text-amber-100 tabular-nums">
              에이전트가 {Math.floor(secondsLeft / 60)}분 {String(secondsLeft % 60).padStart(2, '0')}초 더 기다려요
            </span>
            <GlassButton size="lg" disabled={handoffBusy} onClick={() => void handleHandoffExtend()} className="text-amber-100">
              5분 더 기다리기
            </GlassButton>
          </>
        )}
      </div>
    </section>
  ) : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#090b10]">
      <div role="status" aria-live="polite" className="sr-only">
        {srSaid}
      </div>
      {handoffBanner}
      {status?.connected && status.fileChooser && (
        <section aria-labelledby="chooser-title" className="px-3 py-2.5 border-b border-sky-300/40 bg-sky-950/80 text-sky-50 space-y-2 shrink-0">
          <p className="text-[12.5px]">
            <b id="chooser-title">페이지가 파일을 요청해요</b>
            {status.fileChooser.accept ? ` · 형식 ${status.fileChooser.accept}` : ''}
            {status.fileChooser.multiple ? ' · 여러 개 가능' : ''}
            <br />이 기기의 파일을 고르면 그대로 페이지에 들어가요. 크기 제한은 없어요. 에이전트가 작업 폴더의 파일로 채울 수도 있어요.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple={status.fileChooser.multiple}
            accept={status.fileChooser.accept || undefined}
            className="sr-only"
            id="browser-chooser-input"
            onChange={(e) => void handlePickFiles(e.target.files)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <GlassButton size="lg" disabled={uploadPct !== null} onClick={() => fileInputRef.current?.click()} className="bg-sky-400 text-sky-950 font-semibold">
              {uploadPct !== null ? `올리는 중 ${uploadPct}%` : '파일 고르기'}
            </GlassButton>
            {uploadMsg && <span className="text-[11.5px] text-sky-100">{uploadMsg}</span>}
          </div>
        </section>
      )}
      {/* Not Connected Setup View */}
      {!status?.connected ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="p-3.5 rounded-2xl bg-[#111522] border border-indigo-400/25 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center">
                <Globe className="w-4 h-4 text-indigo-300" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-100">하이브리드 라이브 브라우저</div>
                <div className="text-[11px] text-slate-400">
                  에이전트 자동 제어 + PC/모바일 원격 직접 조작
                </div>
              </div>
            </div>

            {/* Mode Switcher: 렌즈가 오가는 두 갈래 */}
            <GlassTabs
              aria-label="브라우저 연결 방식"
              size="sm"
              value={connectMode}
              onValueChange={(m) => setConnectMode(m)}
              options={[
                { value: 'cdp', icon: <Plug />, label: '내장 브라우저 (권장)' },
                { value: 'managed', icon: <AppWindow />, label: 'Playwright 내장' },
              ]}
              highlightClassName="bg-white/90 dark:bg-indigo-500/45"
              className="w-full [&_[role=radio]]:flex-1"
            />

            {connectMode === 'managed' ? (
              <div className="space-y-2.5 text-xs">
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  설치된 시스템 Edge/Chrome을 전용 프로필(<code className="text-indigo-300">data/browser-profile</code>)로 구동합니다. 로그인 세션이 유지됩니다.
                </div>
                {status?.executablePath && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-[#090b10] border border-white/[0.07] font-mono text-[10.5px] text-emerald-300 truncate">
                    감지됨: {status.executablePath}
                  </div>
                )}
                {/* 켜기/끄기 설정 = Switch (줄 왼쪽 글, 오른쪽 스위치) */}
                <div className="px-3 py-2 rounded-xl bg-[#0a0d16] border border-white/10 [&>div]:flex [&>div]:w-full [&>div]:justify-between">
                  <Switch
                    size="sm"
                    checked={headless}
                    onChange={(v) => setHeadless(v)}
                    label="백그라운드(Headless) 실행"
                    labelSide="left"
                  />
                </div>
                <GlassInput
                  value={urlInput}
                  onValueChange={(v: string) => setUrlInput(v)}
                  placeholder="시작 URL (예: http://127.0.0.1:3847)"
                  aria-label="시작 URL"
                  clearLabel="지우기"
                  inputClassName="font-mono"
                  className="w-full"
                />
                <GlassButton
                  material="tinted"
                  disabled={busy}
                  onClick={() => {
                    void handleConnect();
                  }}
                  iconPosition="start"
                  icon={busy ? <Loader2 className="animate-spin" /> : <Power />}
                  className="w-full bg-indigo-500 text-white"
                >
                  내장 브라우저 시작
                </GlassButton>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  내장 브라우저(Microsoft Edge, 별도 프로필)를 띄우거나 이미 떠 있는 창에 다시 연결합니다. 광고·추적기를 막고, 파일 크기 제한 없이 내려받고 올릴 수 있어요. 평소 쓰는 브라우저의 로그인과는 섞이지 않아요.
                </div>
                <GlassButton
                  material="tinted"
                  size="lg"
                  disabled={busy}
                  onClick={() => {
                    void handleConnect();
                  }}
                  iconPosition="start"
                  icon={busy ? <Loader2 className="animate-spin" /> : <Power />}
                  className="w-full bg-indigo-500 text-white"
                >
                  내장 브라우저 열기
                </GlassButton>

                <details className="text-[11px] text-slate-400">
                  <summary className="cursor-pointer py-1">고급: CDP 주소로 직접 연결</summary>
                <GlassInput
                  value={cdpUrl}
                  onValueChange={(v: string) => setCdpUrl(v)}
                  placeholder="http://127.0.0.1:9222"
                  aria-label="CDP 주소"
                  clearLabel="지우기"
                  inputClassName="font-mono"
                  className="w-full"
                />
                <div className="flex gap-2">
                  <GlassButton
                    disabled={busy || !cdpUrl.trim()}
                    onClick={() => {
                      void handleConnectCustom();
                    }}
                    iconPosition="start"
                    icon={busy ? <Loader2 className="animate-spin" /> : <ExternalLink />}
                    className="flex-1 text-sky-200"
                  >
                    이 주소로 연결
                  </GlassButton>
                </div>
                </details>
              </div>
            )}

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-[11.5px] text-rose-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{error}</span>
              </div>
            )}
          </div>

          <div className="p-3 rounded-xl bg-[#1b1d27]/45 border border-white/[0.07] text-[11px] text-slate-400 space-y-1">
            <div className="font-semibold text-slate-200">에이전트 자동 브라우저 제어 팁</div>
            <p className="leading-relaxed">
              브라우저를 미리 켜두지 않아도 에이전트에게 &quot;구글에서 검색해서 스크린샷 찍어줘&quot; 또는 &quot;로컬 웹페이지 열고 버튼 클릭 테스트해줘&quot;라고 지시하면 자동으로 브라우저를 열어 작업합니다.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Tab Strip */}
          {/* 브라우저 탭 줄: 탭마다 닫기 단추가 있어 평범한 알약 그대로 (배경 탭을 닫으려고 앞으로 가져오지 않게) */}
          <div className="px-2 py-2 border-b border-white/[0.07] bg-[#0e111b] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            {status.tabs.map((t) => (
              <div
                key={t.index}
                onClick={() => runAction({ action: 'switchTab', index: t.index })}
                className={`group flex items-center gap-1.5 h-8 px-3 rounded-full text-[11px] max-w-[155px] cursor-pointer shrink-0 transition-colors ${
                  t.active
                    ? 'bg-indigo-500/22 border border-indigo-400/35 text-white'
                    : 'bg-[#1e2029]/45 hover:bg-[#33353d]/45 border border-transparent text-slate-400'
                }`}
              >
                <span className="truncate flex-1">{t.title || 'New Tab'}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    runAction({ action: 'closeTab', index: t.index });
                  }}
                  aria-label="탭 닫기"
                  className="-mr-1 p-0.5 rounded-full opacity-70 hover:opacity-100 text-slate-400 hover:text-rose-300 hover:bg-[#43454c]/45 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
            <GlassButton
              size="sm"
              onClick={() => {
                void runAction({ action: 'newTab', url: 'https://www.google.com' });
              }}
              aria-label="새 탭"
              title="새 탭"
              icon={<Plus />}
              className="w-8 !px-0"
            />

            {status.adblock?.available && status.adblock.enabled && status.adblock.site && (
              <button
                type="button"
                onClick={() => void handleAdblockSite(!status.adblock?.allowedHere)}
                className="ml-auto px-2 py-0.5 rounded-full text-[9.5px] bg-sky-500/15 text-sky-200 border border-sky-500/25 shrink-0 cursor-pointer"
                title={status.adblock.allowedHere ? '이 사이트에서도 다시 광고 막기' : '이 사이트에서는 광고 막지 않기'}
                aria-label={status.adblock.allowedHere ? `${status.adblock.site}에서 광고 다시 막기` : `${status.adblock.site}에서 광고 막지 않기 (지금 ${status.adblock.blockedOnPage}개 막음)`}
              >
                {status.adblock.allowedHere ? '광고 허용 중' : `광고 ${status.adblock.blockedOnPage}개 막음`}
              </button>
            )}
            <span className="ml-auto px-2 py-0.5 rounded-full text-[9.5px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 shrink-0">
              {status.mode === 'cdp' ? `내장 ${status.agentEngine === 'chrome' ? 'Chrome' : 'Edge'}` : status.headless ? 'Headless' : 'Window'}
            </span>
          </div>

          {/* URL & Navigation Bar */}
          <form
            onSubmit={handleNavigate}
            className="px-2 py-2 border-b border-white/[0.07] bg-[#111522] flex items-center gap-2 shrink-0"
          >
            <GlassButtonGroup size="sm" material="clear" aria-label="탐색">
              <GlassButtonGroupItem onClick={() => runAction({ action: 'back' })} aria-label="뒤로" title="뒤로" className="px-0">
                <ArrowLeft />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem onClick={() => runAction({ action: 'forward' })} aria-label="앞으로" title="앞으로" className="px-0">
                <ArrowRight />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem onClick={() => runAction({ action: 'reload' })} aria-label="새로고침" title="새로고침" className="px-0">
                <RotateCw className={busy ? 'animate-spin' : ''} />
              </GlassButtonGroupItem>
            </GlassButtonGroup>
            {/* data-browser-url: 이 입력에 포커스가 있는 동안엔 들어오는 상태가 주소를 덮어쓰지 않음 (네이티브 input 에 그대로 붙음) */}
            <GlassInput
              size="sm"
              data-browser-url="1"
              value={urlInput}
              onValueChange={(v: string) => setUrlInput(v)}
              placeholder="https://..."
              aria-label="주소"
              clearLabel="지우기"
              start={<Globe />}
              inputClassName="font-mono"
              className="w-auto min-w-0 !flex-1"
            />
            <GlassButton type="submit" size="sm" material="tinted" disabled={busy} className="bg-indigo-500 text-white">
              이동
            </GlassButton>
          </form>

          {/* Compact Action Strip */}
          <div className="px-2 py-2 border-b border-white/[0.07] bg-[#0c0f18] flex items-center gap-2 flex-wrap shrink-0 text-[10.5px]">
            {/* 뷰포트: 1000 이상 = 데스크톱, 450 이하 = 모바일 (원래 강조 규칙 그대로) */}
            <GlassTabs
              aria-label="뷰포트"
              size="sm"
              value={status.viewport.width >= 1000 ? 'desktop' : status.viewport.width <= 450 ? 'mobile' : null}
              onValueChange={(v) => {
                if (v === 'desktop') void runAction({ action: 'viewport', width: 1280, height: 800 });
                else void runAction({ action: 'viewport', width: 390, height: 844 });
              }}
              options={[
                { value: 'desktop', icon: <Monitor />, label: '1280', 'aria-label': '데스크톱 1280×800' },
                { value: 'mobile', icon: <Smartphone />, label: '390', 'aria-label': '모바일 390×844' },
              ]}
              highlightClassName="bg-white/90 dark:bg-indigo-500/45"
            />
            {/* 실시간 스트림 켜기/끄기: 연결됨 = 초록, 연결 중 = 주황 */}
            <span className="inline-flex items-center px-1" title="실시간 CDP Screencast 스트리밍 토글">
              <Switch
                size="sm"
                checked={liveSync}
                onChange={(v) => setLiveSync(v)}
                color={streamConnected ? '#34d399' : '#fbbf24'}
                label={liveSync ? (liveFps > 0 ? `Live ${liveFps}fps` : 'Stream') : 'Paused'}
              />
            </span>
            {onAttachScreenshot && (
              <GlassButton
                size="sm"
                onClick={() => {
                  void handleSendScreenshotToChat(false);
                }}
                iconPosition="start"
                icon={<Camera className="text-sky-300" />}
                title="현재 화면을 채팅 입력창에 첨부 (우클릭으로 Set-of-Mark 캡처 가능)"
              >
                채팅 첨부
              </GlassButton>
            )}
            <div className="ml-auto flex items-center gap-2">
              <GlassButtonGroup size="sm" material="clear" aria-label="다운로드·로그">
                <GlassButtonGroupItem
                  onClick={() => {
                    const next = !downloadsOpen;
                    setDownloadsOpen(next);
                    if (next) {
                      setLogsOpen(false);
                      refreshDownloads();
                    }
                  }}
                  aria-pressed={downloadsOpen}
                  aria-label={`다운로드 ${downloads.length}개`}
                  className={downloadsOpen ? 'text-emerald-200' : downloads.length > 0 ? 'text-emerald-300' : ''}
                  title="브라우저 다운로드 파일 (AI·워크스페이스 연동)"
                >
                  <Download /> {downloads.length}
                </GlassButtonGroupItem>
                <GlassButtonGroupItem
                  onClick={() => {
                    const next = !logsOpen;
                    setLogsOpen(next);
                    if (next) {
                      setDownloadsOpen(false);
                      refreshLogs();
                    }
                  }}
                  aria-pressed={logsOpen}
                  aria-label={`콘솔·네트워크 오류 ${status.consoleErrorCount + status.networkErrorCount}개`}
                  className={
                    status.consoleErrorCount > 0 || status.networkErrorCount > 0
                      ? 'text-rose-300'
                      : logsOpen
                      ? 'text-indigo-300'
                      : ''
                  }
                  title="콘솔 · 네트워크 오류 · 다이얼로그"
                >
                  <Bug /> {status.consoleErrorCount + status.networkErrorCount}
                </GlassButtonGroupItem>
              </GlassButtonGroup>
              <GlassButton
                size="sm"
                onClick={() => {
                  void handleDisconnect();
                }}
                aria-label="브라우저 연결 해제"
                title="브라우저 연결 해제"
                icon={<PowerOff />}
                className="w-8 !px-0 hover:text-rose-300"
              />
            </div>
          </div>

          {error && (
            <div className="px-3 py-1.5 bg-rose-500/15 border-b border-rose-500/30 text-[11px] text-rose-300 truncate shrink-0">
              {error}
            </div>
          )}

          {/* Real-Time AI Cursor & Action Telemetry Strip */}
          {(cursorState?.visible || viewportFocused) && (
            <div className="px-2.5 py-1 border-b border-white/[0.06] bg-[#0a0d16] flex items-center justify-between gap-2 text-[10.5px] shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    cursorState?.actor === 'ai' ? 'bg-sky-400 animate-pulse' : 'bg-indigo-400'
                  }`}
                />
                {cursorState?.visible ? (
                  <>
                    <span className="font-semibold text-sky-200 shrink-0">
                      {cursorState.actor === 'ai' ? 'AI' : 'User'}
                    </span>
                    <span className="text-slate-300 truncate">{cursorState.label || cursorState.action}</span>
                  </>
                ) : (
                  <span className="text-slate-400 truncate">원격 제어 활성</span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {viewportFocused && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-200 text-[9.5px] font-medium">
                    <Keyboard className="w-2.5 h-2.5" /> 키입력·휠·드래그 활성
                  </span>
                )}
                {cursorState?.visible && (
                  <span className="font-mono text-[10px] text-slate-500">
                    ({Math.round(cursorState.x)}, {Math.round(cursorState.y)})
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Live Interactive Viewport with 60fps AI Virtual Cursor, Direct Wheel/Drag/Keyboard & Target Highlight */}
          <div className="px-2 pt-1.5 flex items-center justify-end gap-1.5 bg-[#06070b] shrink-0">
            <span className="text-[10.5px] text-slate-500" id="browser-zoom-label">화면 배율</span>
            <GlassButtonGroup size="sm" material="clear" aria-labelledby="browser-zoom-label">
              {[1, 2, 3].map((z) => (
                <GlassButtonGroupItem key={z} aria-pressed={zoom === z} onClick={() => setZoom(z)} className={zoom === z ? 'text-sky-200' : ''}>
                  {z}×
                </GlassButtonGroupItem>
              ))}
            </GlassButtonGroup>
          </div>
          <div className={`flex-1 min-h-0 overflow-auto p-2 flex items-start bg-[#06070b] ${zoom > 1 ? 'justify-start' : 'justify-center'}`}>
            {screenshotUrl ? (
              (() => {
                const vpW = Math.max(1, pageSize().width || 1280);
                const vpH = Math.max(1, pageSize().height || 800);
                const showReactCursor = Boolean(cursorState?.visible && !status.domCursorVisible);
                const curXPct = cursorState ? Math.max(0, Math.min(100, (cursorState.x / vpW) * 100)) : 50;
                const curYPct = cursorState ? Math.max(0, Math.min(100, (cursorState.y / vpH) * 100)) : 50;
                const flipLabelLeft = curXPct > 48;
                const hasFreshRect = Boolean(
                  cursorState?.rect &&
                    cursorState.rect.width > 0 &&
                    cursorState.rect.height > 0 &&
                    Date.now() - (cursorState.updatedAt || 0) < 6000
                );

                return (
                  <div
                    ref={viewportBoxRef}
                    tabIndex={0}
                    role="application"
                    aria-roledescription="원격 브라우저 화면"
                    aria-label="원격 브라우저. 누르거나 입력하면 그대로 브라우저에 전달돼요. 빠져나가려면 Shift+Esc."
                    style={zoom > 1 ? { width: `${zoom * 100}%`, maxWidth: 'none' } : undefined}
                    onFocus={() => setViewportFocused(true)}
                    onBlur={() => setViewportFocused(false)}
                    onKeyDown={handleViewportKeyDown}
                    className={`relative inline-block max-w-full rounded-xl overflow-hidden border shadow-xl outline-none transition ${
                      viewportFocused ? 'border-sky-400/55 ring-1 ring-sky-400/35' : 'border-white/12'
                    }`}
                  >
                    <img
                      ref={imgRef}
                      src={screenshotUrl}
                      alt={`원격 브라우저 화면: ${status.title || '빈 페이지'}${status.handoff ? ' (사람 확인 대기)' : ''}`}
                      onPointerDown={handleScreenPointerDown}
                      onPointerMove={handleScreenPointerMove}
                      onPointerUp={handleScreenPointerUp}
                      onContextMenu={handleScreenContextMenu}
                      className={`block h-auto cursor-crosshair select-none ${zoom > 1 ? 'w-full touch-pan-x touch-pan-y' : 'max-w-full touch-none'}`}
                      draggable={false}
                    />

                    {/* Visual Drag Guide Line while User Drags */}
                    {dragGuide && (
                      <svg className="pointer-events-none absolute inset-0 w-full h-full z-20">
                        <line
                          x1={`${dragGuide.x1Pct}%`}
                          y1={`${dragGuide.y1Pct}%`}
                          x2={`${dragGuide.x2Pct}%`}
                          y2={`${dragGuide.y2Pct}%`}
                          stroke="#38bdf8"
                          strokeWidth="2"
                          strokeDasharray="4 4"
                        />
                        <circle cx={`${dragGuide.x1Pct}%`} cy={`${dragGuide.y1Pct}%`} r="4" fill="#818cf8" />
                        <circle cx={`${dragGuide.x2Pct}%`} cy={`${dragGuide.y2Pct}%`} r="5" fill="#38bdf8" />
                      </svg>
                    )}

                    {/* Target Element Bounding-Box Highlight */}
                    {showReactCursor && hasFreshRect && cursorState?.rect && (
                      <div
                        style={{
                          left: `${Math.max(0, (cursorState.rect.x / vpW) * 100)}%`,
                          top: `${Math.max(0, (cursorState.rect.y / vpH) * 100)}%`,
                          width: `${Math.min(100, (cursorState.rect.width / vpW) * 100)}%`,
                          height: `${Math.min(100, (cursorState.rect.height / vpH) * 100)}%`,
                        }}
                        className="pointer-events-none absolute rounded-md border-2 border-sky-400/90 bg-sky-400/12 shadow-[0_0_18px_rgba(56,189,248,0.45)] transition-all duration-150 ease-out"
                      />
                    )}

                    {/* Neon Click Ripple Burst (AI & User) */}
                    {clickRipple && (
                      <span
                        key={clickRipple.id}
                        style={{ left: `${clickRipple.xPct}%`, top: `${clickRipple.yPct}%` }}
                        className={`pointer-events-none absolute w-8 h-8 rounded-full border-2 venice-click-ring ${
                          clickRipple.actor === 'ai'
                            ? 'border-sky-400 bg-sky-400/25 shadow-[0_0_16px_rgba(56,189,248,0.75)]'
                            : 'border-indigo-400 bg-indigo-400/25'
                        }`}
                      />
                    )}

                    {/* 60fps Virtual AI Pointer Cursor + Live Action Pill */}
                    {showReactCursor && cursorState && (
                      <div
                        data-ai-cursor="1"
                        style={{
                          left: `${curXPct}%`,
                          top: `${curYPct}%`,
                          transition: 'left 85ms linear, top 85ms linear',
                        }}
                        className="pointer-events-none absolute z-20 will-change-[left,top]"
                      >
                        <svg
                          width="22"
                          height="22"
                          viewBox="0 0 24 24"
                          className="-translate-x-[3px] -translate-y-[2px] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                        >
                          <defs>
                            <linearGradient id="veniceCursorGrad" x1="0" y1="0" x2="1" y2="1">
                              <stop offset="0%" stopColor="#818cf8" />
                              <stop offset="100%" stopColor="#38bdf8" />
                            </linearGradient>
                          </defs>
                          <path
                            d="M4 3L20 11L13 13.5L10.5 20.5L4 3Z"
                            fill="url(#veniceCursorGrad)"
                            stroke="#f0f9ff"
                            strokeWidth="1.7"
                            strokeLinejoin="round"
                          />
                        </svg>
                        {cursorState.label && (
                          <div
                            className={`absolute top-4 px-2 py-0.5 rounded-full bg-[#0b1020]/92 border border-sky-400/50 text-[10px] font-medium text-sky-100 whitespace-nowrap shadow-lg max-w-[135px] sm:max-w-[180px] truncate ${
                              flipLabelLeft ? 'right-2' : 'left-3'
                            }`}
                          >
                            {cursorState.actor === 'ai' ? 'AI · ' : ''}
                            {cursorState.label}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <div className="py-16 text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-400" /> 실시간 스트림 연결 중...
              </div>
            )}
          </div>

          {/* Optional Browser Downloads Drawer (Auto-Captured for AI & User) */}
          {downloadsOpen && (
            <div className="h-56 border-t border-white/10 bg-[#0b0e17] flex flex-col shrink-0">
              <div className="px-2.5 py-1.5 border-b border-white/[0.07] flex items-center justify-between gap-2 text-[10.5px]">
                <span className="font-mono text-emerald-300 flex items-center gap-1.5">
                  <Download className="w-3 h-3" /> Downloads ({downloads.length})
                </span>
                <GlassButton
                  size="sm"
                  onClick={() => {
                    void refreshDownloads();
                  }}
                >
                  새로고침
                </GlassButton>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5 text-[11px]">
                {downloads.length === 0 ? (
                  <div className="text-slate-500 text-center py-6">
                    브라우저에서 다운로드한 파일이 여기에 자동 저장되며 AI가 바로 읽고 워크스페이스에 활용할 수 있습니다.
                  </div>
                ) : (
                  downloads.map((d) => (
                    <div
                      key={d.id}
                      className="p-2 rounded-xl bg-[#1e2029]/45 border border-white/[0.07] hover:bg-[#2e3038]/45 transition-colors flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-slate-200 truncate" title={d.savedPath}>
                          {d.filename}
                        </div>
                        <div className="text-[10px] text-slate-500 flex items-center gap-2">
                          <span>
                            {d.totalBytes ? `${formatBytes(d.bytes)} / ${formatBytes(d.totalBytes)}` : formatBytes(d.bytes)}
                            {d.status === 'downloading' && typeof d.percent === 'number' ? ` · ${d.percent}%` : ''}
                          </span>
                          <span
                            className={
                              d.status === 'completed'
                                ? 'text-emerald-400'
                                : d.status === 'failed'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                            }
                          >
                            {d.status === 'downloading' ? '받는 중' : d.status === 'completed' ? '완료' : d.status === 'canceled' ? '취소됨' : '실패'}
                          </span>
                          {d.error && <span className="text-rose-300 truncate">{d.error}</span>}
                        </div>
                        {d.status === 'downloading' && (
                          <div
                            className="mt-1 h-1 rounded-full bg-white/10 overflow-hidden"
                            role="progressbar"
                            aria-label={`${d.filename} 다운로드 진행률`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={typeof d.percent === 'number' ? d.percent : undefined}
                          >
                            <div className="h-full bg-sky-400 transition-all" style={{ width: `${typeof d.percent === 'number' ? d.percent : 15}%` }} />
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {d.status === 'downloading' && (
                          <button
                            type="button"
                            onClick={() => void handleCancelDownload(d.id)}
                            className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
                          >
                            취소
                          </button>
                        )}
                        {d.status === 'completed' && (
                          <>
                            <a
                              href={d.downloadUrl}
                              download={d.filename}
                              className="p-1.5 rounded-lg bg-[#2e3038]/45 hover:bg-[#4e4f56]/45 text-slate-200"
                              title="내 기기로 저장"
                              aria-label="내 기기로 저장"
                            >
                              <Download className="w-3 h-3" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyDownloadToWorkspace(d)}
                              className="p-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-200 cursor-pointer"
                              title="현재 작업 폴더로 복사"
                              aria-label="현재 작업 폴더로 복사"
                            >
                              <FolderInput className="w-3 h-3" />
                            </button>
                            {onSendPrompt && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSendPrompt(
                                    `브라우저에서 다운로드된 \`${d.filename}\` 파일을 \`browser_downloads(action="read", filename="${d.filename}")\`로 읽어서 핵심 내용을 분석하고 활용해줘.`
                                  )
                                }
                                className="p-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 cursor-pointer"
                                title="AI에게 다운로드 파일 분석/활용 요청"
                                aria-label="AI에게 다운로드 파일 분석/활용 요청"
                              >
                                <Sparkles className="w-3 h-3" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Optional Console / Network Logs & JS Dialogs Drawer */}
          {logsOpen && (
            <div className="h-56 border-t border-white/10 bg-[#0b0e17] flex flex-col shrink-0">
              <div className="px-2.5 py-1.5 border-b border-white/[0.07] flex items-center justify-between gap-2 text-[10.5px] flex-wrap">
                <span className="font-mono text-slate-300">
                  Console ({logs.consoleLogs.length}) · Net ({logs.networkErrors.length}) · Dialog ({dialogs.length})
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {/* JS 팝업 자동 처리 정책: 두 값 중 하나 (고르면 원래처럼 서버에 바로 반영) */}
                  <span className="inline-flex items-center gap-1.5" title="JS alert/confirm/prompt 자동 처리 정책 전환">
                    <span className="font-mono text-[10px] text-slate-400">Dialog:</span>
                    <GlassTabs
                      aria-label="JS 팝업 자동 처리 정책"
                      size="sm"
                      value={dialogPolicy}
                      onValueChange={async (picked) => {
                        // 두 값뿐이라 고른 값 = 원래의 '반대 값으로 전환'
                        const nextPol = picked;
                        try {
                          const res = await api.setBrowserDialogPolicy(nextPol);
                          setDialogPolicy(res.policy.action);
                          showToast(`JS 팝업(alert/confirm) 자동 처리: ${nextPol}`, 'info');
                        } catch {}
                      }}
                      options={[
                        { value: 'accept', label: <span className="font-mono">accept</span> },
                        { value: 'dismiss', label: <span className="font-mono">dismiss</span> },
                      ]}
                      highlightClassName={dialogPolicy === 'accept' ? 'bg-emerald-500/40' : 'bg-amber-500/40'}
                    />
                  </span>
                  {onSendPrompt && (logs.consoleLogs.length > 0 || logs.networkErrors.length > 0) && (
                    <GlassButton
                      size="sm"
                      material="tinted"
                      className="bg-[#282a5a] text-indigo-100"
                      onClick={() => {
                        const dump = [
                          ...logs.consoleLogs.slice(-20).map((l) => `[${l.type}] ${l.text}`),
                          ...logs.networkErrors.slice(-15).map((n) => `[${n.method} ${n.status || 'ERR'}] ${n.url}: ${n.reason}`),
                        ].join('\n');
                        onSendPrompt(`브라우저(${status.url})에서 발생한 콘솔/네트워크 로그를 분석하고 원인을 해결해줘:\n\`\`\`\n${dump}\n\`\`\``);
                      }}
                    >
                      AI 디버깅 요청
                    </GlassButton>
                  )}
                  <GlassButton
                    size="sm"
                    onClick={() => {
                      void refreshLogs();
                    }}
                  >
                    새로고침
                  </GlassButton>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-2 font-mono text-[10.5px] space-y-1">
                {logs.consoleLogs.length === 0 && logs.networkErrors.length === 0 && dialogs.length === 0 ? (
                  <div className="text-slate-500">기록된 콘솔·네트워크 오류 또는 다이얼로그가 없습니다.</div>
                ) : (
                  <>
                    {dialogs.slice(0, 10).map((d) => (
                      <div key={d.id} className="text-sky-300 break-all">
                        [dialog:{d.type} → {d.handledAction}] {d.message}
                      </div>
                    ))}
                    {logs.consoleLogs.slice(-30).map((l, i) => (
                      <div
                        key={`c-${i}`}
                        className={
                          l.type === 'error' || l.type === 'pageerror'
                            ? 'text-rose-300 break-all'
                            : l.type === 'warning'
                            ? 'text-amber-300 break-all'
                            : 'text-slate-400 break-all'
                        }
                      >
                        [{l.type}] {l.text}
                      </div>
                    ))}
                    {logs.networkErrors.slice(-20).map((n, i) => (
                      <div key={`n-${i}`} className="text-rose-400 break-all">
                        [{n.method} {n.status || 'FAIL'}] {n.url} — {n.reason}
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Remote Keyboard & Scroll Strip (enables full mobile touch control of PC browser!) */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (remoteLive) {
                // Live: the text is already there; Enter goes to the remote field (submit / new line)
                await flushRemoteSync(remoteText);
                await runAction({ action: 'press', key: 'Enter', actor: 'user' });
                window.setTimeout(() => void checkRemoteFocus(), 500);
                return;
              }
              if (!remoteText) return;
              const txt = remoteText;
              setRemoteText('');
              await runAction({ action: 'type', text: txt, clear: false, pressEnter: false });
            }}
            className="p-2 border-t border-white/[0.08] bg-[#0e111b] flex items-center gap-2 shrink-0"
          >
            {remoteLive && (
              <button
                type="button"
                onClick={() => {
                  void flushRemoteSync(remoteText);
                  setRemoteLive(false);
                  setRemoteText('');
                }}
                className="shrink-0 px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold"
                title="실시간 원격 입력 끄기"
              >
                LIVE ✕
              </button>
            )}
            <div ref={remoteWrapRef} className="min-w-0 flex-1 flex">
              <GlassInput
                size="sm"
                type={remoteLive && remoteSecret ? 'password' : 'text'}
                value={remoteText}
                onValueChange={(v: string) => {
                  setRemoteText(v);
                  if (remoteLive) scheduleRemoteSync(v);
                }}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint={remoteLive ? 'go' : 'send'}
                placeholder={remoteLive ? '원격 입력 중 — 키보드로 바로 써집니다' : '화면의 입력창을 누르면 바로 입력 / 여기 쓰고 전송'}
                aria-label="원격 텍스트 입력"
                clearLabel="지우기"
                className="w-auto min-w-0 !flex-1"
              />
            </div>
            <GlassButton
              type="submit"
              size="sm"
              material="tinted"
              disabled={!remoteText}
              aria-label="텍스트 입력"
              title="텍스트 입력"
              icon={<Send />}
              className="w-8 !px-0 bg-indigo-500 text-white"
            />
            <GlassButtonGroup size="sm" material="clear" aria-label="원격 키·스크롤">
              <GlassButtonGroupItem onClick={() => runAction({ action: 'press', key: 'Enter' })} aria-label="Enter 키 누르기" title="Enter" className="px-0">
                <CornerDownLeft />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                onClick={() => runAction({ action: 'scroll', direction: 'up', amount: 500 })}
                aria-label="위로 스크롤"
                title="위로 스크롤"
                className="px-0"
              >
                <ArrowUp />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                onClick={() => runAction({ action: 'scroll', direction: 'down', amount: 500 })}
                aria-label="아래로 스크롤"
                title="아래로 스크롤"
                className="px-0"
              >
                <ArrowDown />
              </GlassButtonGroupItem>
            </GlassButtonGroup>
          </form>
        </>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Circle, CornerDownLeft, Delete, Download, FileText, Folder, MonitorPlay, Play, Smartphone, Square, SquareStack, Terminal, Upload } from 'lucide-react';
import { api } from '../api';
import type { MobileStatus } from '../types';
import { GlassButton } from './liquid-glass/glass-button';

const PANEL = 'p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3';
const FIELD = 'min-w-0 flex-1 h-10 px-3 rounded-xl bg-black/30 border border-white/[0.12] text-[13px] text-slate-100 placeholder:text-slate-500 outline-none focus:border-indigo-400/70';
const QUALITY = { save: { label: '데이터 절약', side: 800, bitrate: 900_000 }, normal: { label: '보통', side: 1280, bitrate: 3_000_000 }, sharp: { label: '선명하게', side: 1920, bitrate: 8_000_000 } } as const;
type Quality = keyof typeof QUALITY;
type Event = Record<string, unknown> & { t: string };
type Facts = { width?: number; height?: number; video?: boolean; note?: string; error?: string };

/** Sends touches in order, one request at a time; moves that pile up meanwhile travel together. */
function useTouches(id: string, onError: (m: string) => void) {
  const queue = useRef<Event[]>([]), busy = useRef(false);
  return useCallback(async (...events: Event[]) => {
    for (const e of events) {
      const last = queue.current[queue.current.length - 1];
      if (e.t === 'move' && last?.t === 'move') queue.current[queue.current.length - 1] = e;
      else queue.current.push(e);
    }
    if (busy.current) return;
    busy.current = true;
    try {
      while (queue.current.length) await api.mobileInput(id, queue.current.splice(0));
    } catch (err: any) {
      queue.current = [];
      onError(err.message || String(err));
    } finally {
      busy.current = false;
    }
  }, [id, onError]);
}

/** The codec name that WebCodecs wants, read from the stream's own header (SPS). */
function avcName(d: Uint8Array) {
  for (let i = 0; i + 7 < d.length; i++)
    if (!d[i] && !d[i + 1] && d[i + 2] === 1 && (d[i + 3] & 31) === 7) return 'avc1.' + [d[i + 4], d[i + 5], d[i + 6]].map((b) => b.toString(16).padStart(2, '0')).join('');
  return '';
}

const Mirror: React.FC<{ id: string }> = ({ id }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [msg, setMsg] = useState('');
  const [quality, setQuality] = useState<Quality>('normal');
  const [text, setText] = useState('');
  const touch = useTouches(id, setMsg);
  const wheeling = useRef(false);

  useEffect(() => {
    if (!on) return;
    let live = true, stop = new AbortController(), decoder: VideoDecoder | null = null, waits = true, clock = 0;
    const paint = (image: CanvasImageSource, w: number, h: number) => {
      const c = canvas.current;
      if (!c) return;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      c.getContext('2d')?.drawImage(image, 0, 0);
    };
    const drop = () => { try { decoder?.close(); } catch { /* already closed */ } decoder = null; waits = true; };
    const frame = async (type: number, data: Uint8Array) => {
      if (type === 4) {
        const f: Facts = JSON.parse(new TextDecoder().decode(data));
        if (f.error) return setMsg(f.error);
        setFacts(f);
        setMsg(f.note || (f.video && !('VideoDecoder' in window) ? '이 브라우저나 주소에서는 부드러운 화면을 볼 수 없어요. HTTPS 주소나 이 PC에서 열어 주세요.' : ''));
        drop();
      } else if (type === 3) {
        const b = await createImageBitmap(new Blob([data as BlobPart], { type: 'image/jpeg' }));
        paint(b, b.width, b.height);
        b.close();
      } else if ((type === 1 || type === 2) && 'VideoDecoder' in window) {
        if (type === 1 && !decoder) {
          const codec = avcName(data);
          if (!codec) return;
          decoder = new VideoDecoder({
            output: (f) => { if (live) paint(f, f.displayWidth, f.displayHeight); f.close(); },
            error: () => { drop(); void touch({ t: 'refresh' }); },
          });
          decoder.configure({ codec, optimizeForLatency: true });
        }
        if (!decoder || (waits && type !== 1)) return;
        waits = false;
        decoder.decode(new EncodedVideoChunk({ type: type === 1 ? 'key' : 'delta', timestamp: (clock += 33333), data }));
      }
    };
    const watch = async () => {
      while (live) {
        try {
          stop = new AbortController();
          const res = await fetch(`/api/mobile/mirror/view?id=${encodeURIComponent(id)}`, { signal: stop.signal });
          if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error || '미러링을 시작하지 못했어요.');
          const reader = res.body.getReader();
          let rest = new Uint8Array(0);
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            const all = new Uint8Array(rest.length + value.length);
            all.set(rest);
            all.set(value, rest.length);
            let at = 0;
            while (all.length - at >= 5) {
              const size = new DataView(all.buffer, at + 1, 4).getUint32(0);
              if (all.length - at < size + 5) break;
              await frame(all[at], all.slice(at + 5, at + 5 + size));
              at += size + 5;
            }
            rest = all.slice(at);
          }
        } catch (err: any) {
          if (live && err?.name !== 'AbortError') setMsg(err.message || String(err));
        }
        drop();
        // Nobody looks: use none of the phone's data
        while (live && document.hidden) await new Promise((r) => setTimeout(r, 400));
        if (live) await new Promise((r) => setTimeout(r, 1200));
      }
    };
    const hidden = () => { if (document.hidden) stop.abort(); };
    document.addEventListener('visibilitychange', hidden);
    void watch();
    return () => { live = false; stop.abort(); drop(); document.removeEventListener('visibilitychange', hidden); setFacts(null); };
  }, [on, id, touch]);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(0.999, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const press = (key: string) => void touch({ t: 'press', key });
  const sendText = () => { if (text) { void touch({ t: 'text', text }); setText(''); } };
  const onWheel = async (e: React.WheelEvent) => {
    if (wheeling.current) return;
    wheeling.current = true;
    const p = at(e), way = e.deltaY > 0 ? -1 : 1;
    void touch({ t: 'down', ...p });
    for (let i = 1; i <= 8; i++) { await new Promise((r) => setTimeout(r, 25)); void touch({ t: 'move', x: p.x, y: Math.min(0.98, Math.max(0.02, p.y + way * i * 0.03)) }); }
    void touch({ t: 'up' });
    setTimeout(() => { wheeling.current = false; }, 120);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    const k = e.key;
    if (k === 'Backspace') void touch({ t: 'erase' });
    else if (k === 'Enter') press('enter');
    else if (k === 'Escape') press('back');
    else if (k.length === 1) void touch({ t: 'text', text: k });
    else return;
    e.preventDefault();
  };

  return (
    <section className={PANEL} aria-label="폰 화면">
      <div className="flex flex-wrap items-center gap-2">
        <GlassButton material={on ? 'clear' : 'tinted'} className={on ? '' : 'bg-indigo-500 text-white'} icon={on ? <Square /> : <Play />} iconPosition="start" onClick={() => { setMsg(''); setOn(!on); }}>
          {on ? '미러링 끄기' : '미러링 시작'}
        </GlassButton>
        {on && facts && !facts.video && (
          <GlassButton icon={<MonitorPlay />} iconPosition="start" onClick={() => { setMsg('폰에 화면 공유 창이 떠요. 거기서 전체 화면 공유를 허용해 주세요.'); void touch({ t: 'smooth' }); }}>부드럽게 보기</GlassButton>
        )}
        {on && facts?.video && (
          <select aria-label="화질" value={quality} className="h-9 px-2.5 rounded-xl bg-[#171b27] border border-white/[0.14] text-[12.5px] text-slate-200"
            onChange={(e) => { const q = e.target.value as Quality; setQuality(q); void touch({ t: 'quality', side: QUALITY[q].side, bitrate: QUALITY[q].bitrate }); }}>
            {(Object.keys(QUALITY) as Quality[]).map((q) => <option key={q} value={q}>{QUALITY[q].label}</option>)}
          </select>
        )}
      </div>
      {msg && <p role="status" className="text-[12px] text-sky-200 leading-relaxed">{msg}</p>}
      {on && (
        <>
          <div className="flex justify-center">
            <canvas
              ref={canvas} width={360} height={780} tabIndex={0} aria-label="폰 화면. 누르거나 끌어서 조작하고, 키보드로 입력해요."
              className="max-w-full max-h-[70vh] rounded-[22px] bg-black border border-white/[0.14] outline-none focus-visible:ring-2 ring-indigo-400/70 touch-none cursor-pointer select-none"
              onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); void touch({ t: 'down', ...at(e) }); }}
              onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) void touch({ t: 'move', ...at(e) }); }}
              onPointerUp={() => void touch({ t: 'up' })} onPointerCancel={() => void touch({ t: 'up' })}
              onContextMenu={(e) => { e.preventDefault(); press('back'); }} onWheel={onWheel} onKeyDown={onKey}
            />
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <GlassButton icon={<SquareStack />} iconPosition="start" onClick={() => press('recents')}>최근 앱</GlassButton>
            <GlassButton icon={<Circle />} iconPosition="start" onClick={() => press('home')}>홈</GlassButton>
            <GlassButton icon={<ArrowLeft />} iconPosition="start" onClick={() => press('back')}>뒤로</GlassButton>
            <GlassButton onClick={() => press('notifications')}>알림창</GlassButton>
          </div>
          <form className="flex gap-2 items-center" onSubmit={(e) => { e.preventDefault(); sendText(); }}>
            <input className={FIELD} value={text} onChange={(e) => setText(e.target.value)} aria-label="폰에 입력할 글" placeholder="폰에서 입력 칸을 누른 뒤 여기에 적으세요" />
            <GlassButton type="submit" disabled={!text}>입력</GlassButton>
            <GlassButton type="button" aria-label="한 글자 지우기" icon={<Delete />} onClick={() => void touch({ t: 'erase' })} />
            <GlassButton type="button" aria-label="Enter" icon={<CornerDownLeft />} onClick={() => press('enter')} />
          </form>
        </>
      )}
    </section>
  );
};

type PhoneFile = { name: string; dir: boolean; size: number; at: number };
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

const Files: React.FC<{ id: string }> = ({ id }) => {
  const [dir, setDir] = useState('Download');
  const [list, setList] = useState<PhoneFile[] | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const open = async (path: string) => {
    setBusy(true);
    setMsg('');
    try {
      const r = await api.mobileCommand<{ files: PhoneFile[]; total: number }>(id, { do: 'files', path, sort: path ? 'recent' : 'name' });
      setDir(path);
      setList(r.files);
      if (r.total > r.files.length) setMsg(`${r.total}개 중 ${r.files.length}개만 보여요.`);
    } catch (err: any) { setMsg(err.message); } finally { setBusy(false); }
  };
  const send = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) { setMsg(`${f.name} 보내는 중…`); await api.mobileUpload(id, f, dir ? `${dir}/` : ''); }
      await open(dir);
      setMsg(`${files.length}개를 폰의 ${dir || 'Download'} 폴더에 넣었어요.`);
    } catch (err: any) { setMsg(err.message); } finally { setBusy(false); if (pick.current) pick.current.value = ''; }
  };
  const up = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
  return (
    <section className={PANEL} aria-label="폰 파일">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-100 mr-auto break-all">파일 · {dir || '저장소'}</h3>
        {list && dir && <GlassButton size="sm" disabled={busy} onClick={() => open(up)}>상위 폴더</GlassButton>}
        <GlassButton size="sm" disabled={busy} onClick={() => open(dir)}>{list ? '새로 고침' : '열기'}</GlassButton>
        <GlassButton size="sm" disabled={busy} icon={<Upload />} iconPosition="start" onClick={() => pick.current?.click()}>폰으로 보내기</GlassButton>
        <input ref={pick} type="file" multiple hidden onChange={(e) => void send(e.target.files)} />
      </div>
      {msg && <p role="status" className="text-[12px] text-sky-200">{msg}</p>}
      {list && (
        <ul className="max-h-80 overflow-auto divide-y divide-white/[0.06]">
          {list.map((f) => {
            const path = dir ? `${dir}/${f.name}` : f.name;
            return (
              <li key={f.name} className="flex items-center gap-2 py-1.5 text-[12.5px] text-slate-200">
                {f.dir ? <Folder className="w-4 h-4 text-sky-300 shrink-0" aria-hidden /> : <FileText className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />}
                {f.dir ? <button type="button" className="min-w-0 truncate text-left flex-1 min-h-8 hover:text-white" onClick={() => open(path)}>{f.name}</button> : <span className="min-w-0 truncate flex-1">{f.name}</span>}
                {!f.dir && <span className="text-slate-400 tabular-nums shrink-0">{size(f.size)}</span>}
                <a className="p-2 text-slate-300 hover:text-white" href={`/api/mobile/pull?id=${encodeURIComponent(id)}&path=${encodeURIComponent(path)}`} download aria-label={`${f.name} 내려받기${f.dir ? ' (ZIP)' : ''}`}><Download className="w-4 h-4" /></a>
              </li>
            );
          })}
          {!list.length && <li className="py-2 text-[12.5px] text-slate-400">비어 있어요.</li>}
        </ul>
      )}
    </section>
  );
};

const Shell: React.FC<{ id: string }> = ({ id }) => {
  const [line, setLine] = useState('');
  const [log, setLog] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    const command = line.trim();
    if (!command) return;
    setBusy(true);
    setLine('');
    let out: string;
    try {
      const r = await api.mobileCommand<{ output: string; exit: number; late: boolean }>(id, { do: 'shell', command, timeout_s: 60 });
      out = r.output + (r.late ? '\n[60초가 지나 멈췄어요]' : r.exit ? `\n[종료 코드 ${r.exit}]` : '');
    } catch (err: any) { out = err.message; }
    setLog((v) => `${v}$ ${command}\n${out.trimEnd()}\n`.slice(-60000));
    setBusy(false);
  };
  return (
    <section className={PANEL} aria-label="폰 명령줄">
      <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5"><Terminal className="w-4 h-4 text-emerald-300" aria-hidden /> 명령줄</h3>
      {log && <pre className="max-h-72 overflow-auto p-3 rounded-xl bg-black/40 text-[11.5px] leading-relaxed text-slate-200 whitespace-pre-wrap break-all">{log}</pre>}
      <form className="flex gap-2" onSubmit={run}>
        <input className={`${FIELD} font-mono`} value={line} onChange={(e) => setLine(e.target.value)} aria-label="폰에서 실행할 명령" placeholder="ls Download" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <GlassButton type="submit" disabled={busy || !line.trim()}>{busy ? '실행 중' : '실행'}</GlassButton>
      </form>
    </section>
  );
};

/** VeniceWeb Mobile Control: the user's own view of the linked phone. */
export const MobileControl: React.FC = () => {
  const [st, setSt] = useState<MobileStatus | null>(null);
  const [id, setId] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const s = await api.getMobiles();
        if (!Array.isArray(s?.devices)) throw new Error('서버를 다시 실행하면 쓸 수 있어요.');
        if (live) { setSt(s); setMsg(''); }
      } catch (err: any) { if (live) setMsg(/404/.test(String(err.message)) ? '서버를 다시 실행하면 쓸 수 있어요.' : err.message); }
    };
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 5000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const phone = st?.devices.find((d) => d.id === id) || st?.devices.find((d) => d.selected && d.online) || st?.devices.find((d) => d.online) || st?.devices[0];
  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Smartphone className="w-5 h-5 text-sky-300" aria-hidden />
        <h2 className="text-base font-semibold text-slate-100 mr-auto">VeniceWeb Mobile Control</h2>
        {st?.devices.map((d) => (
          <GlassButton key={d.id} size="sm" aria-pressed={d.id === phone?.id} onClick={() => setId(d.id)}>
            <span className={`inline-block w-2 h-2 rounded-full mr-1.5 ${d.online ? 'bg-emerald-400' : 'bg-slate-500'}`} aria-hidden />{d.name}
          </GlassButton>
        ))}
      </div>
      {msg && <p role="status" className="text-[12.5px] text-amber-200">{msg}</p>}
      {st && !phone && <p className={`${PANEL} text-[13px] text-slate-300`}>연결된 폰이 없어요. 설정의 VeniceWeb Mobile Control에서 앱을 내려받아 폰에 설치하고 연결하세요.</p>}
      {phone && !phone.online && <p className={`${PANEL} text-[13px] text-amber-200`}>{phone.name}이(가) 연결돼 있지 않아요. 폰에서 앱의 연결 상태와 VPN을 확인하세요.</p>}
      {phone?.online && <React.Fragment key={phone.id}><Mirror id={phone.id} /><Files id={phone.id} /><Shell id={phone.id} /></React.Fragment>}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Download, Link2 } from 'lucide-react';
import { api } from '../api';
import type { MobileStatus } from '../types';
import { GlassButton } from './liquid-glass/glass-button';
import { SettingGroup, SettingRow } from './settings/parts';

const onAndroid = () => /Android/i.test(navigator.userAgent);

type Figure = { own: boolean; size: number };
/** The 3D character that can stand on the phone's screen during a hands-free talk. */
const Character: React.FC = () => {
  const [now, setNow] = useState<Figure | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const call = async (method: string, body?: File) => {
    const r = await fetch(`/api/mobile/character${method === 'GET' ? '?about=1' : ''}`, { method, body, headers: body ? { 'Content-Type': 'application/octet-stream' } : undefined });
    const d = await r.json().catch(() => null);
    if (!r.ok || typeof d?.own !== 'boolean') throw new Error(d?.error || '서버를 다시 실행하면 쓸 수 있어요.');
    setNow(d);
  };
  useEffect(() => { call('GET').catch((e) => setMsg(e.message)); }, []);
  const run = async (method: string, body: File | undefined, done: string) => {
    setBusy(true);
    setMsg('');
    try { await call(method, body); setMsg(done); } catch (e: any) { setMsg(e.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <SettingRow
      label="핸즈프리 3D 캐릭터"
      hint={
        <>
          {now?.own ? `내 VRM 파일(${(now.size / 1048576).toFixed(1)} MB)을 쓰고 있어요.` : '기본 캐릭터를 쓰고 있어요.'} 폰에서 핸즈프리를 켜고
          &quot;캐릭터&quot;를 누르면 화면 위에 나타나요.
        </>
      }
      shape="wide"
      control={
        <div className="flex flex-wrap gap-2 @min-[600px]:justify-end">
          <GlassButton size="sm" disabled={busy || !now} onClick={() => pick.current?.click()}>{busy ? '올리는 중' : '내 VRM 파일 쓰기'}</GlassButton>
          {now?.own && <GlassButton size="sm" disabled={busy} onClick={() => run('DELETE', undefined, '기본 캐릭터로 바꿨어요.')}>기본 캐릭터로</GlassButton>}
          <input ref={pick} type="file" accept=".vrm" className="hidden" aria-label="VRM 파일" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run('PUT', f, '바꿨어요. 폰에서 캐릭터를 껐다 켜면 나타나요.'); }} />
        </div>
      }
      below={msg && <p role="status" className="text-[13px] text-amber-200">{msg}</p>}
    />
  );
};

/** Settings section: the Android app that lets the agent see and operate the user's phone. */
export const MobileSettings: React.FC = () => {
  const [st, setSt] = useState<MobileStatus | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [shot, setShot] = useState('');

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const s = await api.getMobiles();
        if (!live) return;
        if (!Array.isArray(s?.devices)) throw new Error('HTTP 404');
        setSt(s);
      } catch (err: any) {
        if (live) setMsg(/HTTP 404/.test(String(err?.message)) ? '서버를 다시 실행하면 쓸 수 있어요.' : `폰 상태를 불러오지 못했어요: ${err.message}`);
      }
    };
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 5000);
    return () => { live = false; clearInterval(t); };
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try {
      await work();
    } catch (err: any) {
      setMsg(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };
  const look = (id: string) =>
    run(async () => {
      setShot('');
      const r = await api.mobileScreenshot(id);
      setShot(r.image);
      setMsg(r.image ? `지금 화면이에요. 조작할 수 있는 요소 ${r.screen.count}개를 찾았어요.` : r.error || '화면을 받지 못했어요.');
    });

  // Opens the installed app with this server's address filled in
  const appLink = `intent://connect?server=${encodeURIComponent(location.origin)}#Intent;scheme=veniceweb;package=dev.veniceweb.mobile;end`;

  return (
    <>
      <SettingGroup title="VeniceWeb Mobile Control 앱">
        <SettingRow
          label="폰에 앱 설치하기"
          hint="폰에 앱을 설치해 두면 에이전트가 그 폰의 화면을 보고 직접 조작해요. 같은 Wi-Fi가 아니어도 이 서버에 접속되는 망(VPN 포함)이면 모바일 데이터로도 돼요. Android 7 이상에서 쓸 수 있어요."
          below={
            <div className="space-y-3">
              <ol className="text-[13.5px] text-slate-300 leading-relaxed list-decimal pl-5 space-y-1.5">
                <li>이 페이지를 폰에서 열고 앱을 내려받아 설치하세요. 삼성 폰에서 설치가 막히면 설정 → 보안 및 개인정보 보호 → 보안 위험 자동 차단을 잠시 끄세요.</li>
                <li>&quot;앱 열고 연결&quot;을 누르면 이 서버 주소가 채워진 앱이 열려요. 앱에서 연결을 누르세요.</li>
                <li>앱의 &quot;한 번에 설정&quot;을 따라 권한을 켜면 끝이에요.</li>
              </ol>
              <div className="flex flex-wrap gap-2">
                {st?.app ? (
                  <GlassButton asChild material="tinted" icon={<Download />} iconPosition="start" className="bg-indigo-500 text-white">
                    <a href="/api/mobile/app.apk" download="VeniceWeb-Mobile-Control.apk">앱 내려받기 ({(st.app.size / 1024).toFixed(0)} KB)</a>
                  </GlassButton>
                ) : (
                  st && <span className="text-[13px] text-amber-200">아직 만들어진 앱 파일이 없어요.</span>
                )}
                {onAndroid() && (
                  <GlassButton asChild icon={<Link2 />} iconPosition="start">
                    <a href={appLink}>앱 열고 연결</a>
                  </GlassButton>
                )}
              </div>
              {!onAndroid() && <p className="text-[13px] text-slate-400 break-all">앱에 적을 서버 주소: {/^(localhost|127\.)/.test(location.hostname) ? '폰에서 이 페이지를 열 때 쓰는 주소' : location.origin}</p>}
              {msg && !st?.devices.length && <p role="status" className="text-[13px] text-sky-200 leading-relaxed">{msg}</p>}
            </div>
          }
        />
      </SettingGroup>

      {!!st?.devices.length && (
        <SettingGroup title={`연결한 폰 ${st.devices.length}대`}>
          {st.devices.map((d) => (
            <SettingRow
              key={d.id}
              label={
                <span className="inline-flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${d.online ? 'bg-emerald-400' : 'bg-slate-500'}`} aria-hidden />
                  {d.name}
                </span>
              }
              hint={
                <>
                  Android {d.android} · {d.online ? '연결됨' : '연결 안 됨'}
                  {d.online && d.locked && <span className="text-amber-200"> · 잠겨 있음</span>}
                  {d.online && !d.canSee && <span className="text-amber-200"> · 화면 공유 꺼짐</span>}
                  {d.selected && st.devices.length > 1 && <span className="text-sky-300"> · 조작 대상</span>}
                </>
              }
              shape="wide"
              control={
                <div className="flex flex-wrap gap-2 @min-[600px]:justify-end">
                  {d.online && <GlassButton size="sm" disabled={busy} onClick={() => look(d.id)}>화면 보기</GlassButton>}
                  {!d.selected && <GlassButton size="sm" disabled={busy} onClick={() => run(async () => setSt(await api.mobileAction('select', d.id)))}>이 폰 조작</GlassButton>}
                  <GlassButton size="sm" disabled={busy} onClick={() => run(async () => setSt(await api.mobileAction('forget', d.id)))}>지우기</GlassButton>
                </div>
              }
            />
          ))}
          {(msg || shot) && (
            <div className="px-4 @min-[600px]:px-5 py-3.5 space-y-3">
              {msg && <p role="status" className="text-[13px] text-sky-200 leading-relaxed">{msg}</p>}
              {shot && <img src={shot} alt="연결된 폰의 현재 화면" className="max-h-[60vh] rounded-xl border border-white/[0.1]" />}
            </div>
          )}
          <Character />
        </SettingGroup>
      )}
    </>
  );
};

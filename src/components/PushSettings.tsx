import React, { useEffect, useState } from 'react';
import { BellRing, Smartphone } from 'lucide-react';
import { api } from '../api';
import type { PushConfig, PushEventKind } from '../types';
import { GlassButton } from './liquid-glass/glass-button';
import { Switch } from './liquid-glass/controls/Switch';
import {
  PUSH_BLOCK_TEXT,
  deviceLabel,
  disablePush,
  enablePush,
  isIOS,
  isStandalone,
  pushActiveHere,
  pushBlocked,
  pushDeviceId,
} from '../push';

const EVENTS: [PushEventKind, string, string][] = [
  ['approval', '도구 승인 요청', '에이전트가 실행 전에 승인을 기다릴 때'],
  ['plan', '계획 승인 요청', '계획을 세우고 승인을 기다릴 때'],
  ['handoff', '브라우저 사람 확인', 'Cloudflare·로그인처럼 직접 해야 할 때'],
  ['done', '작업 완료', '맡긴 작업이 끝났을 때'],
  ['error', '작업 멈춤·오류', '오류나 한도로 작업이 멈췄을 때'],
  ['schedule', '예약 작업', '예약 작업이 끝나거나 실패했을 때'],
];

const ROW = 'px-3.5 py-2.5 rounded-xl bg-[#1e2029]/45 border border-white/[0.08]';
// Same switch-row layout as the other settings (switch on the right edge).
const SWITCH_ROW =
  '[&>div]:flex [&>div]:w-full [&>div]:justify-between [&>div]:gap-4 [&_label]:min-w-0 [&_label>span]:!text-[12.5px] [&_label>span]:!text-slate-200 [&_label>span+span]:!text-[11px] [&_label>span+span]:!font-normal [&_label>span+span]:!text-slate-400';

function when(iso: string | null | undefined) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/** Settings section: Web Push on this device and the list of devices that receive notifications. */
export const PushSettings: React.FC = () => {
  const [cfg, setCfg] = useState<PushConfig | null>(null);
  const [here, setHere] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const myId = pushDeviceId();
  const blocked = pushBlocked();

  const reload = async () => {
    try {
      const c = await api.getPushConfig();
      if (!c || !Array.isArray(c.devices) || !c.events || !c.publicKey) throw new Error('HTTP 404');
      setCfg(c);
    } catch (err: any) {
      setCfg(null);
      setMsg(
        /HTTP 404/.test(String(err?.message))
          ? '서버가 아직 푸시 알림을 모르는 버전이에요. PC에서 start-venice-studio.bat을 다시 실행하면 쓸 수 있어요.'
          : `푸시 설정을 불러오지 못했어요: ${err.message}`
      );
    }
    setHere(await pushActiveHere());
  };

  useEffect(() => {
    void reload();
  }, []);

  const onHere = here && Boolean(cfg?.devices.some((d) => d.id === myId));

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err: any) {
      setMsg(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const onEnable = () =>
    run(async () => {
      setMsg('');
      const r = await enablePush();
      setMsg(r.message);
      await reload();
    });

  const onDisable = () =>
    run(async () => {
      await disablePush();
      setMsg('이 기기의 알림을 껐어요.');
      await reload();
    });

  const onTest = (deviceId?: string) =>
    run(async () => {
      setMsg('');
      const r = await api.sendTestPush(deviceId);
      setCfg(r);
      const ok = r.results.filter((x) => x.ok);
      const bad = r.results.filter((x) => !x.ok);
      if (!r.results.length) setMsg('알림을 받을 기기가 없어요.');
      else if (!bad.length) setMsg(`${ok.length}대에 보냈어요. 몇 초 안에 알림이 떠야 해요.`);
      else
        setMsg(
          `${ok.length}대 보냄, ${bad.length}대 실패 — ${bad
            .map((b) => `${b.label || '기기'}: ${b.gone ? '구독이 만료돼 목록에서 지웠어요' : b.error || '알 수 없는 오류'}`)
            .join(' / ')}`
        );
    });

  const onRemove = (id: string) =>
    run(async () => {
      if (id === myId) await disablePush();
      else setCfg(await api.removePushDevice(id));
      await reload();
    });

  const savePref = (patch: Record<string, unknown>) =>
    run(async () => {
      await api.saveSettings(patch);
      await reload();
    });

  return (
    <section aria-labelledby="push-title" className="p-4 sm:p-5 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
      <div className="flex items-center gap-2">
        <BellRing className="w-4 h-4 text-amber-300" aria-hidden />
        <h3 id="push-title" className="text-sm font-semibold text-slate-100">
          푸시 알림 (앱을 닫아도)
        </h3>
      </div>
      <p className="text-xs text-slate-400 leading-relaxed">
        휴대폰이나 PC에서 Venice Studio를 닫아 둬도 승인 요청, 사람 확인, 작업 완료를 바로 알려 줘요. 알림을 누르면 그 대화가
        열려요. Android·Windows·Mac·Linux의 Chrome, Edge, Firefox, Samsung Internet, Safari와 iPhone·iPad 홈 화면 앱에서 쓸
        수 있어요. 지금 이 기기에서 화면을 보고 있으면 그 기기에는 보내지 않아요.
      </p>

      <div className={`${ROW} space-y-2`}>
        <div className="text-[12.5px] text-slate-200 flex flex-wrap items-center gap-1.5">
          <Smartphone className="w-3.5 h-3.5 text-slate-400" aria-hidden />
          이 기기: <b className="font-semibold">{deviceLabel()}</b>
          <span className={onHere ? 'text-emerald-300' : 'text-slate-400'}>
            · {onHere ? '알림 받는 중' : blocked && blocked !== 'denied' ? '이 상태로는 받을 수 없음' : '꺼짐'}
          </span>
        </div>
        {blocked && blocked !== 'denied' ? (
          <p className="text-[12px] text-amber-200 leading-relaxed">{PUSH_BLOCK_TEXT[blocked]}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {!onHere ? (
              <GlassButton onClick={onEnable} disabled={busy}>
                이 기기에서 알림 받기
              </GlassButton>
            ) : (
              <>
                <GlassButton onClick={() => onTest(myId)} disabled={busy}>
                  시험 알림 보내기
                </GlassButton>
                <GlassButton onClick={onDisable} disabled={busy}>
                  이 기기 끄기
                </GlassButton>
              </>
            )}
          </div>
        )}
        {blocked === 'denied' && <p className="text-[12px] text-amber-200 leading-relaxed">{PUSH_BLOCK_TEXT.denied}</p>}
        {isIOS() && !isStandalone() && blocked !== 'ios-install' && (
          <p className="text-[11.5px] text-slate-400">iPhone·iPad에서는 홈 화면 앱으로 열어야 알림이 와요.</p>
        )}
        {/Windows/i.test(navigator.userAgent) && (
          <p className="text-[11.5px] text-slate-500 leading-relaxed">
            Windows에서는 브라우저가 백그라운드에서 실행 중이어야 받아요. Edge는 기본으로 켜져 있고, Chrome은 설정 → 시스템 →
            &quot;Chrome을 닫아도 백그라운드 앱 계속 실행&quot;을 켜 두세요. 집중 모드(방해 금지)가 켜져 있으면 알림이 숨겨져요.
          </p>
        )}
        {msg && (
          <p role="status" className="text-[12px] text-sky-200 leading-relaxed">
            {msg}
          </p>
        )}
      </div>

      {cfg && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <div className={`${ROW} ${SWITCH_ROW}`}>
              <Switch
                labelSide="left"
                label="푸시 알림 사용"
                description="모든 기기에 적용"
                checked={cfg.enabled}
                onChange={(v) => void savePref({ pushEnabled: v })}
              />
            </div>
            <div className={`${ROW} ${SWITCH_ROW}`}>
              <Switch
                labelSide="left"
                label="알림에 내용 미리보기"
                description="끄면 잠금 화면에 '확인해 주세요'만 보여요"
                checked={cfg.preview}
                onChange={(v) => void savePref({ pushPreview: v })}
              />
            </div>
            {EVENTS.map(([key, label, desc]) => (
              <div key={key} className={`${ROW} ${SWITCH_ROW} ${cfg.enabled ? '' : 'opacity-50'}`}>
                <Switch
                  labelSide="left"
                  label={label}
                  description={desc}
                  checked={cfg.events[key]}
                  onChange={(v) => void savePref({ pushEvents: { ...cfg.events, [key]: v } })}
                />
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="text-[12px] text-slate-400">알림 받는 기기 {cfg.devices.length}대</div>
            {cfg.devices.length === 0 && <div className="text-[12px] text-slate-500">아직 없어요. 휴대폰에서 이 화면을 열고 "이 기기에서 알림 받기"를 누르세요.</div>}
            {cfg.devices.map((d) => (
              <div key={d.id} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#1e2029]/45 border border-white/[0.06] text-[12px]">
                <div className="min-w-0 flex-1">
                  <div className="text-slate-200 truncate">
                    {d.label}
                    {d.id === myId ? ' (이 기기)' : ''}
                  </div>
                  <div className={`text-[11px] truncate ${d.lastError ? 'text-rose-300' : 'text-slate-500'}`}>
                    {d.lastError
                      ? `마지막 전송 실패: ${d.lastError}`
                      : d.lastOkAt
                        ? `마지막 전송 ${when(d.lastOkAt)}`
                        : `등록 ${when(d.createdAt)}`}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onTest(d.id)}
                  className="px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 text-sky-100 cursor-pointer disabled:opacity-50"
                  aria-label={`${d.label}에 시험 알림 보내기`}
                >
                  시험
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRemove(d.id)}
                  className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-100 cursor-pointer disabled:opacity-50"
                  aria-label={`${d.label} 알림 끄기`}
                >
                  삭제
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
};

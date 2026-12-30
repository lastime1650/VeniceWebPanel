import React, { useEffect, useState } from 'react';
import { api } from '../api';
import type { PushConfig, PushEventKind } from '../types';
import { GlassButton } from './liquid-glass/glass-button';
import { APPLIES_NOW, SettingGroup, SettingRow, Toggle } from './settings/parts';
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
  ['question', '에이전트 질문', '작업 방향을 선택할 수 있는 질문이 도착했을 때'],
  ['plan', '계획 승인 요청', '계획을 세우고 승인을 기다릴 때'],
  ['handoff', '브라우저 사람 확인', 'Cloudflare·로그인처럼 직접 해야 할 때'],
  ['done', '작업 완료', '맡긴 작업이 끝났을 때'],
  ['error', '작업 멈춤·오류', '오류나 한도로 작업이 멈췄을 때'],
  ['schedule', '예약 작업', '예약 작업이 끝나거나 실패했을 때'],
];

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

  const cannot = blocked && blocked !== 'denied';
  return (
    <>
      <SettingGroup title="푸시 알림 (앱을 닫아도)">
        <SettingRow
          label="이 기기에서 알림 받기"
          hint={
            <>
              <span className="text-slate-300">{deviceLabel()}</span> ·{' '}
              <span className={onHere ? 'text-emerald-300' : ''}>{onHere ? '받는 중' : cannot ? '이 상태로는 받을 수 없음' : '꺼짐'}</span>
              <br />
              Venice Studio를 닫아 둬도 승인 요청, 사람 확인, 작업 완료를 바로 알려 줘요. 알림을 누르면 그 대화가 열려요. 지금 화면을 보고 있는
              기기에는 보내지 않아요.
            </>
          }
          shape="wide"
          control={
            !cannot && (
              <div className="flex flex-wrap gap-2 @min-[600px]:justify-end">
                {!onHere ? (
                  <GlassButton onClick={onEnable} disabled={busy}>
                    알림 받기
                  </GlassButton>
                ) : (
                  <>
                    <GlassButton onClick={() => onTest(myId)} disabled={busy}>
                      시험 알림
                    </GlassButton>
                    <GlassButton onClick={onDisable} disabled={busy}>
                      끄기
                    </GlassButton>
                  </>
                )}
              </div>
            )
          }
          below={
            <div className="space-y-2 text-[13px] leading-relaxed text-slate-400">
              {blocked && <p className="text-amber-200">{PUSH_BLOCK_TEXT[blocked]}</p>}
              {isIOS() && !isStandalone() && blocked !== 'ios-install' && <p>iPhone·iPad에서는 홈 화면 앱으로 열어야 알림이 와요.</p>}
              {msg && (
                <p role="status" className="text-sky-200">
                  {msg}
                </p>
              )}
              <details>
                <summary className="cursor-pointer">쓸 수 있는 브라우저와 Windows 설정</summary>
                <p className="mt-1.5">
                  Android·Windows·Mac·Linux의 Chrome, Edge, Firefox, Samsung Internet, Safari와 iPhone·iPad 홈 화면 앱에서 쓸 수 있어요.
                </p>
                <p className="mt-1.5">
                  Windows에서는 브라우저가 백그라운드에서 실행 중이어야 받아요. Edge는 기본으로 켜져 있고, Chrome은 설정 → 시스템 → &quot;Chrome을
                  닫아도 백그라운드 앱 계속 실행&quot;을 켜 두세요. 집중 모드(방해 금지)가 켜져 있으면 알림이 숨겨져요.
                </p>
              </details>
            </div>
          }
        />
      </SettingGroup>

      {cfg && (
        <>
          <SettingGroup title="푸시로 알릴 일" note={APPLIES_NOW}>
            <SettingRow
              id="push-enabled"
              label="푸시 알림 사용"
              hint="끄면 모든 기기에 보내지 않아요."
              control={<Toggle id="push-enabled" on={cfg.enabled} onChange={(v) => void savePref({ pushEnabled: v })} />}
            />
            <SettingRow
              id="push-preview"
              label="알림에 내용 미리보기"
              hint="끄면 잠금 화면에 '확인해 주세요'만 보여요."
              control={<Toggle id="push-preview" on={cfg.preview} onChange={(v) => void savePref({ pushPreview: v })} />}
            />
            {EVENTS.map(([key, label, desc]) => (
              <div key={key} className={cfg.enabled ? '' : 'opacity-50'}>
                <SettingRow
                  id={`push-${key}`}
                  label={label}
                  hint={desc}
                  control={<Toggle id={`push-${key}`} on={cfg.events[key]} onChange={(v) => void savePref({ pushEvents: { ...cfg.events, [key]: v } })} />}
                />
              </div>
            ))}
          </SettingGroup>

          <SettingGroup title={`알림 받는 기기 ${cfg.devices.length}대`}>
            {cfg.devices.length === 0 && <SettingRow label="아직 없어요" hint={'휴대폰에서 이 화면을 열고 "알림 받기"를 누르세요.'} />}
            {cfg.devices.map((d) => (
              <SettingRow
                key={d.id}
                label={`${d.label}${d.id === myId ? ' (이 기기)' : ''}`}
                hint={
                  <span className={d.lastError ? 'text-rose-300' : ''}>
                    {d.lastError ? `마지막 전송 실패: ${d.lastError}` : d.lastOkAt ? `마지막 전송 ${when(d.lastOkAt)}` : `등록 ${when(d.createdAt)}`}
                  </span>
                }
                control={
                  <div className="flex gap-2">
                    <GlassButton size="sm" disabled={busy} onClick={() => onTest(d.id)} aria-label={`${d.label}에 시험 알림 보내기`}>
                      시험
                    </GlassButton>
                    <GlassButton size="sm" disabled={busy} onClick={() => onRemove(d.id)} aria-label={`${d.label} 알림 끄기`}>
                      삭제
                    </GlassButton>
                  </div>
                }
              />
            ))}
          </SettingGroup>
        </>
      )}
    </>
  );
};

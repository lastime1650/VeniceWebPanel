import React, { useEffect, useState } from 'react';
import { ExternalLink, ShieldAlert, X } from 'lucide-react';
// 글래스 UI 판 (src/glass/ 겹침층): 젖빛 띠 + HTTPS 열기 = 호박색 유리 버튼(링크), 닫기 = 아이콘 유리 버튼
import { GlassButton } from './liquid-glass/glass-button';

// Opened over plain HTTP from another device (e.g. the Tailscale IP on a phone), the page is not a
// "secure context": browsers then refuse app install (PWA), service worker, notifications and
// mic / camera. Point to the HTTPS address when the server has one.
interface AccessInfo {
  tailscaleDns: string | null;
  certEnabled: boolean;
  httpsUrl: string | null;
}

const DISMISS_KEY = 'venice.secureHint.dismissedAt';
const DISMISS_MS = 3 * 24 * 3600 * 1000;

export const SecureContextBanner: React.FC = () => {
  const insecure = typeof window !== 'undefined' && window.isSecureContext === false;
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return at > 0 && Date.now() - at < DISMISS_MS;
    } catch {
      return false;
    }
  });
  const [info, setInfo] = useState<AccessInfo | null>(null);

  useEffect(() => {
    if (!insecure || dismissed) return;
    fetch('/api/access-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setInfo(d))
      .catch(() => {});
  }, [insecure, dismissed]);

  if (!insecure || dismissed) return null;

  const target = info?.httpsUrl ? `${info.httpsUrl.replace(/\/$/, '')}${location.pathname}${location.search}` : null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
    setDismissed(true);
  };

  return (
    <div
      role="status"
      className="fixed z-[120] left-1/2 -translate-x-1/2 w-[min(560px,calc(100vw-16px))] flex items-start gap-3 px-4 py-3 rounded-2xl border border-amber-300/25 bg-[#17130a]/95 shadow-2xl shadow-black/50 text-[12px] text-amber-100"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 8px)' }}
    >
      <ShieldAlert className="w-4 h-4 mt-1 shrink-0 text-amber-300" />
      <div className="flex-1 min-w-0 leading-snug">
        <div className="font-semibold text-[12.5px]">보안 연결(HTTPS)이 아닌 주소입니다</div>
        <div className="text-amber-100/75 mt-0.5">
          이 주소에서는 브라우저가 앱 설치·알림·마이크/카메라를 막습니다.
          {target
            ? ' 아래 HTTPS 주소로 열면 앱으로 설치할 수 있습니다.'
            : ' 서버 PC에서 HTTPS(Tailscale serve)를 켠 뒤 그 주소로 접속하세요.'}
        </div>
        {target && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {/* 링크 그대로 (asChild): 같은 탭에서 HTTPS 주소로 이동 */}
            <GlassButton
              asChild
              size="sm"
              material="tinted"
              icon={<ExternalLink />}
              iconPosition="start"
              className="bg-amber-400 text-[#1a1405]"
            >
              <a href={target}>HTTPS로 열기</a>
            </GlassButton>
            <span className="min-w-0 font-mono text-[11px] text-amber-100/70 break-all">
              {info?.httpsUrl?.replace(/^https:\/\//, '').replace(/\/$/, '')}
            </span>
          </div>
        )}
      </div>
      <GlassButton size="sm" aria-label="닫기" icon={<X />} onClick={dismiss} className="w-8 !px-0 shrink-0" />
    </div>
  );
};

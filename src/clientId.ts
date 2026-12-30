// ---------------------------------------------------------------------------
// IDs: every new session is a UUID v4. crypto.randomUUID needs a secure context, which the
// Tailscale plain-HTTP address is not, so fall back to getRandomValues (allowed everywhere).
// ---------------------------------------------------------------------------
export function newSessionId(): string {
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof (c as any).randomUUID === 'function') {
    try {
      return (c as any).randomUUID();
    } catch {}
  }
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Identifies this page to the server: the page streaming a turn is not sent snapshots of it. */
export const RUNTIME_CLIENT_ID = newSessionId();

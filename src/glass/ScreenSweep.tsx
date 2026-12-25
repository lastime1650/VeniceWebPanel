import { memo, useEffect, type RefObject } from 'react';
import { glassPrefs } from './prefs';

// A single cached 2D drawing avoids compiling SVG gradients during the first
// transition. Use a software surface for the one paint, then composite it.
function paintStrip(canvas: HTMLCanvasElement) {
  if (canvas.width) return;
  canvas.width = 600;
  canvas.height = 1600;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.setTransform(canvas.width / 300, 0, 0, canvas.height / 800, 0, 0);
  const fill = ctx.createLinearGradient(0, 0, 277, 0);
  fill.addColorStop(0, '#7672ff00');
  fill.addColorStop(0.45, '#8663fb17');
  fill.addColorStop(0.79, '#397fff38');
  fill.addColorStop(0.94, '#55dcfa5c');
  fill.addColorStop(1, '#85f9ff1f');
  const rim = ctx.createLinearGradient(0, 0, 0, 800);
  rim.addColorStop(0, '#7b83ff24');
  rim.addColorStop(0.35, '#98f4ffc2');
  rim.addColorStop(0.7, '#b9a7ff73');
  rim.addColorStop(1, '#55dfff17');
  ctx.fillStyle = fill;
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.4;
  const band = (edge: string, alpha: number) => {
    const curve = new Path2D(edge);
    ctx.globalAlpha = alpha;
    ctx.stroke(curve);
    curve.lineTo(0, 800);
    curve.lineTo(0, 0);
    ctx.fill(curve);
  };
  band('M218 0C309 244 178 466 277 800', 1);
  band('M182 0C167 275 307 423 210 800', 0.55);
}

const enabled = () => glassPrefs.sweep() && !matchMedia('(prefers-reduced-motion: reduce)').matches;

// No page snapshots, input capture, layout reads or per-frame script.
export const ScreenSweep = memo(function ScreenSweep({ stripRef }: { stripRef: RefObject<HTMLCanvasElement | null> }) {
  useEffect(() => {
    if (stripRef.current && enabled()) paintStrip(stripRef.current);
  }, [stripRef]);
  return (
    <div aria-hidden="true" data-glass-skip="" style={{
      position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 35, contain: 'strict',
    }}>
      <canvas data-ui-sweep="" ref={stripRef} width={0} height={0}
        style={{ position: 'absolute', left: 0, top: 0, opacity: 0, transformOrigin: '0 0' }} />
    </div>
  );
});

export function playSweep(strip: HTMLCanvasElement | null, from: 'left' | 'bottom') {
  if (!strip?.animate) return;
  // The newest tap owns the animation. Cancelling it cannot change navigation.
  strip.getAnimations().forEach(animation => animation.cancel());
  if (document.hidden || !enabled()) return;
  paintStrip(strip); // Also covers enabling the effect in Settings after mount.
  const bottom = from === 'bottom';
  const height = CSS.supports('height', '100dvh') ? '100dvh' : '100vh';
  strip.style.width = bottom ? 'min(36vh, 300px)' : 'min(32vw, 480px)';
  strip.style.height = bottom ? '100vw' : '100%';
  const start = bottom ? `translate3d(0,${height},0) rotate(-90deg) translateX(-100%)` : 'translate3d(-100%,0,0)';
  const end = bottom ? 'translate3d(0,0,0) rotate(-90deg) translateX(0)' : 'translate3d(100vw,0,0)';
  strip.animate([
    { transform: start, opacity: 0 },
    { opacity: 0.9, offset: 0.18 },
    { opacity: 0.66, offset: 0.68 },
    { transform: end, opacity: 0 },
  ], { duration: bottom ? 320 : 380, easing: 'cubic-bezier(.22,.58,.38,1)' });
}

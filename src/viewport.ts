// Room on the screen: is the phone keyboard open, is the window very low (phone on its side)?
// Sets classes on <html> (kb-open, low-screen) for CSS and gives the same answer to components.
import { useSyncExternalStore } from 'react';

export interface ScreenRoom {
  /** On-screen keyboard is open */
  keyboard: boolean;
  /** Little height left, for whatever reason */
  low: boolean;
}

const LOW = 500;
const KEYBOARD_MIN = 120;

const isTyping = (el: Element | null) =>
  !!el &&
  ((el instanceof HTMLTextAreaElement && !el.readOnly) ||
    (el instanceof HTMLInputElement && !/^(button|checkbox|color|file|image|radio|range|reset|submit)$/.test(el.type) && !el.readOnly) ||
    (el instanceof HTMLElement && el.isContentEditable));

/** Pure, so it can be tested: heights are of the visible part of the page */
export function readRoom(o: { touch: boolean; typing: boolean; height: number; tallest: number; zoom: number }): ScreenRoom {
  if (o.zoom > 1.05) return { keyboard: false, low: o.height * o.zoom <= LOW };
  const keyboard = o.touch && o.typing && o.tallest - o.height > KEYBOARD_MIN;
  return { keyboard, low: o.height <= LOW };
}

let room: ScreenRoom = { keyboard: false, low: false };
const listeners = new Set<() => void>();
const tallestByWidth = new Map<number, number>();
let started = false;

function update() {
  const vv = window.visualViewport;
  const zoom = vv?.scale ?? 1;
  const height = Math.round(vv?.height ?? window.innerHeight);
  const width = window.innerWidth;
  const typing = isTyping(document.activeElement);
  if (zoom <= 1.05) tallestByWidth.set(width, Math.max(tallestByWidth.get(width) ?? 0, height, typing ? 0 : window.innerHeight));
  const next = readRoom({
    touch: window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0,
    typing,
    height,
    tallest: tallestByWidth.get(width) ?? height,
    zoom,
  });
  const root = document.documentElement;
  // Browsers that lay the keyboard over the page: fit the app into the part that is still visible
  const covered = next.keyboard && window.innerHeight - height > 1;
  if (covered) {
    root.style.setProperty('--app-h', `${height}px`);
    if (window.scrollY || (vv?.offsetTop ?? 0) > 0) window.scrollTo(0, 0);
  } else root.style.removeProperty('--app-h');
  if (next.keyboard === room.keyboard && next.low === room.low) return;
  room = next;
  root.classList.toggle('kb-open', room.keyboard);
  root.classList.toggle('low-screen', room.low);
  listeners.forEach((l) => l());
}

export function watchScreenRoom() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const soon = () => window.setTimeout(update, 0);
  window.addEventListener('resize', update);
  window.visualViewport?.addEventListener('resize', update);
  window.visualViewport?.addEventListener('scroll', update);
  document.addEventListener('focusin', soon);
  document.addEventListener('focusout', soon);
  update();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useScreenRoom = (): ScreenRoom => useSyncExternalStore(subscribe, () => room, () => room);

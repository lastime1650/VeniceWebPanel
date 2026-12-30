// What is typed or attached but not sent yet belongs to one conversation.
// Text is kept in this browser (survives a reload); attachments only while the page is open.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const PREFIX = 'venice.draft.';

/** A message for a conversation that does not exist yet has its own place per mode */
export const draftKeyOf = (sessionId: string | null, mode: string) => sessionId || `new-${mode}`;

export function loadDraft(key: string): string {
  try {
    return localStorage.getItem(PREFIX + key) || '';
  } catch {
    return '';
  }
}

export function saveDraft(key: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(PREFIX + key, text);
    else localStorage.removeItem(PREFIX + key);
  } catch {
    // Storage full or blocked: the text still lives in the page
  }
}

type Insert<A> = { text?: string; files?: A[] };

export function useComposerDraft<A extends { id: string }>(key: string) {
  const [input, setInput] = useState(() => loadDraft(key));
  const [attachments, setAttachments] = useState<A[]>([]);
  const [insert, setInsert] = useState<Insert<A> | null>(null);
  const shown = useRef(key);
  const text = useRef(input);
  text.current = input;
  const files = useRef(new Map<string, A[]>());
  /** What the box held when this conversation was opened, before anything was typed */
  const loaded = useRef(input);
  const attached = useRef(attachments);
  attached.current = attachments;
  const carry = useRef(false);
  const gone = useRef(new Set<string>());

  useLayoutEffect(() => {
    const from = shown.current;
    if (from === key) return;
    shown.current = key;
    if (carry.current) {
      // The same message goes on in another conversation (a new one made for it)
      carry.current = false;
      saveDraft(from, '');
      files.current.delete(from);
      // That conversation may hold an unsent text of its own: it stays, in front
      const own = loadDraft(key);
      const whole = own.trim() && own !== input ? [own, input].filter((t) => t.trim()).join('\n\n') : input;
      if (whole !== input) setInput(whole);
      saveDraft(key, whole);
      return;
    }
    if (!gone.current.has(from)) {
      saveDraft(from, input);
      if (attachments.length) files.current.set(from, attachments);
      else files.current.delete(from);
    }
    loaded.current = loadDraft(key);
    setInput(loaded.current);
    setAttachments(files.current.get(key) ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Text sent here from elsewhere in the app: added after a switch that comes with it, not before
  useEffect(() => {
    if (!insert) return;
    setInsert(null);
    if (insert.text) setInput((prev) => (prev.trim() ? `${prev}\n\n${insert.text}` : insert.text!));
    if (insert.files?.length) setAttachments((prev) => [...prev, ...insert.files!]);
  }, [insert]);

  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft(shown.current, text.current), 250);
    return () => window.clearTimeout(timer);
  }, [input]);
  useEffect(() => {
    const flush = () => saveDraft(shown.current, text.current);
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  /** Call just before switching: what is typed moves along instead of staying behind */
  const carryDraft = useCallback(() => {
    carry.current = true;
  }, []);
  /** The same for a switch the user did not make: only what was typed or attached since, not an older draft */
  const carryTyped = useCallback(() => {
    if ((text.current.trim() && text.current !== loaded.current) || attached.current.length) carry.current = true;
  }, []);
  /** A message was accepted: remove it where it was typed, also when another conversation is open by now */
  const clearSent = useCallback((where: string, sentText: string | null, sentFiles: A[]) => {
    const rest = (list: A[]) => list.filter((a) => !sentFiles.some((s) => s.id === a.id));
    if (shown.current === where) {
      if (sentText !== null) setInput((prev) => (prev.trim() === sentText ? '' : prev));
      if (sentFiles.length) setAttachments(rest);
      return;
    }
    if (sentText !== null && loadDraft(where).trim() === sentText) saveDraft(where, '');
    const kept = files.current.get(where);
    if (kept) files.current.set(where, rest(kept));
  }, []);
  /** An upload that finished: goes to the conversation it was started in */
  const attachTo = useCallback((where: string, file: A) => {
    if (shown.current === where) setAttachments((prev) => [...prev, file]);
    else if (!gone.current.has(where)) files.current.set(where, [...(files.current.get(where) ?? []), file]);
  }, []);
  /** Sent messages that come back unread: in front of what was typed since, in the conversation they were sent from.
   *  True when that conversation is the one on screen. */
  const putBack = useCallback((where: string, back: string, backFiles: A[]) => {
    const join = (typed: string) => [back, typed].filter((t) => t.trim()).join('\n\n');
    const merge = (list: A[]) => [...backFiles, ...list.filter((a) => !backFiles.some((b) => b.id === a.id))];
    if (shown.current === where) {
      setInput(join);
      if (backFiles.length) setAttachments(merge);
      return true;
    }
    if (!gone.current.has(where)) {
      saveDraft(where, join(loadDraft(where)));
      if (backFiles.length) files.current.set(where, merge(files.current.get(where) ?? []));
    }
    return false;
  }, []);
  const forgetDraft = useCallback((where: string) => {
    gone.current.add(where);
    files.current.delete(where);
    saveDraft(where, '');
  }, []);

  return { input, setInput, attachments, setAttachments, insertDraft: setInsert, carryDraft, carryTyped, clearSent, attachTo, putBack, forgetDraft };
}

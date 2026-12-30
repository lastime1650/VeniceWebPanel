// Phone back button: closes the open panel instead of leaving the app.
import { useEffect, useRef } from 'react';

const MARK = 'venicePanel';

export function useBackCloses(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  const placed = useRef(false);
  const ignoreNext = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const onPop = () => {
      if (ignoreNext.current) {
        ignoreNext.current = false;
        return;
      }
      if (!placed.current) return;
      placed.current = false;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (open) {
      if (!placed.current) {
        window.history.pushState({ ...(window.history.state || {}), [MARK]: true }, '');
        placed.current = true;
      }
      return;
    }
    if (!placed.current) return;
    // Closed by a button: take our own entry off again (a moment later, as another panel may open right away)
    timer.current = window.setTimeout(() => {
      placed.current = false;
      if (!window.history.state?.[MARK]) return;
      ignoreNext.current = true;
      window.history.back();
    }, 50);
  }, [open]);
}

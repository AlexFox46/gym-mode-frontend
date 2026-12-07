import { useEffect, useRef } from 'react';

const EDGE_PX = 24;        // il gesto deve partire dal bordo sinistro
const MIN_DX = 70;         // spostamento orizzontale minimo per confermare il "back"
const LOCK_PX = 10;        // soglia per decidere se il gesto è orizzontale o verticale
const DIRECTION_RATIO = 2; // |dx| deve essere > 2 × |dy| al rilascio
const FOLLOW_RESISTANCE = 0.85;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Swipe da sinistra a destra (dal bordo sinistro) per tornare indietro.
 * - `onBack`: chiamata a gesto confermato.
 * - `canGoBack`: se restituisce false il gesto è ignorato (nessuna schermata da chiudere).
 * - `targetRef`: elemento che segue il dito durante il gesto (micro-interazione).
 * Ignora i gesti che partono da `[data-no-swipe]` o da slider. Listener passivi.
 */
export const useSwipeBack = (onBack, { enabled = true, canGoBack, targetRef } = {}) => {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const canGoBackRef = useRef(canGoBack);
  canGoBackRef.current = canGoBack;

  useEffect(() => {
    if (!enabled) return undefined;
    let start = null;
    let locked = false;

    const setOffset = (el, dx, animate) => {
      if (!el) return;
      el.style.transition = animate ? 'transform 200ms ease-out, opacity 200ms ease-out' : 'none';
      el.style.transform = dx ? `translateX(${dx}px)` : '';
      el.style.opacity = dx ? String(Math.max(0.6, 1 - dx / 600)) : '';
    };

    const reset = (el, fromDx) => {
      if (!el) return;
      // Parte dall'offset corrente e torna a 0 con una transizione
      setOffset(el, fromDx, false);
      requestAnimationFrame(() => {
        setOffset(el, 0, true);
        const clear = () => {
          el.style.transition = '';
          el.removeEventListener('transitionend', clear);
        };
        el.addEventListener('transitionend', clear);
      });
    };

    const onTouchStart = (e) => {
      locked = false;
      if (e.touches.length !== 1) { start = null; return; }
      const t = e.touches[0];
      const target = e.target;
      const blocked = target.closest && target.closest('[data-no-swipe], input[type="range"]');
      const allowed = !canGoBackRef.current || canGoBackRef.current();
      start = t.clientX <= EDGE_PX && !blocked && allowed ? { x: t.clientX, y: t.clientY } : null;
    };

    const onTouchMove = (e) => {
      if (!start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!locked) {
        if (Math.abs(dy) > LOCK_PX && Math.abs(dy) > Math.abs(dx)) { start = null; return; } // scroll verticale
        if (dx > LOCK_PX && dx > Math.abs(dy)) locked = true;
        else return;
      }
      if (!prefersReducedMotion()) {
        setOffset(targetRef?.current, Math.max(0, dx) * FOLLOW_RESISTANCE, false);
      }
    };

    const onTouchEnd = (e) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const wasLocked = locked;
      start = null;
      locked = false;
      const el = targetRef?.current;
      const offset = Math.max(0, dx) * FOLLOW_RESISTANCE;
      const confirmed = dx > MIN_DX && Math.abs(dx) > DIRECTION_RATIO * Math.abs(dy);

      if (confirmed) {
        onBackRef.current?.();
        // La nuova schermata "rientra" dalla posizione del dito
        if (wasLocked && !prefersReducedMotion()) reset(el, offset); else setOffset(el, 0, false);
      } else if (wasLocked) {
        reset(el, offset); // annullato: torna in posizione
      }
    };

    const onTouchCancel = () => {
      if (locked) reset(targetRef?.current, 0);
      start = null;
      locked = false;
    };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [enabled, targetRef]);
};

import React, { useEffect, useState } from 'react';
import {
  beginGlobalRefresh,
  isRefreshButtonElement,
  subscribeGlobalRefresh,
} from '../utils/refreshFeedback';

const MIN_FEEDBACK_MS = 650;
const MAX_WAIT_MS = 12_000;

export const GlobalRefreshBar: React.FC = React.memo(() => {
  const [activeCount, setActiveCount] = useState(0);
  const [isCompleting, setIsCompleting] = useState(false);

  useEffect(() => {
    return subscribeGlobalRefresh((count, completing) => {
      setActiveCount(count);
      setIsCompleting(completing);
    });
  }, []);

  // Universal capture-phase click enhancer so EVERY refresh button across the entire app
  // displays unmistakable spin + sweep animation for at least MIN_FEEDBACK_MS and until async work settles.
  useEffect(() => {
    const activeCleanups = new WeakMap<HTMLButtonElement, () => void>();

    const handleButtonClickCapture = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const btn = target?.closest('button') as HTMLButtonElement | null;
      if (!btn || btn.disabled) return;
      if (!isRefreshButtonElement(btn)) return;

      // Clear any prior pulse on this button
      activeCleanups.get(btn)?.();

      const startedAt = Date.now();
      btn.setAttribute('data-qv-refreshing', 'true');
      btn.removeAttribute('data-qv-refreshed');

      const endGlobal = beginGlobalRefresh();
      let cleanedUp = false;
      let pollTimer: number | null = null;
      let doneFlashTimer: number | null = null;

      const finishVisual = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        if (pollTimer !== null) window.clearInterval(pollTimer);
        btn.removeAttribute('data-qv-refreshing');
        btn.setAttribute('data-qv-refreshed', 'true');
        endGlobal();
        doneFlashTimer = window.setTimeout(() => {
          btn.removeAttribute('data-qv-refreshed');
        }, 700);
      };

      const checkReadyToFinish = () => {
        if (cleanedUp) return;
        const elapsed = Date.now() - startedAt;
        if (elapsed < MIN_FEEDBACK_MS) return;

        const iconStillSpinning = Boolean(btn.querySelector('svg.animate-spin'));
        const stillBusy = btn.disabled || btn.getAttribute('aria-busy') === 'true' || iconStillSpinning;

        if (!stillBusy || elapsed >= MAX_WAIT_MS) {
          finishVisual();
        }
      };

      pollTimer = window.setInterval(checkReadyToFinish, 90);

      activeCleanups.set(btn, () => {
        if (pollTimer !== null) window.clearInterval(pollTimer);
        if (doneFlashTimer !== null) window.clearTimeout(doneFlashTimer);
        btn.removeAttribute('data-qv-refreshing');
        endGlobal();
        cleanedUp = true;
      });
    };

    document.addEventListener('click', handleButtonClickCapture, true);
    return () => {
      document.removeEventListener('click', handleButtonClickCapture, true);
    };
  }, []);

  const visible = activeCount > 0 || isCompleting;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed top-0 inset-x-0 z-[80] h-[2.5px] overflow-hidden transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        className={`h-full w-full ${
          activeCount > 0 ? 'qv-global-refresh-bar' : 'bg-gradient-to-r from-[#2DE2B1] to-[#7C5CFF]'
        }`}
      />
    </div>
  );
});
GlobalRefreshBar.displayName = 'GlobalRefreshBar';

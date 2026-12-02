type RefreshListener = (activeCount: number, isCompleting: boolean) => void;

let activeRefreshCount = 0;
let completingState = false;
let completingTimer: number | null = null;
const listeners = new Set<RefreshListener>();

function emitState() {
  for (const listener of listeners) {
    listener(activeRefreshCount, completingState);
  }
}

export function subscribeGlobalRefresh(listener: RefreshListener): () => void {
  listeners.add(listener);
  listener(activeRefreshCount, completingState);
  return () => {
    listeners.delete(listener);
  };
}

export function beginGlobalRefresh(): () => void {
  if (completingTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(completingTimer);
    completingTimer = null;
  }
  completingState = false;
  activeRefreshCount += 1;
  emitState();

  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    activeRefreshCount = Math.max(0, activeRefreshCount - 1);
    if (activeRefreshCount === 0) {
      completingState = true;
      emitState();
      if (typeof window !== 'undefined') {
        completingTimer = window.setTimeout(() => {
          completingState = false;
          completingTimer = null;
          emitState();
        }, 480);
      }
    } else {
      emitState();
    }
  };
}

export function triggerGlobalRefreshPulse(minDurationMs = 650): () => void {
  const finish = beginGlobalRefresh();
  if (typeof window !== 'undefined') {
    const timer = window.setTimeout(() => {
      finish();
    }, minDurationMs);
    return () => {
      window.clearTimeout(timer);
      finish();
    };
  }
  return finish;
}

export function isRefreshButtonElement(btn: HTMLButtonElement): boolean {
  if (btn.dataset.autoRefreshToggle === 'true') return false;
  if (btn.dataset.refreshBtn === 'true') return true;
  if (btn.querySelector('svg.lucide-refresh-cw, svg.lucide-rotate-cw')) {
    return true;
  }
  const label = `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('title') ?? ''} ${btn.textContent ?? ''}`.toLowerCase();
  return /\b(segarkan|refresh|perbarui|sinkronkan|sinkronisasi ulang|muat ulang|pindai|coba lagi|analisa ulang|scan sekarang)\b/i.test(
    label
  );
}

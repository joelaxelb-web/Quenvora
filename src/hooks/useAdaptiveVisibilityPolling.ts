import { useEffect, useMemo, useRef, useState } from 'react';

export type VisibilitySyncMode = 'active' | 'unfocused' | 'hidden';

export interface UseAdaptiveVisibilityPollingOptions {
  enabled?: boolean;
  activeIntervalMs?: number;
  unfocusedIntervalMs?: number;
  hiddenIntervalMs?: number;
  activeWhaleIntervalMs?: number;
  unfocusedWhaleIntervalMs?: number;
  hiddenWhaleIntervalMs?: number;
  onResumeVisible?: () => void;
}

export interface AdaptiveVisibilityPollingState {
  isTabVisible: boolean;
  isWindowFocused: boolean;
  visibilityMode: VisibilitySyncMode;
  pollingIntervalMs: number;
  whaleIntervalMs: number;
  clockTickMs: number;
  syncModeLabel: string;
}

function readTabVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden';
}

function readWindowFocused(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    return document.hasFocus();
  } catch {
    return true;
  }
}

export function useAdaptiveVisibilityPolling(
  options: UseAdaptiveVisibilityPollingOptions = {}
): AdaptiveVisibilityPollingState {
  const {
    enabled = true,
    activeIntervalMs = 900,
    unfocusedIntervalMs = 1600,
    hiddenIntervalMs = 10_000,
    activeWhaleIntervalMs = 8_000,
    unfocusedWhaleIntervalMs = 15_000,
    hiddenWhaleIntervalMs = 45_000,
    onResumeVisible,
  } = options;

  const [isTabVisible, setIsTabVisible] = useState<boolean>(readTabVisible);
  const [isWindowFocused, setIsWindowFocused] = useState<boolean>(readWindowFocused);

  const onResumeRef = useRef(onResumeVisible);
  onResumeRef.current = onResumeVisible;

  const prevVisibleRef = useRef<boolean>(isTabVisible);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }

    const syncVisibility = () => {
      const nextVisible = readTabVisible();
      const nextFocused = readWindowFocused();
      setIsTabVisible(nextVisible);
      setIsWindowFocused(nextFocused);

      if (!prevVisibleRef.current && nextVisible) {
        onResumeRef.current?.();
      }
      prevVisibleRef.current = nextVisible;
    };

    const handleFocus = () => {
      setIsWindowFocused(true);
      const nextVisible = readTabVisible();
      setIsTabVisible(nextVisible);
      if (!prevVisibleRef.current && nextVisible) {
        onResumeRef.current?.();
      }
      prevVisibleRef.current = nextVisible;
    };

    const handleBlur = () => {
      setIsWindowFocused(false);
    };

    syncVisibility();

    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);

    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, [enabled]);

  return useMemo(() => {
    if (!isTabVisible) {
      return {
        isTabVisible: false,
        isWindowFocused,
        visibilityMode: 'hidden',
        pollingIntervalMs: hiddenIntervalMs,
        whaleIntervalMs: hiddenWhaleIntervalMs,
        clockTickMs: 5_000,
        syncModeLabel: 'Power Saver (Hidden Tab)',
      };
    }

    if (!isWindowFocused) {
      return {
        isTabVisible: true,
        isWindowFocused: false,
        visibilityMode: 'unfocused',
        pollingIntervalMs: unfocusedIntervalMs,
        whaleIntervalMs: unfocusedWhaleIntervalMs,
        clockTickMs: 1_000,
        syncModeLabel: 'Adaptive (Background)',
      };
    }

    return {
      isTabVisible: true,
      isWindowFocused: true,
      visibilityMode: 'active',
      pollingIntervalMs: activeIntervalMs,
      whaleIntervalMs: activeWhaleIntervalMs,
      clockTickMs: 1_000,
      syncModeLabel: 'Active Tab (Real-Time)',
    };
  }, [
    isTabVisible,
    isWindowFocused,
    activeIntervalMs,
    unfocusedIntervalMs,
    hiddenIntervalMs,
    activeWhaleIntervalMs,
    unfocusedWhaleIntervalMs,
    hiddenWhaleIntervalMs,
  ]);
}

export interface UseSmoothPriceHistoryOptions {
  history: number[];
  targetPrice: number;
  active: boolean;
  isTabVisible?: boolean;
  fallbackChangePct?: number;
}

export interface SmoothPriceHistoryResult {
  series: number[];
  deltaPct: number;
  smoothedPrice: number;
}

export function useSmoothPriceHistory({
  history,
  targetPrice,
  active,
  isTabVisible = true,
  fallbackChangePct = 0,
}: UseSmoothPriceHistoryOptions): SmoothPriceHistoryResult {
  const sanitizedHistory = useMemo(
    () => history.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0),
    [history]
  );

  const validTarget =
    typeof targetPrice === 'number' && Number.isFinite(targetPrice) && targetPrice > 0
      ? targetPrice
      : sanitizedHistory[sanitizedHistory.length - 1] ?? 0;

  const [smoothedPrice, setSmoothedPrice] = useState<number>(validTarget);
  const displayedRef = useRef<number>(validTarget);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (validTarget <= 0) {
      displayedRef.current = 0;
      setSmoothedPrice(0);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (
      !active ||
      !isTabVisible ||
      prefersReducedMotion ||
      displayedRef.current <= 0 ||
      typeof requestAnimationFrame === 'undefined'
    ) {
      displayedRef.current = validTarget;
      setSmoothedPrice(validTarget);
      return;
    }

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    let prevTs = performance.now();
    const step = (nowTs: number) => {
      const current = displayedRef.current;
      const dt = Math.min(48, Math.max(8, nowTs - prevTs));
      prevTs = nowTs;
      const diff = validTarget - current;
      const epsilon = Math.max(validTarget * 1e-6, 1e-12);

      if (Math.abs(diff) <= epsilon) {
        displayedRef.current = validTarget;
        setSmoothedPrice(validTarget);
        rafRef.current = null;
        return;
      }

      const alpha = 1 - Math.exp(-dt / 95);
      const nextVal = current + diff * alpha;
      displayedRef.current = nextVal;
      setSmoothedPrice(nextVal);
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [validTarget, active, isTabVisible]);

  return useMemo(() => {
    const liveTip = smoothedPrice > 0 ? smoothedPrice : validTarget;
    let series: number[];

    if (sanitizedHistory.length >= 2) {
      const sliced = sanitizedHistory.slice(-47);
      series = liveTip > 0 ? [...sliced, liveTip] : sliced;
    } else if (sanitizedHistory.length === 1) {
      const base = sanitizedHistory[0];
      series = liveTip > 0 ? [base, liveTip] : [base, base];
    } else if (liveTip > 0) {
      series = [liveTip, liveTip];
    } else {
      series = [];
    }

    let deltaPct = fallbackChangePct;
    if (series.length >= 2 && series[0] > 0) {
      const computed = ((series[series.length - 1] - series[0]) / series[0]) * 100;
      if (Number.isFinite(computed) && (sanitizedHistory.length >= 2 || Math.abs(computed) > 0.001)) {
        deltaPct = computed;
      }
    }

    return {
      series,
      deltaPct: Number.isFinite(deltaPct) ? deltaPct : 0,
      smoothedPrice: liveTip,
    };
  }, [sanitizedHistory, smoothedPrice, validTarget, fallbackChangePct]);
}

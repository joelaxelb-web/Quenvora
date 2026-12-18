import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import { BarChart2, ChevronDown, ChevronUp, Maximize2, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { useAdaptiveVisibilityPolling } from '../hooks/useAdaptiveVisibilityPolling';
import type { OhlcvCandle, OhlcvTimeframe, PoolRecentTrade } from '../types/solana';
import { computeShortTermTrendlines } from '../utils/chartTrendlines';
import type { PivotPointLevels } from '../utils/pivotPoints';
import { formatCompactUsd, formatPrice } from '../utils/solanaWallet';
import { shouldUseRealtimeSseStream } from '../utils/staticApiFallback';
import { analyzeCandleTrendStructure } from '../utils/trendStructureAnalysis';

export interface SmartEntryChartLevels {
  entryRef?: number;
  atrPct?: number;
  tp1Pct?: number;
  tp2Pct?: number;
  isNearDemand?: boolean;
  demandZoneLow: number;
  demandZoneHigh: number;
  keySupportPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
}

export interface ChartFibonacciOverlayLevels {
  swingHigh: number;
  swingLow: number;
  fib382: number;
  fib500: number;
  fib618: number;
  fib786: number;
}

interface LightweightTokenChartProps {
  chainId?: string;
  pairAddress: string;
  symbol: string;
  name?: string;
  currentPrice: number;
  target50Price?: number;
  target2xPrice?: number;
  customAbovePrice?: number | null;
  customBelowPrice?: number | null;
  pivotLevels?: PivotPointLevels | null;
  smartLevels?: SmartEntryChartLevels | null;
  fibonacciLevels?: ChartFibonacciOverlayLevels | null;
  defaultShowFibonacci?: boolean;
  recentTrades?: PoolRecentTrade[];
  height?: number;
  defaultTimeframe?: OhlcvTimeframe;
  defaultShowRsi?: boolean;
  defaultShowMacd?: boolean;
  showRsiOverlay?: boolean;
  onShowRsiOverlayChange?: (next: boolean) => void;
  showTrendlines?: boolean;
  onShowTrendlinesChange?: (next: boolean) => void;
  showTrendStructure?: boolean;
  onShowTrendStructureChange?: (next: boolean) => void;
  externalTimeframe?: OhlcvTimeframe;
  onTimeframeChange?: (tf: OhlcvTimeframe) => void;
  externalCandles?: OhlcvCandle[];
  externalCandlesTf?: OhlcvTimeframe;
  streamConnected?: boolean;
  isTabVisible?: boolean;
  onCandlesLoaded?: (candles: OhlcvCandle[], timeframe: OhlcvTimeframe) => void;
  onResolvedFibChange?: (fib: ChartFibonacciOverlayLevels | null) => void;
}

const TIMEFRAMES: Array<{ id: OhlcvTimeframe; label: string }> = [
  { id: '1m', label: '1m' },
  { id: '5m', label: '5m' },
  { id: '15m', label: '15m' },
  { id: '1h', label: '1h' },
  { id: '4h', label: '4h' },
  { id: '1d', label: '1d' },
];

const TIMEFRAME_SECONDS: Record<OhlcvTimeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

function mergeStableRawCandles(
  prev: OhlcvCandle[],
  incoming: OhlcvCandle[],
  tf: OhlcvTimeframe
): OhlcvCandle[] {
  if (!incoming.length) return prev;
  if (!prev.length) return [...incoming].sort((a, b) => a.timestamp - b.timestamp);

  // Never downgrade an already loaded rich dataset with a smaller fallback array
  if (prev.length >= 55 && incoming.length <= 48) {
    const stepMs = (TIMEFRAME_SECONDS[tf] ?? 60) * 1000;
    const latestPrev = prev[prev.length - 1];
    const latestIn = incoming[incoming.length - 1];
    if (latestIn && latestPrev && latestIn.close > 0) {
      const cloned = prev.map((c) => ({ ...c }));
      const nowBucketMs = Math.floor(Date.now() / stepMs) * stepMs;
      const last = cloned[cloned.length - 1];
      if (last.timestamp < nowBucketMs && nowBucketMs - last.timestamp <= stepMs * 4) {
        cloned.push({
          timestamp: nowBucketMs,
          open: last.close,
          high: Math.max(last.close, latestIn.close),
          low: Math.min(last.close, latestIn.close),
          close: latestIn.close,
          volume: latestIn.volume || 0,
        });
      } else {
        last.close = latestIn.close;
        last.high = Math.max(last.high, latestIn.close);
        last.low = Math.min(last.low, latestIn.close);
      }
      return cloned;
    }
    return prev;
  }

  const stepMs = (TIMEFRAME_SECONDS[tf] ?? 60) * 1000;
  const currentBucketMs = Math.floor(Date.now() / stepMs) * stepMs;
  const byBucket = new Map<number, OhlcvCandle>();
  for (const c of prev) {
    const bTs = Math.floor(c.timestamp / stepMs) * stepMs;
    if (bTs > 0 && c.close > 0) byBucket.set(bTs, { ...c, timestamp: bTs });
  }
  for (const c of incoming) {
    const bTs = Math.floor(c.timestamp / stepMs) * stepMs;
    if (bTs <= 0 || c.close <= 0) continue;
    // Preserve already settled historical candles; only fill missing buckets or update active/just-closed bars
    if (!byBucket.has(bTs) || bTs >= currentBucketMs - stepMs) {
      byBucket.set(bTs, { ...c, timestamp: bTs });
    }
  }
  return Array.from(byBucket.values())
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-140);
}

function formatCountdown(remainingSec: number): string {
  const safe = Math.max(0, Math.floor(remainingSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface NormalizedCandle extends OhlcvCandle {
  timeSec: number;
}

function normalizeCandles(
  raw: OhlcvCandle[],
  currentPrice: number,
  timeframe: OhlcvTimeframe,
  recentTrades: PoolRecentTrade[],
  nowSec: number
): NormalizedCandle[] {
  if (!raw.length) return [];
  const tfSec = TIMEFRAME_SECONDS[timeframe] ?? 60;
  const sorted = [...raw].sort((a, b) => a.timestamp - b.timestamp);
  const byBucket = new Map<number, NormalizedCandle>();

  for (const c of sorted) {
    const rawSec = Math.floor(c.timestamp / 1000);
    if (!Number.isFinite(rawSec) || rawSec <= 0) continue;
    const bucketSec = Math.floor(rawSec / tfSec) * tfSec;
    const existing = byBucket.get(bucketSec);
    if (!existing) {
      byBucket.set(bucketSec, { ...c, timestamp: bucketSec * 1000, timeSec: bucketSec });
    } else {
      byBucket.set(bucketSec, {
        timestamp: bucketSec * 1000,
        timeSec: bucketSec,
        open: existing.open,
        high: Math.max(existing.high, c.high),
        low: Math.min(existing.low, c.low),
        close: c.close,
        volume: Math.max(existing.volume, c.volume),
      });
    }
  }

  const out = Array.from(byBucket.values()).sort((a, b) => a.timeSec - b.timeSec);
  if (out.length === 0) return out;

  // Roll seamlessly into current active timeframe bar (TradingView / Jupiter / GMGN clock alignment)
  const currentBucketSec = Math.floor(nowSec / tfSec) * tfSec;
  const lastBeforeRoll = out[out.length - 1];
  const fallbackSpot = currentPrice > 0 ? currentPrice : lastBeforeRoll.close;

  if (currentBucketSec > lastBeforeRoll.timeSec && currentBucketSec - lastBeforeRoll.timeSec <= tfSec * 3) {
    out.push({
      timestamp: currentBucketSec * 1000,
      timeSec: currentBucketSec,
      open: lastBeforeRoll.close,
      high: Math.max(lastBeforeRoll.close, fallbackSpot),
      low: Math.min(lastBeforeRoll.close, fallbackSpot),
      close: fallbackSpot,
      volume: 0,
    });
  }

  // Fold live swaps inside the active forming candle bucket so wicks & volume react immediately
  const latestBar = out[out.length - 1];
  if (recentTrades.length > 0 && latestBar) {
    const tradesInBar = recentTrades
      .filter((tr) => {
        const tsSec = Math.floor(new Date(tr.timestamp).getTime() / 1000);
        return Number.isFinite(tsSec) && tsSec >= latestBar.timeSec && tr.priceUsd > 0;
      })
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    if (tradesInBar.length > 0) {
      let high = latestBar.high;
      let low = latestBar.low;
      let tradeVolUsd = 0;
      for (const tr of tradesInBar) {
        high = Math.max(high, tr.priceUsd);
        low = Math.min(low, tr.priceUsd);
        tradeVolUsd += tr.usdValue || 0;
      }
      const newestTradeClose = tradesInBar[tradesInBar.length - 1].priceUsd;
      const effectiveClose = currentPrice > 0 ? currentPrice : newestTradeClose;
      out[out.length - 1] = {
        ...latestBar,
        high: Math.max(high, effectiveClose),
        low: Math.min(low, effectiveClose),
        close: effectiveClose,
        volume: Math.max(latestBar.volume, tradeVolUsd),
      };
    } else if (currentPrice > 0) {
      out[out.length - 1] = {
        ...latestBar,
        close: currentPrice,
        high: Math.max(latestBar.high, currentPrice),
        low: Math.min(latestBar.low, currentPrice),
      };
    }
  } else if (currentPrice > 0 && latestBar) {
    out[out.length - 1] = {
      ...latestBar,
      close: currentPrice,
      high: Math.max(latestBar.high, currentPrice),
      low: Math.min(latestBar.low, currentPrice),
    };
  }

  return out;
}

function calcEma(values: number[], period: number): (number | null)[] {
  const n = values.length;
  if (n === 0) return [];
  const k = 2 / (period + 1);
  const out: (number | null)[] = new Array(n).fill(null);

  if (n >= period + 3) {
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    let ema = sum / period;
    out[period - 1] = ema;
    for (let i = period; i < n; i++) {
      ema = values[i] * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }

  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < n; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcSma(values: number[], period: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (n === 0) return out;
  const effectivePeriod = Math.min(period, Math.max(5, Math.floor(n * 0.6)));
  let rolling = 0;
  for (let i = 0; i < n; i++) {
    rolling += values[i];
    if (i >= effectivePeriod) {
      rolling -= values[i - effectivePeriod];
    }
    if (i >= effectivePeriod - 1) {
      out[i] = rolling / effectivePeriod;
    }
  }
  return out;
}

function calcBollingerBands(
  closes: number[],
  period = 20,
  mult = 2
): { upper: (number | null)[]; basis: (number | null)[]; lower: (number | null)[] } {
  const n = closes.length;
  const upper: (number | null)[] = new Array(n).fill(null);
  const basis: (number | null)[] = new Array(n).fill(null);
  const lower: (number | null)[] = new Array(n).fill(null);
  if (n < 6) return { upper, basis, lower };

  const effPeriod = n >= period ? period : Math.max(5, Math.floor(n * 0.45));
  for (let i = effPeriod - 1; i < n; i++) {
    let sum = 0;
    for (let j = i - effPeriod + 1; j <= i; j++) sum += closes[j];
    const mean = sum / effPeriod;
    let sqDiff = 0;
    for (let j = i - effPeriod + 1; j <= i; j++) {
      const d = closes[j] - mean;
      sqDiff += d * d;
    }
    const std = Math.sqrt(sqDiff / effPeriod);
    basis[i] = mean;
    upper[i] = mean + mult * std;
    lower[i] = Math.max(0, mean - mult * std);
  }
  return { upper, basis, lower };
}

function calcVwap(candles: NormalizedCandle[]): (number | null)[] {
  const n = candles.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (n === 0) return out;
  let cumPv = 0;
  let cumVol = 0;
  let cumTypical = 0;
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const typical = (c.high + c.low + c.close) / 3;
    const vol = Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 0;
    cumPv += typical * vol;
    cumVol += vol;
    cumTypical += typical;
    out[i] = cumVol > 0 ? cumPv / cumVol : cumTypical / (i + 1);
  }
  return out;
}

function calcRsi(closes: number[], period = 14): (number | null)[] {
  const n = closes.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (n < 4) return out;
  const effPeriod = n >= period + 2 ? period : Math.max(3, Math.floor((n - 1) * 0.6));

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= effPeriod; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }
  avgGain /= effPeriod;
  avgLoss /= effPeriod;
  out[effPeriod] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = effPeriod + 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (effPeriod - 1) + gain) / effPeriod;
    avgLoss = (avgLoss * (effPeriod - 1) + loss) / effPeriod;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function calcMacd(closes: number[]) {
  const ema12 = calcEma(closes, 12);
  const ema26 = calcEma(closes, 26);
  const macdLine: (number | null)[] = closes.map((_, i) => {
    const a = ema12[i];
    const b = ema26[i];
    return a !== null && b !== null ? a - b : null;
  });

  const validMacdIndices: number[] = [];
  const validMacdValues: number[] = [];
  macdLine.forEach((v, idx) => {
    if (v !== null) {
      validMacdIndices.push(idx);
      validMacdValues.push(v);
    }
  });

  const signalRaw = calcEma(validMacdValues, 9);
  const signalLine: (number | null)[] = new Array(closes.length).fill(null);
  const histogram: (number | null)[] = new Array(closes.length).fill(null);

  validMacdIndices.forEach((origIdx, k) => {
    const sig = signalRaw[k];
    const m = macdLine[origIdx];
    if (sig !== null && m !== null) {
      signalLine[origIdx] = sig;
      histogram[origIdx] = m - sig;
    }
  });

  return { macdLine, signalLine, histogram };
}

function calcAtr14Pct(candles: NormalizedCandle[]): number {
  if (candles.length < 2) return 4.0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const pc = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc)));
  }
  const period = Math.min(14, trs.length);
  let atr = trs.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  const lastClose = candles[candles.length - 1]?.close || 1;
  return lastClose > 0 && Number.isFinite(atr) ? (atr / lastClose) * 100 : 4.0;
}

function getPricePrecision(price: number): { precision: number; minMove: number } {
  if (!Number.isFinite(price) || price <= 0) {
    return { precision: 6, minMove: 0.000001 };
  }
  if (price >= 100) return { precision: 2, minMove: 0.01 };
  if (price >= 1) return { precision: 4, minMove: 0.0001 };
  if (price >= 0.01) return { precision: 6, minMove: 0.000001 };
  return { precision: 8, minMove: 0.00000001 };
}

export const LightweightTokenChart: React.FC<LightweightTokenChartProps> = ({
  chainId,
  pairAddress,
  symbol,
  name,
  currentPrice,
  target50Price,
  target2xPrice,
  customAbovePrice,
  customBelowPrice,
  pivotLevels,
  smartLevels,
  fibonacciLevels,
  defaultShowFibonacci = true,
  recentTrades = [],
  height = 380,
  defaultTimeframe = '15m',
  defaultShowRsi = true,
  defaultShowMacd = true,
  showRsiOverlay: externalShowRsiOverlay,
  onShowRsiOverlayChange,
  showTrendlines: externalShowTrendlines,
  onShowTrendlinesChange,
  showTrendStructure: externalShowTrendStructure,
  onShowTrendStructureChange,
  externalTimeframe,
  onTimeframeChange,
  externalCandles,
  externalCandlesTf,
  streamConnected = false,
  isTabVisible: externalIsTabVisible,
  onCandlesLoaded,
  onResolvedFibChange,
}) => {
  const [internalTimeframe, setInternalTimeframe] = useState<OhlcvTimeframe>(defaultTimeframe);
  const timeframe = externalTimeframe ?? internalTimeframe;
  const setTimeframe = useCallback(
    (nextTf: OhlcvTimeframe) => {
      setInternalTimeframe(nextTf);
      onTimeframeChange?.(nextTf);
    },
    [onTimeframeChange]
  );

  const [rawCandles, setRawCandles] = useState<OhlcvCandle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastTickAt, setLastTickAt] = useState<number>(Date.now());
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));

  // TradingView chart presentation & technical indicator toggles
  const [chartStyle, setChartStyle] = useState<'candle' | 'area'>('candle');
  const [useLogScale, setUseLogScale] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [showMa, setShowMa] = useState(true);
  const [showBb, setShowBb] = useState(false);
  const [showVwap, setShowVwap] = useState(false);
  const [showRsi, setShowRsi] = useState(defaultShowRsi);
  const [internalShowRsiOverlay, setInternalShowRsiOverlay] = useState(false);
  const showRsiOverlay = externalShowRsiOverlay ?? internalShowRsiOverlay;
  const setShowRsiOverlay = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(showRsiOverlay) : next;
      setInternalShowRsiOverlay(resolved);
      onShowRsiOverlayChange?.(resolved);
    },
    [showRsiOverlay, onShowRsiOverlayChange]
  );
  const [internalShowTrendlines, setInternalShowTrendlines] = useState(true);
  const showTrendlines = externalShowTrendlines ?? internalShowTrendlines;
  const setShowTrendlines = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(showTrendlines) : next;
      setInternalShowTrendlines(resolved);
      onShowTrendlinesChange?.(resolved);
    },
    [showTrendlines, onShowTrendlinesChange]
  );
  const [internalShowTrendStructure, setInternalShowTrendStructure] = useState(true);
  const showTrendStructure = externalShowTrendStructure ?? internalShowTrendStructure;
  const setShowTrendStructure = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(showTrendStructure) : next;
      setInternalShowTrendStructure(resolved);
      onShowTrendStructureChange?.(resolved);
    },
    [showTrendStructure, onShowTrendStructureChange]
  );
  const [showTrendProofDetails, setShowTrendProofDetails] = useState(true);
  const [showMacd, setShowMacd] = useState(defaultShowMacd);
  const [showFibonacci, setShowFibonacci] = useState(defaultShowFibonacci);
  const [showEntryTpMarkers, setShowEntryTpMarkers] = useState(true);

  const [hoveredTimeSec, setHoveredTimeSec] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  // Persistent TradingView Lightweight Charts series refs
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
  const ema9SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema21SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ma50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbBasisSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const vwapSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiOverlaySeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const trendHighSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const trendLowSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const volMaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdHistSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const macdLineSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdSignalSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const markersPluginRef = useRef<ReturnType<typeof createSeriesMarkers<Time>> | null>(null);
  const priceLinesRef = useRef<Array<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']>>>([]);

  // 60fps requestAnimationFrame smoothing refs for active forming candle / area close
  const displayedCloseRef = useRef<number | null>(null);
  const targetCloseRef = useRef<number | null>(null);
  const activeBarMetaRef = useRef<{
    timeSec: number;
    open: number;
    high: number;
    low: number;
  } | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const hasFitContentRef = useRef(false);
  const lastSeriesMetaRef = useRef<{
    len: number;
    firstTimeSec: number;
    lastTimeSec: number;
    chartStyle: 'candle' | 'area';
  } | null>(null);
  const lastMainTimeSecRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);
  const onCandlesLoadedRef = useRef(onCandlesLoaded);
  onCandlesLoadedRef.current = onCandlesLoaded;
  const onResolvedFibChangeRef = useRef(onResolvedFibChange);
  onResolvedFibChangeRef.current = onResolvedFibChange;
  const activePairKeyRef = useRef(`${pairAddress}::${symbol}`);
  activePairKeyRef.current = `${pairAddress}::${symbol}`;

  useEffect(() => {
    setShowFibonacci(defaultShowFibonacci);
  }, [pairAddress, symbol, defaultShowFibonacci]);

  const fetchCandles = useCallback(
    async (tf: OhlcvTimeframe, silent = false) => {
      if (!pairAddress) return;
      if (silent && inFlightRef.current) return;
      const reqPairKey = `${pairAddress}::${symbol}`;
      inFlightRef.current = true;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const chainParam = chainId ? `&chain=${encodeURIComponent(chainId)}` : '';
        const res = await fetch(
          `/api/solana/ohlcv/${encodeURIComponent(pairAddress)}?tf=${tf}${chainParam}`
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to load OHLCV candlesticks.');
        }
        const data = (await res.json()) as { candles: OhlcvCandle[] };
        if (activePairKeyRef.current !== reqPairKey) return;
        const loaded = data.candles ?? [];
        setRawCandles((prev) => mergeStableRawCandles(prev, loaded, tf));
        setLastTickAt(Date.now());
        setError(null);
      } catch (err) {
        if (!silent && activePairKeyRef.current === reqPairKey) {
          setError(err instanceof Error ? err.message : 'Failed to load candlesticks.');
        }
      } finally {
        inFlightRef.current = false;
        if (!silent && activePairKeyRef.current === reqPairKey) setLoading(false);
      }
    },
    [pairAddress, chainId, symbol]
  );

  const useRealtimeSse = shouldUseRealtimeSseStream();

  // Adaptive visibility awareness: slower cadence in static GitHub Pages mode to avoid GeckoTerminal 429 rate-limits
  const internalVisibility = useAdaptiveVisibilityPolling({
    enabled: externalIsTabVisible === undefined,
    activeIntervalMs: useRealtimeSse ? 1000 : 15_000,
    unfocusedIntervalMs: useRealtimeSse ? 1800 : 28_000,
    hiddenIntervalMs: useRealtimeSse ? 10_000 : 60_000,
    onResumeVisible: () => {
      void fetchCandles(timeframe, true);
    },
  });

  const effectiveTabVisible = externalIsTabVisible ?? internalVisibility.isTabVisible;

  // Sync live candles pushed from parent SSE stream without discarding settled historical bars
  useEffect(() => {
    if (
      externalCandles &&
      externalCandles.length > 0 &&
      (!externalCandlesTf || externalCandlesTf === timeframe)
    ) {
      setRawCandles((prev) => mergeStableRawCandles(prev, externalCandles, timeframe));
      setLastTickAt(Date.now());
      setLoading(false);
      setError(null);
    }
  }, [externalCandles, externalCandlesTf, timeframe]);

  // Notify parent post-commit whenever candles update (never inside setState updaters)
  useEffect(() => {
    if (rawCandles.length > 0) {
      onCandlesLoadedRef.current?.(rawCandles, timeframe);
    }
  }, [rawCandles, timeframe]);

  // Immediate resync when tab becomes visible again in SSE-connected or fallback mode
  const prevTabVisibleRef = useRef<boolean>(effectiveTabVisible);
  useEffect(() => {
    if (!prevTabVisibleRef.current && effectiveTabVisible) {
      void fetchCandles(timeframe, true);
    }
    prevTabVisibleRef.current = effectiveTabVisible;
  }, [effectiveTabVisible, fetchCandles, timeframe]);

  // Reset candles when pair/timeframe switches; adjust fallback polling dynamically by browser tab visibility
  useEffect(() => {
    hasFitContentRef.current = false;
    lastSeriesMetaRef.current = null;
    lastMainTimeSecRef.current = null;
    displayedCloseRef.current = null;
    targetCloseRef.current = null;
    activeBarMetaRef.current = null;
    setRawCandles([]);
    void fetchCandles(timeframe, false);
    if (streamConnected) return;
    const pollMs = useRealtimeSse
      ? effectiveTabVisible
        ? 1000
        : 10_000
      : effectiveTabVisible
      ? 15_000
      : 45_000;
    const interval = window.setInterval(() => {
      void fetchCandles(timeframe, true);
    }, pollMs);
    return () => window.clearInterval(interval);
  }, [fetchCandles, timeframe, streamConnected, effectiveTabVisible, useRealtimeSse]);

  // Real-time clock tick (250ms when visible, 2000ms throttled when tab is hidden)
  useEffect(() => {
    const tickMs = effectiveTabVisible ? 250 : 2000;
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [effectiveTabVisible]);

  // Cancel any active rAF interpolation loop on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  // Reflect sub-second spot price ticks even between OHLCV fetches
  useEffect(() => {
    if (currentPrice > 0) {
      setLastTickAt(Date.now());
    }
  }, [currentPrice]);

  const tfSec = TIMEFRAME_SECONDS[timeframe] ?? 60;
  const currentBucketSec = Math.floor(nowSec / tfSec) * tfSec;
  const candleRemainingSec = tfSec - (nowSec % tfSec);
  const candleCountdownLabel = formatCountdown(candleRemainingSec);

  const candles = useMemo(
    () => normalizeCandles(rawCandles, currentPrice, timeframe, recentTrades, currentBucketSec),
    [rawCandles, currentPrice, timeframe, recentTrades, currentBucketSec]
  );

  const indicators = useMemo(() => {
    const closes = candles.map((c) => c.close);
    const volumes = candles.map((c) => c.volume);
    return {
      ema9: calcEma(closes, 9),
      ema21: calcEma(closes, 21),
      ma50: calcSma(closes, 50),
      bb: calcBollingerBands(closes, 20, 2),
      vwap: calcVwap(candles),
      volMa20: calcSma(volumes, 20),
      rsi14: calcRsi(closes, 14),
      macd: calcMacd(closes),
    };
  }, [candles]);

  const shortTermTrendlines = useMemo(
    () => computeShortTermTrendlines(candles, 42),
    [candles]
  );

  const trendAnalysis = useMemo(
    () => analyzeCandleTrendStructure(candles, indicators, currentPrice),
    [candles, indicators, currentPrice]
  );

  const resolvedFibLevels = useMemo<ChartFibonacciOverlayLevels | null>(() => {
    if (
      fibonacciLevels &&
      fibonacciLevels.swingHigh > fibonacciLevels.swingLow &&
      fibonacciLevels.fib382 > 0
    ) {
      return fibonacciLevels;
    }
    const lookback = candles.slice(-80);
    if (lookback.length < 4) return null;
    let swingHigh = -Infinity;
    let swingLow = Infinity;
    for (const c of lookback) {
      if (c.high > swingHigh) swingHigh = c.high;
      if (c.low < swingLow) swingLow = c.low;
    }
    const range = swingHigh - swingLow;
    if (!Number.isFinite(range) || range <= 0) return null;
    return {
      swingHigh,
      swingLow,
      fib382: swingHigh - range * 0.382,
      fib500: swingHigh - range * 0.5,
      fib618: swingHigh - range * 0.618,
      fib786: swingHigh - range * 0.786,
    };
  }, [fibonacciLevels, candles]);

  useEffect(() => {
    onResolvedFibChangeRef.current?.(resolvedFibLevels);
  }, [resolvedFibLevels]);

  const totalChartHeight = useMemo(() => {
    let h = height;
    if (showVolume) h += 92;
    if (showRsi) h += 92;
    if (showMacd) h += 104;
    return h;
  }, [height, showVolume, showRsi, showMacd]);

  const candlesByTime = useMemo(() => {
    const map = new Map<number, number>();
    candles.forEach((c, idx) => map.set(c.timeSec, idx));
    return map;
  }, [candles]);

  const hasCandles = candles.length > 0;

  // Effect 1: TradingView Lightweight Charts structural creation (only rebuilds on structural layout/style changes)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !hasCandles) return;

    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
    }

    hasFitContentRef.current = false;
    lastSeriesMetaRef.current = null;
    lastMainTimeSecRef.current = null;
    priceLinesRef.current = [];

    const priceFormat = getPricePrecision(currentPrice);
    const chart = createChart(el, {
      width: el.clientWidth || 720,
      height: totalChartHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#131722' },
        textColor: '#B2B5BE',
        fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, monospace',
        fontSize: 11,
        attributionLogo: true,
        panes: {
          separatorColor: '#2A2E39',
          separatorHoverColor: '#363A45',
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: '#1E222D' },
        horzLines: { color: '#1E222D' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: '#758696',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#2A2E39',
        },
        horzLine: {
          color: '#758696',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#2A2E39',
        },
      },
      rightPriceScale: {
        borderColor: '#2A2E39',
        minimumWidth: 88,
        mode: useLogScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
        scaleMargins: { top: 0.1, bottom: 0.12 },
      },
      timeScale: {
        borderColor: '#2A2E39',
        timeVisible: true,
        secondsVisible: timeframe === '1m' || timeframe === '5m',
        rightOffset: 6,
      },
      localization: {
        priceFormatter: (p: number) => formatPrice(p),
      },
    });

    chartRef.current = chart;

    if (chartStyle === 'candle') {
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#26A69A',
        downColor: '#EF5350',
        borderUpColor: '#26A69A',
        borderDownColor: '#EF5350',
        wickUpColor: '#26A69A',
        wickDownColor: '#EF5350',
        priceFormat: {
          type: 'price',
          precision: priceFormat.precision,
          minMove: priceFormat.minMove,
        },
      });
      mainSeriesRef.current = candleSeries;
      markersPluginRef.current = createSeriesMarkers(candleSeries, []);
    } else {
      const areaSeries = chart.addSeries(AreaSeries, {
        lineColor: '#26A69A',
        topColor: 'rgba(38, 166, 154, 0.32)',
        bottomColor: 'rgba(38, 166, 154, 0.02)',
        lineWidth: 2,
        priceFormat: {
          type: 'price',
          precision: priceFormat.precision,
          minMove: priceFormat.minMove,
        },
      });
      mainSeriesRef.current = areaSeries;
      markersPluginRef.current = createSeriesMarkers(areaSeries, []);
    }

    if (showMa) {
      ema9SeriesRef.current = chart.addSeries(LineSeries, {
        color: '#2962FF',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      ema21SeriesRef.current = chart.addSeries(LineSeries, {
        color: '#FF9800',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      ma50SeriesRef.current = chart.addSeries(LineSeries, {
        color: '#AB47BC',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
    } else {
      ema9SeriesRef.current = null;
      ema21SeriesRef.current = null;
      ma50SeriesRef.current = null;
    }

    if (showBb) {
      bbUpperSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#26C6DA',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbBasisSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#26C6DA',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbLowerSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#26C6DA',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
    } else {
      bbUpperSeriesRef.current = null;
      bbBasisSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
    }

    if (showVwap) {
      vwapSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#FFD54F',
        lineWidth: 2,
        lineStyle: LineStyle.Dotted,
        priceLineVisible: false,
        lastValueVisible: false,
      });
    } else {
      vwapSeriesRef.current = null;
    }

    if (showRsiOverlay) {
      const rsiOverlaySeries = chart.addSeries(LineSeries, {
        color: '#C084FC',
        lineWidth: 2,
        priceScaleId: 'rsi-overlay',
        priceLineVisible: false,
        lastValueVisible: true,
        title: 'RSI(14)',
        priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
        autoscaleInfoProvider: () => ({
          priceRange: { minValue: 0, maxValue: 100 },
        }),
      });
      chart.priceScale('rsi-overlay').applyOptions({
        visible: false,
        scaleMargins: { top: 0.7, bottom: 0.04 },
      });
      rsiOverlaySeries.createPriceLine({
        price: 70,
        color: 'rgba(239, 68, 68, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: 'OB 70',
      });
      rsiOverlaySeries.createPriceLine({
        price: 30,
        color: 'rgba(16, 185, 129, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: 'OS 30',
      });
      rsiOverlaySeriesRef.current = rsiOverlaySeries;
    } else {
      rsiOverlaySeriesRef.current = null;
    }

    if (showTrendlines) {
      trendHighSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#FB7185',
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: true,
        title: 'TL High',
        priceFormat: {
          type: 'price',
          precision: priceFormat.precision,
          minMove: priceFormat.minMove,
        },
      });
      trendLowSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#34D399',
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: true,
        title: 'TL Low',
        priceFormat: {
          type: 'price',
          precision: priceFormat.precision,
          minMove: priceFormat.minMove,
        },
      });
    } else {
      trendHighSeriesRef.current = null;
      trendLowSeriesRef.current = null;
    }

    if (showVolume) {
      const volumePane = chart.addPane();
      volumePane.setHeight(92);
      volumeSeriesRef.current = volumePane.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceLineVisible: false,
      });
      volMaSeriesRef.current = volumePane.addSeries(LineSeries, {
        color: '#FF9800',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        priceFormat: { type: 'volume' },
      });
    } else {
      volumeSeriesRef.current = null;
      volMaSeriesRef.current = null;
    }

    if (showRsi) {
      const rsiPane = chart.addPane();
      rsiPane.setHeight(92);
      const rsiSeries = rsiPane.addSeries(LineSeries, {
        color: '#B388FF',
        lineWidth: 2,
        priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
        autoscaleInfoProvider: () => ({
          priceRange: { minValue: 0, maxValue: 100 },
        }),
      });
      rsiSeries.createPriceLine({
        price: 70,
        color: '#EF5350',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '70',
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: '#26A69A',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '30',
      });
      rsiSeriesRef.current = rsiSeries;
    } else {
      rsiSeriesRef.current = null;
    }

    if (showMacd) {
      const macdPane = chart.addPane();
      macdPane.setHeight(104);
      macdHistSeriesRef.current = macdPane.addSeries(HistogramSeries, {
        priceLineVisible: false,
        lastValueVisible: false,
        priceFormat: { type: 'price', precision: 6, minMove: 0.000001 },
      });
      macdLineSeriesRef.current = macdPane.addSeries(LineSeries, {
        color: '#2962FF',
        lineWidth: 2,
        priceLineVisible: false,
        priceFormat: { type: 'price', precision: 6, minMove: 0.000001 },
      });
      macdSignalSeriesRef.current = macdPane.addSeries(LineSeries, {
        color: '#FF6D00',
        lineWidth: 1,
        priceLineVisible: false,
        priceFormat: { type: 'price', precision: 6, minMove: 0.000001 },
      });
    } else {
      macdHistSeriesRef.current = null;
      macdLineSeriesRef.current = null;
      macdSignalSeriesRef.current = null;
    }

    const handleCrosshairMove = (param: MouseEventParams<Time>) => {
      if (typeof param.time === 'number') {
        setHoveredTimeSec(param.time);
      } else {
        setHoveredTimeSec(null);
      }
    };
    chart.subscribeCrosshairMove(handleCrosshairMove);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextWidth = Math.floor(entry.contentRect.width);
        if (nextWidth > 0) {
          chart.applyOptions({ width: nextWidth });
        }
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      ema9SeriesRef.current = null;
      ema21SeriesRef.current = null;
      ma50SeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbBasisSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      vwapSeriesRef.current = null;
      rsiOverlaySeriesRef.current = null;
      trendHighSeriesRef.current = null;
      trendLowSeriesRef.current = null;
      volumeSeriesRef.current = null;
      volMaSeriesRef.current = null;
      rsiSeriesRef.current = null;
      macdHistSeriesRef.current = null;
      macdLineSeriesRef.current = null;
      macdSignalSeriesRef.current = null;
      markersPluginRef.current = null;
      priceLinesRef.current = [];
    };
    // Intentionally omit currentPrice / candles so live price ticks update smoothly without recreating chart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hasCandles,
    pairAddress,
    timeframe,
    chartStyle,
    useLogScale,
    showVolume,
    showMa,
    showBb,
    showVwap,
    showRsi,
    showRsiOverlay,
    showTrendlines,
    showMacd,
    totalChartHeight,
  ]);

  // Effect 2: 60fps requestAnimationFrame live candle/area interpolation, markers & price lines
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries || candles.length === 0) return;

    const pf = getPricePrecision(currentPrice || candles[candles.length - 1].close);
    mainSeries.applyOptions({
      priceFormat: {
        type: 'price',
        precision: pf.precision,
        minMove: pf.minMove,
      },
    });

    const pushMainPoint = (
      bar: { timeSec: number; open: number; high: number; low: number; close: number }
    ) => {
      if (
        lastMainTimeSecRef.current !== null &&
        bar.timeSec < lastMainTimeSecRef.current
      ) {
        return;
      }
      if (chartStyle === 'candle') {
        (mainSeries as ISeriesApi<'Candlestick'>).update({
          time: bar.timeSec as Time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        });
      } else {
        (mainSeries as ISeriesApi<'Area'>).update({
          time: bar.timeSec as Time,
          value: bar.close,
        });
      }
      lastMainTimeSecRef.current = bar.timeSec;
    };

    const lastIdx = candles.length - 1;
    const lastBar = candles[lastIdx];
    const firstTimeSec = candles[0].timeSec;
    const prevMeta = lastSeriesMetaRef.current;

    const isIncrementalTick =
      prevMeta !== null &&
      prevMeta.chartStyle === chartStyle &&
      prevMeta.firstTimeSec === firstTimeSec &&
      prevMeta.len === candles.length &&
      lastBar.timeSec === prevMeta.lastTimeSec &&
      (lastMainTimeSecRef.current === null || lastBar.timeSec >= lastMainTimeSecRef.current);

    const isSingleBarRollover =
      prevMeta !== null &&
      prevMeta.chartStyle === chartStyle &&
      lastIdx >= 1 &&
      candles[lastIdx - 1].timeSec === prevMeta.lastTimeSec &&
      lastBar.timeSec > prevMeta.lastTimeSec &&
      ((prevMeta.firstTimeSec === firstTimeSec && prevMeta.len + 1 === candles.length) ||
        (prevMeta.len === candles.length && firstTimeSec > prevMeta.firstTimeSec)) &&
      (lastMainTimeSecRef.current === null ||
        candles[lastIdx - 1].timeSec >= lastMainTimeSecRef.current);

    if (isIncrementalTick || isSingleBarRollover) {
      lastSeriesMetaRef.current = {
        len: candles.length,
        firstTimeSec,
        lastTimeSec: lastBar.timeSec,
        chartStyle,
      };

      if (isSingleBarRollover) {
        const prevBar = candles[lastIdx - 1];
        pushMainPoint(prevBar);
        displayedCloseRef.current = lastBar.open;
      }

      activeBarMetaRef.current = {
        timeSec: lastBar.timeSec,
        open: lastBar.open,
        high: lastBar.high,
        low: lastBar.low,
      };
      targetCloseRef.current = lastBar.close;

      if (displayedCloseRef.current === null || !Number.isFinite(displayedCloseRef.current)) {
        displayedCloseRef.current = lastBar.close;
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (!effectiveTabVisible || prefersReducedMotion) {
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        displayedCloseRef.current = lastBar.close;
        pushMainPoint(lastBar);
      } else {
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        let prevTs = performance.now();
        const step = (nowTs: number) => {
          const series = mainSeriesRef.current;
          const barMeta = activeBarMetaRef.current;
          const target = targetCloseRef.current;
          const currentDisplayed = displayedCloseRef.current;
          if (
            !series ||
            !barMeta ||
            target === null ||
            currentDisplayed === null ||
            (lastMainTimeSecRef.current !== null &&
              barMeta.timeSec < lastMainTimeSecRef.current)
          ) {
            rafIdRef.current = null;
            return;
          }
          const dt = Math.min(48, Math.max(8, nowTs - prevTs));
          prevTs = nowTs;
          const diff = target - currentDisplayed;
          const epsilon = Math.max(target * 1e-6, 1e-12);
          if (Math.abs(diff) <= epsilon) {
            displayedCloseRef.current = target;
            pushMainPoint({
              timeSec: barMeta.timeSec,
              open: barMeta.open,
              high: Math.max(barMeta.high, target),
              low: Math.min(barMeta.low, target),
              close: target,
            });
            rafIdRef.current = null;
            return;
          }
          const alpha = 1 - Math.exp(-dt / 95);
          const nextClose = currentDisplayed + diff * alpha;
          displayedCloseRef.current = nextClose;
          pushMainPoint({
            timeSec: barMeta.timeSec,
            open: barMeta.open,
            high: Math.max(barMeta.high, nextClose),
            low: Math.min(barMeta.low, nextClose),
            close: nextClose,
          });
          rafIdRef.current = requestAnimationFrame(step);
        };
        rafIdRef.current = requestAnimationFrame(step);
      }

      const updateIdxList = isSingleBarRollover ? [lastIdx - 1, lastIdx] : [lastIdx];
      for (const uIdx of updateIdxList) {
        const uTime = candles[uIdx].timeSec as Time;
        const uBar = candles[uIdx];

        if (showMa) {
          if (indicators.ema9[uIdx] !== null) {
            ema9SeriesRef.current?.update({
              time: uTime,
              value: indicators.ema9[uIdx] as number,
            });
          }
          if (indicators.ema21[uIdx] !== null) {
            ema21SeriesRef.current?.update({
              time: uTime,
              value: indicators.ema21[uIdx] as number,
            });
          }
          if (indicators.ma50[uIdx] !== null) {
            ma50SeriesRef.current?.update({
              time: uTime,
              value: indicators.ma50[uIdx] as number,
            });
          }
        }

        if (showBb) {
          if (indicators.bb.upper[uIdx] !== null) {
            bbUpperSeriesRef.current?.update({
              time: uTime,
              value: indicators.bb.upper[uIdx] as number,
            });
          }
          if (indicators.bb.basis[uIdx] !== null) {
            bbBasisSeriesRef.current?.update({
              time: uTime,
              value: indicators.bb.basis[uIdx] as number,
            });
          }
          if (indicators.bb.lower[uIdx] !== null) {
            bbLowerSeriesRef.current?.update({
              time: uTime,
              value: indicators.bb.lower[uIdx] as number,
            });
          }
        }

        if (showVwap && indicators.vwap[uIdx] !== null) {
          vwapSeriesRef.current?.update({
            time: uTime,
            value: indicators.vwap[uIdx] as number,
          });
        }

        if (showVolume) {
          volumeSeriesRef.current?.update({
            time: uTime,
            value: uBar.volume,
            color:
              uBar.close >= uBar.open
                ? 'rgba(38, 166, 154, 0.78)'
                : 'rgba(239, 83, 80, 0.78)',
          });
          if (indicators.volMa20[uIdx] !== null) {
            volMaSeriesRef.current?.update({
              time: uTime,
              value: indicators.volMa20[uIdx] as number,
            });
          }
        }

        if (showRsi && indicators.rsi14[uIdx] !== null) {
          rsiSeriesRef.current?.update({
            time: uTime,
            value: indicators.rsi14[uIdx] as number,
          });
        }

        if (showRsiOverlay && indicators.rsi14[uIdx] !== null) {
          rsiOverlaySeriesRef.current?.update({
            time: uTime,
            value: indicators.rsi14[uIdx] as number,
          });
        }

        if (showMacd) {
          const histVal = indicators.macd.histogram[uIdx];
          if (histVal !== null) {
            macdHistSeriesRef.current?.update({
              time: uTime,
              value: histVal,
              color: histVal >= 0 ? 'rgba(38, 166, 154, 0.65)' : 'rgba(239, 83, 80, 0.65)',
            });
          }
          const mVal = indicators.macd.macdLine[uIdx];
          if (mVal !== null) {
            macdLineSeriesRef.current?.update({
              time: uTime,
              value: mVal,
            });
          }
          const sVal = indicators.macd.signalLine[uIdx];
          if (sVal !== null) {
            macdSignalSeriesRef.current?.update({
              time: uTime,
              value: sVal,
            });
          }
        }
      }

      if (showTrendlines) {
        trendHighSeriesRef.current?.setData(
          (shortTermTrendlines.resistance?.points ?? []).map((pt) => ({
            time: pt.time as Time,
            value: pt.value,
          }))
        );
        trendLowSeriesRef.current?.setData(
          (shortTermTrendlines.support?.points ?? []).map((pt) => ({
            time: pt.time as Time,
            value: pt.value,
          }))
        );
      }
    } else {
      lastSeriesMetaRef.current = {
        len: candles.length,
        firstTimeSec,
        lastTimeSec: lastBar.timeSec,
        chartStyle,
      };
      lastMainTimeSecRef.current = lastBar.timeSec;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      displayedCloseRef.current = lastBar.close;
      targetCloseRef.current = lastBar.close;
      activeBarMetaRef.current = {
        timeSec: lastBar.timeSec,
        open: lastBar.open,
        high: lastBar.high,
        low: lastBar.low,
      };

      if (chartStyle === 'candle') {
        (mainSeries as ISeriesApi<'Candlestick'>).setData(
          candles.map((c) => ({
            time: c.timeSec as Time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
      } else {
        (mainSeries as ISeriesApi<'Area'>).setData(
          candles.map((c) => ({
            time: c.timeSec as Time,
            value: c.close,
          }))
        );
      }

      if (showMa) {
        ema9SeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.ema9[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.ema9[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
        ema21SeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.ema21[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.ema21[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
        ma50SeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.ma50[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.ma50[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
      }

      if (showBb) {
        bbUpperSeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.bb.upper[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.bb.upper[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
        bbBasisSeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.bb.basis[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.bb.basis[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
        bbLowerSeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.bb.lower[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.bb.lower[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
      }

      if (showVwap) {
        vwapSeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.vwap[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.vwap[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
      }

      if (showVolume) {
        volumeSeriesRef.current?.setData(
          candles.map((c) => ({
            time: c.timeSec as Time,
            value: c.volume,
            color:
              c.close >= c.open ? 'rgba(38, 166, 154, 0.78)' : 'rgba(239, 83, 80, 0.78)',
          }))
        );
        volMaSeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.volMa20[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.volMa20[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
      }

      if (showRsi) {
        rsiSeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.rsi14[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.rsi14[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
      }

      if (showRsiOverlay) {
        rsiOverlaySeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.rsi14[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.rsi14[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
      }

      if (showTrendlines) {
        trendHighSeriesRef.current?.setData(
          (shortTermTrendlines.resistance?.points ?? []).map((pt) => ({
            time: pt.time as Time,
            value: pt.value,
          }))
        );
        trendLowSeriesRef.current?.setData(
          (shortTermTrendlines.support?.points ?? []).map((pt) => ({
            time: pt.time as Time,
            value: pt.value,
          }))
        );
      }

      if (showMacd) {
        macdHistSeriesRef.current?.setData(
          candles
            .map((c, idx) => {
              const val = indicators.macd.histogram[idx];
              if (val === null) return null;
              return {
                time: c.timeSec as Time,
                value: val,
                color: val >= 0 ? 'rgba(38, 166, 154, 0.65)' : 'rgba(239, 83, 80, 0.65)',
              };
            })
            .filter((x): x is { time: Time; value: number; color: string } => x !== null)
        );
        macdLineSeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.macd.macdLine[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.macd.macdLine[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
        macdSignalSeriesRef.current?.setData(
          candles
            .map((c, idx) =>
              indicators.macd.signalLine[idx] !== null
                ? { time: c.timeSec as Time, value: indicators.macd.signalLine[idx] as number }
                : null
            )
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
      }

      if (!hasFitContentRef.current) {
        chart.timeScale().fitContent();
        hasFitContentRef.current = true;
      }
    }

    // Reconcile horizontal price lines without destroying chart zoom/scroll
    for (const oldLine of priceLinesRef.current) {
      try {
        mainSeries.removePriceLine(oldLine);
      } catch {
        // Ignore stale price line
      }
    }
    priceLinesRef.current = [];

    const addPriceLine = (opts: Parameters<ISeriesApi<'Candlestick'>['createPriceLine']>[0]) => {
      if (!Number.isFinite(opts.price) || opts.price <= 0) return;
      priceLinesRef.current.push(mainSeries.createPriceLine(opts));
    };

    if (target50Price && target50Price > 0) {
      addPriceLine({
        price: target50Price,
        color: '#22C55E',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '+50%',
      });
    }
    if (target2xPrice && target2xPrice > 0) {
      addPriceLine({
        price: target2xPrice,
        color: '#38BDF8',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '2x',
      });
    }
    if (customAbovePrice && customAbovePrice > 0) {
      addPriceLine({
        price: customAbovePrice,
        color: '#A855F7',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Alert ▲',
      });
    }
    if (customBelowPrice && customBelowPrice > 0) {
      addPriceLine({
        price: customBelowPrice,
        color: '#F43F5E',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Alert ▼',
      });
    }

    if (pivotLevels) {
      const pivotLines: Array<{
        price: number;
        color: string;
        title: string;
        style: LineStyle;
      }> = [
        { price: pivotLevels.r3, color: '#DC2626', title: 'R3', style: LineStyle.Dotted },
        { price: pivotLevels.r2, color: '#EF4444', title: 'R2', style: LineStyle.Dashed },
        { price: pivotLevels.r1, color: '#FB7185', title: 'R1', style: LineStyle.Dashed },
        { price: pivotLevels.p, color: '#FACC15', title: 'PP', style: LineStyle.Solid },
        { price: pivotLevels.s1, color: '#34D399', title: 'S1', style: LineStyle.Dashed },
        { price: pivotLevels.s2, color: '#10B981', title: 'S2', style: LineStyle.Dashed },
        { price: pivotLevels.s3, color: '#059669', title: 'S3', style: LineStyle.Dotted },
      ];
      for (const pl of pivotLines) {
        addPriceLine({
          price: pl.price,
          color: pl.color,
          lineWidth: 1,
          lineStyle: pl.style,
          axisLabelVisible: true,
          title: pl.title,
        });
      }
    }

    const computedAtrPct = smartLevels?.atrPct ?? calcAtr14Pct(candles);
    const derivedEntryRef =
      smartLevels?.entryRef && smartLevels.entryRef > 0
        ? smartLevels.entryRef
        : smartLevels
        ? (smartLevels.demandZoneLow + smartLevels.demandZoneHigh) / 2
        : (() => {
            const recent = candles.slice(-24);
            const minLow =
              recent.length > 0 ? Math.min(...recent.map((c) => c.low)) : currentPrice * 0.95;
            return Math.min(currentPrice, Math.max(minLow, currentPrice * 0.95));
          })();
    const derivedTp1Pct =
      smartLevels?.tp1Pct ?? Math.min(32, Math.max(25, computedAtrPct * 2.8));
    const derivedTp2Pct =
      smartLevels?.tp2Pct ?? Math.min(50, Math.max(derivedTp1Pct + 12, computedAtrPct * 4.6));
    const derivedTp1 =
      smartLevels?.tp1 && smartLevels.tp1 > 0
        ? smartLevels.tp1
        : derivedEntryRef * (1 + derivedTp1Pct / 100);
    const derivedTp2 =
      smartLevels?.tp2 && smartLevels.tp2 > 0
        ? smartLevels.tp2
        : derivedEntryRef * (1 + derivedTp2Pct / 100);

    if (smartLevels) {
      const smartLines: Array<{
        price: number;
        color: string;
        title: string;
        style: LineStyle;
        lineWidth?: 1 | 2;
      }> = [
        {
          price: derivedEntryRef,
          color: '#38BDF8',
          title: 'Entry ATR',
          style: LineStyle.Solid,
          lineWidth: 2,
        },
        {
          price: smartLevels.demandZoneHigh,
          color: '#38BDF8',
          title: 'Demand Hi',
          style: LineStyle.Dotted,
          lineWidth: 1,
        },
        {
          price: smartLevels.demandZoneLow,
          color: '#0EA5E9',
          title: 'Demand Lo',
          style: LineStyle.Dashed,
          lineWidth: 1,
        },
        {
          price: smartLevels.keySupportPrice,
          color: '#22D3EE',
          title: 'Support AI',
          style: LineStyle.Solid,
          lineWidth: 1,
        },
        {
          price: smartLevels.stopLoss,
          color: '#EF4444',
          title: 'SL (ATR)',
          style: LineStyle.Dashed,
          lineWidth: 2,
        },
        {
          price: smartLevels.tp1,
          color: '#10B981',
          title: `TP1 (+${derivedTp1Pct.toFixed(0)}%)`,
          style: LineStyle.Dashed,
          lineWidth: 1,
        },
        {
          price: smartLevels.tp2,
          color: '#22C55E',
          title: `TP2 (+${derivedTp2Pct.toFixed(0)}%)`,
          style: LineStyle.Dashed,
          lineWidth: 2,
        },
      ];
      for (const sl of smartLines) {
        addPriceLine({
          price: sl.price,
          color: sl.color,
          lineWidth: sl.lineWidth ?? 1,
          lineStyle: sl.style,
          axisLabelVisible: true,
          title: sl.title,
        });
      }
    }

    if (showFibonacci && resolvedFibLevels) {
      const fibOverlayLines: Array<{
        price: number;
        color: string;
        title: string;
        style: LineStyle;
        lineWidth: 1 | 2;
      }> = [
        {
          price: resolvedFibLevels.fib382,
          color: '#38BDF8',
          title: 'Fib 0.382',
          style: LineStyle.Dashed,
          lineWidth: 1,
        },
        {
          price: resolvedFibLevels.fib500,
          color: '#22D3EE',
          title: 'Fib 0.5',
          style: LineStyle.Dashed,
          lineWidth: 1,
        },
        {
          price: resolvedFibLevels.fib618,
          color: '#EAB308',
          title: 'Fib 0.618',
          style: LineStyle.Solid,
          lineWidth: 2,
        },
        {
          price: resolvedFibLevels.fib786,
          color: '#F97316',
          title: 'Fib 0.786',
          style: LineStyle.Dashed,
          lineWidth: 2,
        },
      ];
      for (const fl of fibOverlayLines) {
        addPriceLine({
          price: fl.price,
          color: fl.color,
          lineWidth: fl.lineWidth,
          lineStyle: fl.style,
          axisLabelVisible: true,
          title: fl.title,
        });
      }
    }

    if (showTrendStructure && trendAnalysis) {
      if (trendAnalysis.invalidationPrice && trendAnalysis.invalidationPrice > 0) {
        addPriceLine({
          price: trendAnalysis.invalidationPrice,
          color: trendAnalysis.verdict === 'BULLISH' ? '#F59E0B' : '#FB7185',
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: trendAnalysis.invalidationLabel,
        });
      }
      if (
        trendAnalysis.continuationPrice &&
        trendAnalysis.continuationPrice > 0 &&
        trendAnalysis.continuationPrice !== trendAnalysis.invalidationPrice
      ) {
        addPriceLine({
          price: trendAnalysis.continuationPrice,
          color: trendAnalysis.verdict === 'BULLISH' ? '#2DE2B1' : '#EF4444',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: trendAnalysis.continuationLabel,
        });
      }
    }

    // Update series markers: ATR Entry/TP + Market Structure (HH/HL/LH/LL/BOS/CHoCH) + Real-time Whale Swaps
    if (markersPluginRef.current) {
      const markers: SeriesMarker<Time>[] = [];

      if (showTrendStructure && trendAnalysis && candles.length >= 6) {
        // Plot recent alternating structural pivots (HH / HL / LH / LL) directly on the candles
        for (const sp of trendAnalysis.swingPoints.slice(-8)) {
          const isBullPivot = sp.label === 'HH' || sp.label === 'HL';
          markers.push({
            time: sp.timeSec as Time,
            position: sp.kind === 'high' ? 'aboveBar' : 'belowBar',
            color: isBullPivot ? '#34D399' : '#F87171',
            shape: 'circle',
            text: sp.label,
          });
        }

        // Plot exact BOS & CHoCH breakout/breakdown candles as structural proof
        for (const ev of trendAnalysis.structureEvents.slice(-4)) {
          const isBullEv = ev.type === 'BOS_BULL' || ev.type === 'CHOCH_BULL';
          const isChoch = ev.type === 'CHOCH_BULL' || ev.type === 'CHOCH_BEAR';
          markers.push({
            time: ev.timeSec as Time,
            position: isBullEv ? 'belowBar' : 'aboveBar',
            color: isChoch
              ? isBullEv
                ? '#10B981'
                : '#F43F5E'
              : isBullEv
              ? '#2DE2B1'
              : '#FB7185',
            shape: isBullEv ? 'arrowUp' : 'arrowDown',
            text:
              ev.type === 'CHOCH_BULL'
                ? 'CHoCH ▲ SHIFT BULLISH'
                : ev.type === 'CHOCH_BEAR'
                ? 'CHoCH ▼ SHIFT BEARISH'
                : ev.type === 'BOS_BULL'
                ? 'BOS ▲'
                : 'BOS ▼',
          });
        }

        if (trendAnalysis.phase === 'PULLBACK_CORRECTION') {
          const latestBar = candles[candles.length - 1];
          markers.push({
            time: latestBar.timeSec as Time,
            position: trendAnalysis.verdict === 'BULLISH' ? 'belowBar' : 'aboveBar',
            color: '#F59E0B',
            shape: 'square',
            text:
              trendAnalysis.verdict === 'BULLISH'
                ? 'CORRECTION (STILL BULLISH)'
                : 'BOUNCE (STILL BEARISH)',
          });
        }
      }

      if (showEntryTpMarkers && candles.length >= 2) {
        const demandLow = smartLevels?.demandZoneLow ?? derivedEntryRef * 0.98;
        const demandHigh = smartLevels?.demandZoneHigh ?? derivedEntryRef * 1.015;
        const lookbackStart = Math.max(0, candles.length - 36);

        let entryIdx = -1;
        let bestEntryScore = -Infinity;
        for (let i = lookbackStart; i < candles.length; i++) {
          const c = candles[i];
          const touchesDemand = c.low <= demandHigh * 1.012 && c.high >= demandLow * 0.98;
          if (!touchesDemand) continue;
          const isBullishBounce = c.close >= c.open;
          const proximityToRef =
            derivedEntryRef > 0
              ? Math.max(0, 1 - Math.abs(c.low - derivedEntryRef) / derivedEntryRef)
              : 0;
          const recencyBonus = (i - lookbackStart) / Math.max(1, candles.length - lookbackStart);
          const score = (isBullishBounce ? 2.5 : 0.8) + proximityToRef * 2 + recencyBonus;
          if (score > bestEntryScore) {
            bestEntryScore = score;
            entryIdx = i;
          }
        }

        if (entryIdx < 0) {
          let lowestIdx = lookbackStart;
          for (let i = lookbackStart + 1; i < candles.length; i++) {
            if (candles[i].low < candles[lowestIdx].low) lowestIdx = i;
          }
          entryIdx = smartLevels?.isNearDemand ? candles.length - 1 : lowestIdx;
        }

        const entryCandle = candles[entryIdx];
        markers.push({
          time: entryCandle.timeSec as Time,
          position: 'belowBar',
          color: '#38BDF8',
          shape: 'arrowUp',
          text: `ENTRY ${formatPrice(derivedEntryRef)}`,
        });

        let tpHitIdx = -1;
        for (let i = entryIdx + 1; i < candles.length; i++) {
          if (candles[i].high >= derivedTp1) {
            tpHitIdx = i;
            break;
          }
        }

        const latestIdx = candles.length - 1;
        if (tpHitIdx >= 0) {
          const hitCandle = candles[tpHitIdx];
          const hitTp2 = hitCandle.high >= derivedTp2;
          markers.push({
            time: hitCandle.timeSec as Time,
            position: 'aboveBar',
            color: '#10B981',
            shape: 'arrowDown',
            text: hitTp2
              ? `TP2 +${derivedTp2Pct.toFixed(0)}%`
              : `TP1 +${derivedTp1Pct.toFixed(0)}%`,
          });
        }

        if (tpHitIdx !== latestIdx) {
          markers.push({
            time: candles[latestIdx].timeSec as Time,
            position: 'aboveBar',
            color: '#22C55E',
            shape: 'arrowDown',
            text: `TP ATR +${derivedTp1Pct.toFixed(0)}%..+${derivedTp2Pct.toFixed(0)}%`,
          });
        }
      }

      // Plot real-time suspected Whale Trade markers directly on closest matching candle bar
      const whaleTrades = recentTrades.filter((t) => t.isWhale).slice(0, 6);
      const plottedWhaleBars = new Set<string>();
      for (const wt of whaleTrades) {
        const txSec = Math.floor(new Date(wt.timestamp).getTime() / 1000);
        if (!Number.isFinite(txSec) || txSec <= 0) continue;
        let closestBar = candles[candles.length - 1];
        let bestDiff = Infinity;
        for (let i = Math.max(0, candles.length - 40); i < candles.length; i++) {
          const d = Math.abs(candles[i].timeSec - txSec);
          if (d < bestDiff) {
            bestDiff = d;
            closestBar = candles[i];
          }
        }
        const barKey = `${closestBar.timeSec}:${wt.kind}`;
        if (plottedWhaleBars.has(barKey)) continue;
        plottedWhaleBars.add(barKey);
        markers.push({
          time: closestBar.timeSec as Time,
          position: wt.kind === 'buy' ? 'belowBar' : 'aboveBar',
          color: wt.kind === 'buy' ? '#22D3EE' : '#F59E0B',
          shape: 'circle',
          text: `WHALE ${wt.kind === 'buy' ? 'BUY' : 'SELL'} ${formatCompactUsd(wt.usdValue)}`,
        });
      }

      markers.sort((a, b) => Number(a.time) - Number(b.time));
      markersPluginRef.current.setMarkers(markers);
    }
  }, [
    candles,
    indicators,
    chartStyle,
    showVolume,
    showMa,
    showBb,
    showVwap,
    showRsi,
    showRsiOverlay,
    showTrendlines,
    shortTermTrendlines,
    showTrendStructure,
    trendAnalysis,
    showMacd,
    showFibonacci,
    showEntryTpMarkers,
    resolvedFibLevels,
    smartLevels,
    pivotLevels,
    target50Price,
    target2xPrice,
    customAbovePrice,
    customBelowPrice,
    currentPrice,
    recentTrades,
    effectiveTabVisible,
  ]);

  const activeIndex = useMemo(() => {
    if (candles.length === 0) return -1;
    if (hoveredTimeSec !== null) {
      const found = candlesByTime.get(hoveredTimeSec);
      if (found !== undefined) return found;
    }
    return candles.length - 1;
  }, [candles.length, hoveredTimeSec, candlesByTime]);

  const activeCandle = activeIndex >= 0 ? candles[activeIndex] : null;
  const activeEma9 = activeIndex >= 0 ? indicators.ema9[activeIndex] : null;
  const activeEma21 = activeIndex >= 0 ? indicators.ema21[activeIndex] : null;
  const activeMa50 = activeIndex >= 0 ? indicators.ma50[activeIndex] : null;
  const activeBbUpper = activeIndex >= 0 ? indicators.bb.upper[activeIndex] : null;
  const activeBbLower = activeIndex >= 0 ? indicators.bb.lower[activeIndex] : null;
  const activeVwap = activeIndex >= 0 ? indicators.vwap[activeIndex] : null;
  const activeVolMa20 = activeIndex >= 0 ? indicators.volMa20[activeIndex] : null;
  const activeRsi = activeIndex >= 0 ? indicators.rsi14[activeIndex] : null;
  const activeMacd = activeIndex >= 0 ? indicators.macd.macdLine[activeIndex] : null;
  const activeSignal = activeIndex >= 0 ? indicators.macd.signalLine[activeIndex] : null;
  const isVolumeSpike =
    activeCandle !== null &&
    activeVolMa20 !== null &&
    activeVolMa20 > 0 &&
    activeCandle.volume >= activeVolMa20 * 1.5;

  const liveCandleDeltaPct =
    activeCandle && activeCandle.open > 0
      ? ((activeCandle.close - activeCandle.open) / activeCandle.open) * 100
      : 0;

  return (
    <div className="rounded-xl border border-slate-800 bg-[#131722] p-3.5 sm:p-4 space-y-3 min-w-0 overflow-hidden">
      {/* Top TradingView Toolbar: Basis, Timeframes, Style, Scale & Technical Indicator Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0 w-full">
          <span className="font-mono text-[11px] font-semibold text-sky-300 max-w-full truncate">
            TradingView Chart · {symbol}/USD{name ? ` (${name})` : ''}
          </span>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#2A2E39] bg-[#0B0E17] p-0.5 max-w-full">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => setTimeframe(tf.id)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf.id
                    ? 'bg-[#2962FF]/25 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {/* Chart Style Switcher (TradingView Candle vs Area) */}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#2A2E39] bg-[#0B0E17] p-0.5">
            <button
              type="button"
              onClick={() => setChartStyle('candle')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartStyle === 'candle'
                  ? 'bg-[#2A2E39] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart2 className="h-3 w-3" />
              Candle
            </button>
            <button
              type="button"
              onClick={() => setChartStyle('area')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartStyle === 'area'
                  ? 'bg-[#2A2E39] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <TrendingUp className="h-3 w-3" />
              Area
            </button>
          </div>

          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300 tabular-nums">
            <span className="relative flex h-2 w-2">
              <span
                className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  effectiveTabVisible ? 'animate-ping bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${
                  effectiveTabVisible ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </span>
            {streamConnected ? 'SSE REAL-TIME' : effectiveTabVisible ? 'LIVE STREAM' : 'BACKGROUND SYNC'} ·{' '}
            {timeframe} · Close{' '}
            <strong className="rounded bg-[#1E222D] px-1.5 py-0.5 text-cyan-200">
              {candleCountdownLabel}
            </strong>{' '}
            · <strong className="text-slate-100">{formatPrice(currentPrice)}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowVolume((v) => !v)}
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showVolume
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            Vol
          </button>
          <button
            type="button"
            onClick={() => setShowMa((v) => !v)}
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showMa
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            EMA
          </button>
          <button
            type="button"
            onClick={() => setShowBb((v) => !v)}
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showBb
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            BB (20,2)
          </button>
          <button
            type="button"
            onClick={() => setShowVwap((v) => !v)}
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showVwap
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            VWAP
          </button>
          <button
            type="button"
            onClick={() => setShowRsi((v) => !v)}
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showRsi
                ? 'border-purple-500/40 bg-purple-500/15 text-purple-300'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            RSI (14)
          </button>
          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showRsiOverlay
                ? 'border-purple-400/55 bg-purple-500/20 text-purple-200'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            <input
              type="checkbox"
              checked={showRsiOverlay}
              onChange={(e) => setShowRsiOverlay(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-purple-400"
            />
            <span>Overlay RSI</span>
          </label>
          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showTrendlines
                ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            <input
              type="checkbox"
              checked={showTrendlines}
              onChange={(e) => setShowTrendlines(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-emerald-400"
            />
            <span>Auto Trendline</span>
          </label>
          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showTrendStructure
                ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-200'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            <input
              type="checkbox"
              checked={showTrendStructure}
              onChange={(e) => setShowTrendStructure(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-cyan-400"
            />
            <span>Structure BOS/CHoCH</span>
          </label>
          <button
            type="button"
            onClick={() => setShowMacd((v) => !v)}
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showMacd
                ? 'border-blue-500/40 bg-blue-500/15 text-blue-300'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            MACD
          </button>
          <button
            type="button"
            onClick={() => setShowFibonacci((v) => !v)}
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showFibonacci
                ? 'border-yellow-500/45 bg-yellow-500/15 text-yellow-300'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            Fib 0.382–0.786
          </button>
          <button
            type="button"
            onClick={() => setShowEntryTpMarkers((v) => !v)}
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              showEntryTpMarkers
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            Entry/TP &amp; Whale
          </button>
          <button
            type="button"
            onClick={() => setUseLogScale((v) => !v)}
            title="Toggle TradingView logarithmic scale"
            className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              useLogScale
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-[#2A2E39] bg-[#0B0E17] text-slate-400 hover:text-slate-200'
            }`}
          >
            Log
          </button>
          <button
            type="button"
            onClick={() => chartRef.current?.timeScale().fitContent()}
            title="Auto-fit TradingView time scale"
            className="inline-flex items-center gap-1 rounded border border-[#2A2E39] bg-[#0B0E17] px-2 py-1 font-mono text-[11px] text-slate-300 hover:text-white whitespace-nowrap shrink-0"
          >
            <Maximize2 className="h-3 w-3" />
            Fit
          </button>
          <button
            type="button"
            onClick={() => void fetchCandles(timeframe, false)}
            disabled={loading}
            aria-label="Refresh TradingView candlestick chart"
            className="inline-flex items-center gap-1 rounded border border-[#2A2E39] bg-[#0B0E17] px-2 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Live TradingView OHLCV + Indicator Legend Strip */}
      {activeCandle && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[#2A2E39] pb-2 font-mono text-[11px] tabular-nums text-slate-400">
          <span>
            O <strong className="text-slate-200">{formatPrice(activeCandle.open)}</strong>
          </span>
          <span>
            H <strong className="text-[#26A69A]">{formatPrice(activeCandle.high)}</strong>
          </span>
          <span>
            L <strong className="text-[#EF5350]">{formatPrice(activeCandle.low)}</strong>
          </span>
          <span>
            C <strong className="text-slate-100">{formatPrice(activeCandle.close)}</strong>
          </span>
          <span className={liveCandleDeltaPct >= 0 ? 'text-[#26A69A]' : 'text-[#EF5350]'}>
            ({liveCandleDeltaPct >= 0 ? '+' : ''}
            {liveCandleDeltaPct.toFixed(2)}%)
          </span>
          <span>
            Vol{' '}
            <strong
              className={activeCandle.close >= activeCandle.open ? 'text-[#26A69A]' : 'text-[#EF5350]'}
            >
              {formatCompactUsd(activeCandle.volume)}
            </strong>
          </span>
          {showVolume && activeVolMa20 !== null && (
            <span className="text-amber-300">
              VolMA20: {formatCompactUsd(activeVolMa20)}
              {isVolumeSpike && (
                <strong className="ml-1.5 text-emerald-300">(Volume Spike Confirmed)</strong>
              )}
            </span>
          )}
          {showMa && (
            <>
              <span className="text-[#2962FF]">
                EMA9: {activeEma9 !== null ? formatPrice(activeEma9) : '--'}
              </span>
              <span className="text-[#FF9800]">
                EMA21: {activeEma21 !== null ? formatPrice(activeEma21) : '--'}
              </span>
              <span className="text-[#AB47BC]">
                MA50: {activeMa50 !== null ? formatPrice(activeMa50) : '--'}
              </span>
            </>
          )}
          {showBb && (
            <span className="text-[#26C6DA]">
              BB: {activeBbUpper !== null ? formatPrice(activeBbUpper) : '--'} /{' '}
              {activeBbLower !== null ? formatPrice(activeBbLower) : '--'}
            </span>
          )}
          {showVwap && (
            <span className="text-[#FFD54F]">
              VWAP: {activeVwap !== null ? formatPrice(activeVwap) : '--'}
            </span>
          )}
          {(showRsi || showRsiOverlay) && (
            <span
              className={
                activeRsi !== null && activeRsi > 70
                  ? 'text-[#EF5350]'
                  : activeRsi !== null && activeRsi < 30
                  ? 'text-[#26A69A]'
                  : 'text-purple-300'
              }
            >
              RSI(14){showRsiOverlay ? ' [Overlay]' : ''}:{' '}
              {activeRsi !== null ? activeRsi.toFixed(1) : '--'}
            </span>
          )}
          {showTrendlines && (shortTermTrendlines.resistance || shortTermTrendlines.support) && (
            <>
              {shortTermTrendlines.resistance && (
                <span className="text-rose-300">
                  TL High ({shortTermTrendlines.resistance.bias}):{' '}
                  {formatPrice(shortTermTrendlines.resistance.projectedLatestPrice)}
                </span>
              )}
              {shortTermTrendlines.support && (
                <span className="text-emerald-300">
                  TL Low ({shortTermTrendlines.support.bias}):{' '}
                  {formatPrice(shortTermTrendlines.support.projectedLatestPrice)}
                </span>
              )}
            </>
          )}
          {showMacd && (
            <>
              <span className="text-[#2962FF]">
                MACD: {activeMacd !== null ? activeMacd.toExponential(2) : '--'}
              </span>
              <span className="text-[#FF6D00]">
                Sig: {activeSignal !== null ? activeSignal.toExponential(2) : '--'}
              </span>
            </>
          )}
          {showFibonacci && resolvedFibLevels && (
            <span className="text-yellow-300">
              Fib: 0.382 ({formatPrice(resolvedFibLevels.fib382)}) · 0.5 ({formatPrice(resolvedFibLevels.fib500)}) · 0.618 ({formatPrice(resolvedFibLevels.fib618)}) · 0.786 ({formatPrice(resolvedFibLevels.fib786)})
            </span>
          )}
          <span className="ml-auto text-[10px] text-slate-500">
            Tick {new Date(lastTickAt).toLocaleTimeString('en-US')}
          </span>
        </div>
      )}

      {/* Decisive Market Structure Verdict & Anti-Bias Guard (Bullish vs Bearish + Correction vs Reversal) */}
      {showTrendStructure && trendAnalysis && (() => {
        const isBullish = trendAnalysis.verdict === 'BULLISH';
        const beginnerDirectionLabel = isBullish ? 'Uptrend (Bullish)' : 'Downtrend (Bearish)';
        const beginnerPhaseHint =
          trendAnalysis.phase === 'PULLBACK_CORRECTION'
            ? isBullish
              ? 'Temporary dip inside an uptrend — structure is still healthy.'
              : 'Temporary bounce inside a downtrend — trend is still bearish.'
            : trendAnalysis.phase === 'REVERSAL_CONFIRMED'
            ? isBullish
              ? 'Trend direction just shifted upward on a closed candle.'
              : 'Trend direction just shifted downward on a closed candle.'
            : trendAnalysis.phase === 'CRITICAL_TEST'
            ? 'Price is testing the key safety guard level — wait for candle close.'
            : isBullish
            ? 'Uptrend is moving cleanly above key support and moving averages.'
            : 'Downtrend remains active below resistance and moving averages.';

        return (
          <div
            className={`rounded-xl border px-4 py-3.5 space-y-3 ${
              isBullish
                ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
                : 'border-rose-500/35 bg-rose-500/[0.06]'
            }`}
          >
            {/* Top Verdict Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 font-display text-sm font-bold tracking-tight ${
                      isBullish ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {isBullish ? (
                      <TrendingUp className="h-4 w-4 shrink-0" />
                    ) : (
                      <TrendingDown className="h-4 w-4 shrink-0" />
                    )}
                    <span translate="no" className="notranslate">
                      {trendAnalysis.verdict}
                    </span>
                    <span className="font-sans text-xs font-medium text-slate-300">
                      · {beginnerDirectionLabel}
                    </span>
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span
                    className={`font-semibold ${
                      trendAnalysis.phase === 'PULLBACK_CORRECTION'
                        ? 'text-amber-300'
                        : trendAnalysis.phase === 'REVERSAL_CONFIRMED'
                        ? 'text-cyan-300'
                        : trendAnalysis.phase === 'CRITICAL_TEST'
                        ? 'text-orange-300'
                        : isBullish
                        ? 'text-emerald-200'
                        : 'text-rose-200'
                    }`}
                  >
                    {trendAnalysis.phaseLabel}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                    Confidence{' '}
                    <strong translate="no" className="notranslate text-slate-100">
                      {trendAnalysis.confidencePct}%
                    </strong>
                  </span>
                </div>
                <p className="text-xs text-slate-300">{beginnerPhaseHint}</p>
              </div>

              <button
                type="button"
                onClick={() => setShowTrendProofDetails((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0E17] px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200 transition-colors shrink-0"
              >
                <span>{showTrendProofDetails ? 'Hide 5 Checkpoints' : 'Explain 5 Checkpoints'}</span>
                {showTrendProofDetails ? (
                  <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>
            </div>

            {/* Key Guard & Target Levels (Beginner Scannable Strip) */}
            {(trendAnalysis.invalidationPrice !== null ||
              (trendAnalysis.continuationPrice !== null && trendAnalysis.continuationPrice > 0)) && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 border-t border-white/[0.08] pt-2.5">
                {trendAnalysis.invalidationPrice !== null && (
                  <div className="rounded-lg border border-white/[0.07] bg-[#0B0E17]/80 px-3 py-2 space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-amber-300">
                        Safety Guard ({trendAnalysis.invalidationLabel})
                      </span>
                      <span translate="no" className="notranslate font-mono font-bold text-slate-100 tabular-nums">
                        {formatPrice(trendAnalysis.invalidationPrice)}
                        {trendAnalysis.invalidationDistancePct !== null && (
                          <span className="ml-1.5 font-normal text-slate-400">
                            ({trendAnalysis.invalidationDistancePct >= 0 ? '+' : ''}
                            {trendAnalysis.invalidationDistancePct.toFixed(1)}%)
                          </span>
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Trend stays valid unless a candle closes past this safety level.
                    </p>
                  </div>
                )}

                {trendAnalysis.continuationPrice !== null && trendAnalysis.continuationPrice > 0 && (
                  <div className="rounded-lg border border-white/[0.07] bg-[#0B0E17]/80 px-3 py-2 space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-cyan-300">
                        Confirmation Level ({trendAnalysis.continuationLabel})
                      </span>
                      <span translate="no" className="notranslate font-mono font-bold text-slate-100 tabular-nums">
                        {formatPrice(trendAnalysis.continuationPrice)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Next key breakout or continuation level on this chart.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Plain-English Summary Directive */}
            <div className="border-t border-white/[0.08] pt-2 text-xs leading-relaxed text-slate-200">
              <span className="font-semibold text-slate-100">Summary: </span>
              {trendAnalysis.antiBiasDirective}
            </div>
          </div>
        );
      })()}

      {/* TradingView Chart Canvas Viewport */}
      {error && candles.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-center text-xs text-red-200">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void fetchCandles(timeframe, false)}
            className="inline-flex items-center gap-1.5 rounded border border-red-500/40 px-3 py-1 text-xs font-medium hover:bg-red-500/20"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Reload Chart</span>
          </button>
        </div>
      ) : loading && candles.length === 0 ? (
        <div
          style={{ height: totalChartHeight }}
          className="flex items-center justify-center rounded-lg border border-[#2A2E39] bg-[#131722] text-xs text-slate-400"
        >
          Loading TradingView chart &amp; real-time technical indicators...
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-lg border border-[#2A2E39]">
          <div ref={containerRef} style={{ width: '100%', height: totalChartHeight }} />
        </div>
      )}

      {/* Detailed On-Chart Proof Breakdown (Swing HH/HL/LH/LL, BOS/CHoCH, EMA, Volume, RSI/MACD, Fib) */}
      {showTrendStructure && trendAnalysis && showTrendProofDetails && (
        <div className="rounded-xl border border-[#2A2E39] bg-[#0B0E17] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
            <div>
              <h4 className="text-xs font-semibold text-slate-100">
                5 Technical Checkpoints Explained (
                <span translate="no" className="notranslate">
                  {symbol} · {timeframe}
                </span>
                )
              </h4>
              <p className="text-[11px] text-slate-400 mt-0.5">
                How the automatic engine verified this trend from closed candles:
              </p>
            </div>
            <span translate="no" className="notranslate font-mono text-[11px] text-slate-400 tabular-nums">
              {trendAnalysis.chartProofSummary}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {trendAnalysis.evidences.map((ev, idx) => {
              const topicLabel =
                ev.id === 'structure'
                  ? 'Price Swings & Breakouts'
                  : ev.id === 'ema'
                  ? 'Moving Averages (EMA / MA50)'
                  : ev.id === 'volume'
                  ? 'Trading Volume Check'
                  : ev.id === 'momentum'
                  ? 'Momentum (RSI & MACD)'
                  : 'Pullback Depth (Fibonacci)';
              const statusText =
                ev.signal === 'BULLISH'
                  ? 'Bullish Support'
                  : ev.signal === 'BEARISH'
                  ? 'Bearish Pressure'
                  : 'Healthy Pullback';

              return (
                <div
                  key={ev.id}
                  className="min-w-0 rounded-lg border border-slate-800/90 bg-[#111726] p-3 space-y-1.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-slate-100">
                        0{idx + 1}. {topicLabel}
                      </span>
                      <p className="text-[11px] text-slate-400 break-words">{ev.title}</p>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold shrink-0 ${
                        ev.signal === 'BULLISH'
                          ? 'text-emerald-400'
                          : ev.signal === 'BEARISH'
                          ? 'text-rose-400'
                          : 'text-amber-300'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>
                  <p translate="no" className="notranslate font-mono text-xs font-semibold text-cyan-200 tabular-nums">
                    {ev.metricText}
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">{ev.explanation}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

import type { OhlcvCandle, SolanaTokenMarket } from '../types/solana';
import { formatPrice } from './solanaWallet';

export type PrimaryTrendVerdict = 'BULLISH' | 'BEARISH';

export type TrendPhaseKind =
  | 'REVERSAL_CONFIRMED'
  | 'PULLBACK_CORRECTION'
  | 'CRITICAL_TEST'
  | 'TREND_IMPULSIVE';

export type SwingLabelKind = 'HH' | 'HL' | 'LH' | 'LL';

export interface StructuralSwingPoint {
  index: number;
  timeSec: number;
  price: number;
  kind: 'high' | 'low';
  label: SwingLabelKind;
}

export type StructureBreakType = 'BOS_BULL' | 'BOS_BEAR' | 'CHOCH_BULL' | 'CHOCH_BEAR';

export interface StructureBreakEvent {
  index: number;
  timeSec: number;
  price: number;
  brokenLevelPrice: number;
  type: StructureBreakType;
  volumeConfirmed: boolean;
  volumeRatio: number;
}

export interface TrendProofFactor {
  id: 'structure' | 'ema' | 'volume' | 'momentum' | 'retracement';
  title: string;
  signal: 'BULLISH' | 'BEARISH' | 'CORRECTION';
  metricText: string;
  explanation: string;
}

export interface CandleTrendAnalysisResult {
  verdict: PrimaryTrendVerdict;
  phase: TrendPhaseKind;
  phaseLabel: string;
  shortCallout: string;
  confidencePct: number;
  netScore: number;
  swingPoints: StructuralSwingPoint[];
  structureEvents: StructureBreakEvent[];
  latestEvent: StructureBreakEvent | null;
  invalidationPrice: number | null;
  invalidationLabel: string;
  invalidationDistancePct: number | null;
  continuationPrice: number | null;
  continuationLabel: string;
  retracementPct: number | null;
  emaAlignment: 'BULLISH_ALIGNED' | 'BEARISH_ALIGNED' | 'CROSSING_UP' | 'CROSSING_DOWN' | 'MIXED';
  volumeBehavior: 'IMPULSE_SUPPORTED' | 'PULLBACK_WEAK_VOL' | 'REVERSAL_VOLUME_SPIKE' | 'LOW_CONVICTION';
  volumeImpulseRatio: number | null;
  rsiValue: number | null;
  rsiDivergence: 'BULLISH_DIV' | 'BEARISH_DIV' | 'NONE';
  macdBias: 'BULLISH' | 'BEARISH';
  antiBiasDirective: string;
  chartProofSummary: string;
  evidences: TrendProofFactor[];
}

export interface TrendIndicatorInputs {
  ema9: (number | null)[];
  ema21: (number | null)[];
  ma50: (number | null)[];
  rsi14: (number | null)[];
  volMa20: (number | null)[];
  macd: {
    macdLine: (number | null)[];
    signalLine: (number | null)[];
    histogram: (number | null)[];
  };
}

export interface CandleInputBar {
  timeSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function normalizeTrendCandles(raw: OhlcvCandle[]): CandleInputBar[] {
  return raw
    .map((c) => ({
      timeSec: Math.floor(c.timestamp / 1000),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: Number.isFinite(c.volume) && c.volume >= 0 ? c.volume : 0,
    }))
    .filter((c) => c.timeSec > 0 && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timeSec - b.timeSec);
}

interface RawPivot {
  index: number;
  timeSec: number;
  price: number;
  kind: 'high' | 'low';
}

function estimateAvgBarRangePct(bars: CandleInputBar[]): number {
  const sample = bars.slice(-Math.min(30, bars.length));
  if (sample.length === 0) return 0.01;
  let sum = 0;
  for (const b of sample) {
    if (b.close > 0) {
      sum += Math.max(0, (b.high - b.low) / b.close);
    }
  }
  return Math.max(0.004, Math.min(0.06, sum / sample.length));
}

function extractAlternatingPivots(bars: CandleInputBar[]): RawPivot[] {
  const n = bars.length;
  if (n < 5) return [];

  const wing = n >= 32 ? 3 : n >= 18 ? 2 : 1;
  const raw: RawPivot[] = [];

  for (let i = wing; i < n - wing; i++) {
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= wing; k++) {
      if (bars[i].high < bars[i - k].high || bars[i].high < bars[i + k].high) {
        isHigh = false;
      }
      if (bars[i].low > bars[i - k].low || bars[i].low > bars[i + k].low) {
        isLow = false;
      }
    }
    if (isHigh && !isLow) {
      raw.push({
        index: i,
        timeSec: bars[i].timeSec,
        price: bars[i].high,
        kind: 'high',
      });
    } else if (isLow && !isHigh) {
      raw.push({
        index: i,
        timeSec: bars[i].timeSec,
        price: bars[i].low,
        kind: 'low',
      });
    } else if (isHigh && isLow) {
      const bodyBull = bars[i].close >= bars[i].open;
      raw.push({
        index: i,
        timeSec: bars[i].timeSec,
        price: bodyBull ? bars[i].high : bars[i].low,
        kind: bodyBull ? 'high' : 'low',
      });
    }
  }

  // Fallback if candles are monotonic/sparse so structural swings remain anchored
  if (raw.length < 2) {
    let maxIdx = 0;
    let minIdx = 0;
    for (let i = 1; i < n; i++) {
      if (bars[i].high > bars[maxIdx].high) maxIdx = i;
      if (bars[i].low < bars[minIdx].low) minIdx = i;
    }
    const items: RawPivot[] = [
      { index: maxIdx, timeSec: bars[maxIdx].timeSec, price: bars[maxIdx].high, kind: 'high' },
      { index: minIdx, timeSec: bars[minIdx].timeSec, price: bars[minIdx].low, kind: 'low' },
    ];
    items.sort((a, b) => a.index - b.index);
    return items.filter((p, i, arr) => i === 0 || p.index !== arr[i - 1].index);
  }

  // Enforce strictly alternating High <-> Low ZigZag pivots
  const alternating: RawPivot[] = [];
  for (const p of raw) {
    const prev = alternating[alternating.length - 1];
    if (!prev) {
      alternating.push(p);
      continue;
    }
    if (prev.kind === p.kind) {
      if (p.kind === 'high' && p.price >= prev.price) {
        alternating[alternating.length - 1] = p;
      } else if (p.kind === 'low' && p.price <= prev.price) {
        alternating[alternating.length - 1] = p;
      }
    } else {
      alternating.push(p);
    }
  }

  // Prune micro-noise swings smaller than dynamic ATR prominence threshold
  const minSwingPct = Math.max(0.008, estimateAvgBarRangePct(bars) * 0.85);
  if (alternating.length >= 4) {
    const filtered: RawPivot[] = [alternating[0]];
    for (let i = 1; i < alternating.length; i++) {
      const cur = alternating[i];
      const prev = filtered[filtered.length - 1];
      const ampPct = prev.price > 0 ? Math.abs(cur.price - prev.price) / prev.price : 1;
      if (ampPct < minSwingPct && i < alternating.length - 1) {
        continue;
      }
      if (prev.kind === cur.kind) {
        if (cur.kind === 'high' && cur.price >= prev.price) {
          filtered[filtered.length - 1] = cur;
        } else if (cur.kind === 'low' && cur.price <= prev.price) {
          filtered[filtered.length - 1] = cur;
        }
      } else {
        filtered.push(cur);
      }
    }
    if (filtered.length >= 2) return filtered;
  }

  return alternating;
}

function labelSwingSequence(pivots: RawPivot[]): StructuralSwingPoint[] {
  const out: StructuralSwingPoint[] = [];
  let prevHigh: number | null = null;
  let prevLow: number | null = null;

  for (const p of pivots) {
    if (p.kind === 'high') {
      const label: SwingLabelKind = prevHigh === null || p.price >= prevHigh ? 'HH' : 'LH';
      prevHigh = p.price;
      out.push({ ...p, label });
    } else {
      const label: SwingLabelKind = prevLow === null || p.price >= prevLow ? 'HL' : 'LL';
      prevLow = p.price;
      out.push({ ...p, label });
    }
  }

  return out;
}

/**
 * Deterministic Anti-Repaint Market Structure & Reversal vs. Correction Analyzer.
 * Evaluates structural pivots, BOS/CHoCH breaks, and primary trend strictly on CLOSED bars
 * (0 .. n - 2) so live forming candle wicks and sub-second ticks NEVER flicker the verdict.
 */
export function analyzeCandleTrendStructure(
  bars: CandleInputBar[],
  indicators: TrendIndicatorInputs,
  currentPriceOverride?: number
): CandleTrendAnalysisResult | null {
  const n = bars.length;
  if (n < 6) return null;

  // Settled closed bars lock structure against intra-candle live tick noise
  const hasSeparateFormingBar = n >= 8;
  const settledEnd = hasSeparateFormingBar ? n - 1 : n;
  const evalIdx = settledEnd - 1;
  const settledBars = bars.slice(0, settledEnd);
  const closedBar = bars[evalIdx];

  const livePrice =
    typeof currentPriceOverride === 'number' && Number.isFinite(currentPriceOverride) && currentPriceOverride > 0
      ? currentPriceOverride
      : bars[n - 1].close;

  const avgBarRangePct = estimateAvgBarRangePct(settledBars);
  const breakBuffer = Math.max(0.0035, Math.min(0.015, avgBarRangePct * 0.35));

  const alternating = extractAlternatingPivots(settledBars);
  const swingPoints = labelSwingSequence(alternating);

  const pivotsByIndex = new Map<number, StructuralSwingPoint>();
  for (const sp of swingPoints) {
    pivotsByIndex.set(sp.index, sp);
  }

  // 1. Walk CLOSED candles to detect genuine BOS & CHoCH with breakout margin
  let regime: 'bullish' | 'bearish' =
    settledBars[Math.min(settledEnd - 1, Math.floor(settledEnd * 0.4))].close >= settledBars[0].open
      ? 'bullish'
      : 'bearish';
  let protectedLow: number | null = null;
  let protectedHigh: number | null = null;
  let targetHigh: number | null = null;
  let targetLow: number | null = null;
  let lastBreakIdx = -999;

  const structureEvents: StructureBreakEvent[] = [];

  const firstHigh = swingPoints.find((s) => s.kind === 'high');
  const firstLow = swingPoints.find((s) => s.kind === 'low');
  if (firstHigh && firstLow) {
    regime = firstLow.index < firstHigh.index ? 'bullish' : 'bearish';
    protectedLow = firstLow.price;
    targetHigh = firstHigh.price;
    protectedHigh = firstHigh.price;
    targetLow = firstLow.price;
  }

  const startWalk = Math.max(2, swingPoints[0]?.index ?? 2);
  for (let i = startWalk; i < settledEnd; i++) {
    const bar = settledBars[i];
    const volMa = indicators.volMa20[i];
    const volRatio = volMa && volMa > 0 ? bar.volume / volMa : 1;
    const volumeConfirmed = volRatio >= 1.1;

    const pivotAtBar = pivotsByIndex.get(i);
    if (pivotAtBar) {
      if (pivotAtBar.kind === 'high') {
        if (regime === 'bearish') {
          protectedHigh = pivotAtBar.price;
        }
        if (targetHigh === null || pivotAtBar.price > targetHigh) {
          targetHigh = pivotAtBar.price;
        }
      } else {
        if (regime === 'bullish') {
          protectedLow = pivotAtBar.price;
        }
        if (targetLow === null || pivotAtBar.price < targetLow) {
          targetLow = pivotAtBar.price;
        }
      }
    }

    // Require minimum 3-bar cooldown between breaks to suppress chop
    if (i - lastBreakIdx < 3) continue;

    if (regime === 'bullish') {
      if (protectedLow !== null && bar.close < protectedLow * (1 - breakBuffer)) {
        structureEvents.push({
          index: i,
          timeSec: bar.timeSec,
          price: bar.low,
          brokenLevelPrice: protectedLow,
          type: 'CHOCH_BEAR',
          volumeConfirmed,
          volumeRatio: volRatio,
        });
        regime = 'bearish';
        protectedHigh =
          targetHigh ?? Math.max(...settledBars.slice(Math.max(0, i - 10), i + 1).map((b) => b.high));
        targetLow = bar.low;
        lastBreakIdx = i;
      } else if (targetHigh !== null && bar.close > targetHigh * (1 + breakBuffer)) {
        structureEvents.push({
          index: i,
          timeSec: bar.timeSec,
          price: bar.high,
          brokenLevelPrice: targetHigh,
          type: 'BOS_BULL',
          volumeConfirmed,
          volumeRatio: volRatio,
        });
        targetHigh = bar.high;
        const recentLow = [...swingPoints]
          .reverse()
          .find((s) => s.kind === 'low' && s.index < i);
        if (recentLow) {
          protectedLow = recentLow.price;
        }
        lastBreakIdx = i;
      }
    } else {
      if (protectedHigh !== null && bar.close > protectedHigh * (1 + breakBuffer)) {
        structureEvents.push({
          index: i,
          timeSec: bar.timeSec,
          price: bar.high,
          brokenLevelPrice: protectedHigh,
          type: 'CHOCH_BULL',
          volumeConfirmed,
          volumeRatio: volRatio,
        });
        regime = 'bullish';
        protectedLow =
          targetLow ?? Math.min(...settledBars.slice(Math.max(0, i - 10), i + 1).map((b) => b.low));
        targetHigh = bar.high;
        lastBreakIdx = i;
      } else if (targetLow !== null && bar.close < targetLow * (1 - breakBuffer)) {
        structureEvents.push({
          index: i,
          timeSec: bar.timeSec,
          price: bar.low,
          brokenLevelPrice: targetLow,
          type: 'BOS_BEAR',
          volumeConfirmed,
          volumeRatio: volRatio,
        });
        targetLow = bar.low;
        const recentHigh = [...swingPoints]
          .reverse()
          .find((s) => s.kind === 'high' && s.index < i);
        if (recentHigh) {
          protectedHigh = recentHigh.price;
        }
        lastBreakIdx = i;
      }
    }
  }

  const latestEvent =
    structureEvents.length > 0 ? structureEvents[structureEvents.length - 1] : null;
  const recentHighSwing = [...swingPoints].reverse().find((s) => s.kind === 'high') ?? null;
  const recentLowSwing = [...swingPoints].reverse().find((s) => s.kind === 'low') ?? null;

  // 2. Closed-Candle EMA Alignment & Slope Analysis (no unclosed tick oscillation)
  const closedPrice = closedBar.close;
  const lastEma9 = indicators.ema9[evalIdx];
  const lastEma21 = indicators.ema21[evalIdx];
  const prevEma21 = indicators.ema21[Math.max(0, evalIdx - 5)];
  const lastMa50 = indicators.ma50[evalIdx];

  const ema21Rising =
    lastEma21 !== null && prevEma21 !== null
      ? lastEma21 > prevEma21
      : closedPrice >= settledBars[Math.max(0, settledEnd - 5)].close;

  let emaAlignment: CandleTrendAnalysisResult['emaAlignment'] = 'MIXED';
  let emaScore = 0;

  if (lastEma9 !== null && lastEma21 !== null) {
    if (lastMa50 !== null) {
      if (closedPrice >= lastEma21 && lastEma9 >= lastEma21 && lastEma21 >= lastMa50) {
        emaAlignment = 'BULLISH_ALIGNED';
        emaScore = 22;
      } else if (closedPrice <= lastEma21 && lastEma9 <= lastEma21 && lastEma21 <= lastMa50) {
        emaAlignment = 'BEARISH_ALIGNED';
        emaScore = -22;
      } else if (closedPrice > lastMa50 && (lastEma9 > lastEma21 || ema21Rising)) {
        emaAlignment = 'CROSSING_UP';
        emaScore = 12;
      } else if (closedPrice < lastMa50 && (lastEma9 < lastEma21 || !ema21Rising)) {
        emaAlignment = 'CROSSING_DOWN';
        emaScore = -12;
      } else {
        emaScore = closedPrice >= lastMa50 ? 5 : -5;
      }
    } else {
      if (closedPrice >= lastEma9 && lastEma9 >= lastEma21) {
        emaAlignment = 'BULLISH_ALIGNED';
        emaScore = 20;
      } else if (closedPrice <= lastEma9 && lastEma9 <= lastEma21) {
        emaAlignment = 'BEARISH_ALIGNED';
        emaScore = -20;
      } else {
        emaScore = closedPrice >= lastEma21 ? 8 : -8;
      }
    }
  }

  // 3. Closed-Candle Volume Proof (Impulse vs Pullback/Reversal Candle Volume)
  const latestVolMa = indicators.volMa20[evalIdx];
  const recent4AvgVol =
    settledBars.slice(-4).reduce((acc, b) => acc + b.volume, 0) / Math.min(4, settledBars.length);
  const priorImpulseSlice = settledBars.slice(Math.max(0, settledEnd - 14), Math.max(1, settledEnd - 4));
  const priorAvgVol =
    priorImpulseSlice.length > 0
      ? priorImpulseSlice.reduce((acc, b) => acc + b.volume, 0) / priorImpulseSlice.length
      : recent4AvgVol;
  const volumeImpulseRatio =
    priorAvgVol > 0 ? Number((recent4AvgVol / priorAvgVol).toFixed(2)) : null;
  const currentBarVolRatio =
    latestVolMa && latestVolMa > 0 ? Number((closedBar.volume / latestVolMa).toFixed(2)) : null;

  let volumeBehavior: CandleTrendAnalysisResult['volumeBehavior'] = 'LOW_CONVICTION';
  let volumeScore = 0;

  const isRecentChoch = latestEvent && evalIdx - latestEvent.index <= 12;
  if (
    isRecentChoch &&
    (latestEvent.type === 'CHOCH_BULL' || latestEvent.type === 'CHOCH_BEAR') &&
    (latestEvent.volumeConfirmed || (currentBarVolRatio !== null && currentBarVolRatio >= 1.1))
  ) {
    volumeBehavior = 'REVERSAL_VOLUME_SPIKE';
    volumeScore = latestEvent.type === 'CHOCH_BULL' ? 14 : -14;
  } else if (volumeImpulseRatio !== null && volumeImpulseRatio < 0.92) {
    volumeBehavior = 'PULLBACK_WEAK_VOL';
    volumeScore = regime === 'bullish' ? 8 : -8;
  } else if (currentBarVolRatio !== null && currentBarVolRatio >= 1.15) {
    volumeBehavior = 'IMPULSE_SUPPORTED';
    volumeScore = closedBar.close >= closedBar.open ? 12 : -12;
  } else {
    volumeScore = regime === 'bullish' ? 4 : -4;
  }

  // 4. Closed-Candle Momentum (RSI14 + Divergence + MACD Histogram)
  const lastRsi = indicators.rsi14[evalIdx];
  const lastMacd = indicators.macd.macdLine[evalIdx];
  const lastMacdSig = indicators.macd.signalLine[evalIdx];
  const lastHist = indicators.macd.histogram[evalIdx];
  const prevHist = indicators.macd.histogram[Math.max(0, evalIdx - 1)];

  const macdBias: 'BULLISH' | 'BEARISH' =
    lastMacd !== null && lastMacdSig !== null
      ? lastMacd >= lastMacdSig
        ? 'BULLISH'
        : 'BEARISH'
      : lastHist !== null
      ? lastHist >= 0
        ? 'BULLISH'
        : 'BEARISH'
      : closedPrice >= settledBars[Math.max(0, settledEnd - 3)].close
      ? 'BULLISH'
      : 'BEARISH';

  // RSI Divergence check strictly on closed-candle swings
  let rsiDivergence: CandleTrendAnalysisResult['rsiDivergence'] = 'NONE';
  const highSwings = swingPoints.filter((s) => s.kind === 'high');
  const lowSwings = swingPoints.filter((s) => s.kind === 'low');

  if (highSwings.length >= 2) {
    const hPrev = highSwings[highSwings.length - 2];
    const hLast = highSwings[highSwings.length - 1];
    const rsiPrev = indicators.rsi14[hPrev.index];
    const rsiLast = indicators.rsi14[hLast.index];
    if (
      rsiPrev !== null &&
      rsiLast !== null &&
      hLast.price > hPrev.price * 1.004 &&
      rsiLast < rsiPrev - 4.0
    ) {
      rsiDivergence = 'BEARISH_DIV';
    }
  }
  if (rsiDivergence === 'NONE' && lowSwings.length >= 2) {
    const lPrev = lowSwings[lowSwings.length - 2];
    const lLast = lowSwings[lowSwings.length - 1];
    const rsiPrev = indicators.rsi14[lPrev.index];
    const rsiLast = indicators.rsi14[lLast.index];
    if (
      rsiPrev !== null &&
      rsiLast !== null &&
      lLast.price < lPrev.price * 0.996 &&
      rsiLast > rsiPrev + 4.0
    ) {
      rsiDivergence = 'BULLISH_DIV';
    }
  }

  let momentumScore = 0;
  if (lastRsi !== null) {
    if (lastRsi >= 54) momentumScore += 7;
    else if (lastRsi >= 46) momentumScore += macdBias === 'BULLISH' ? 3 : -3;
    else momentumScore -= 7;
  }
  momentumScore += macdBias === 'BULLISH' ? 6 : -6;
  if (lastHist !== null && prevHist !== null) {
    momentumScore += lastHist > prevHist ? 2 : -2;
  }
  if (rsiDivergence === 'BEARISH_DIV') momentumScore -= 4;
  if (rsiDivergence === 'BULLISH_DIV') momentumScore += 4;
  momentumScore = Math.max(-14, Math.min(14, momentumScore));

  // 5. Structural Anchor + Retracement Depth vs Active Closed Swing Leg
  const recentWindow = settledBars.slice(-Math.min(48, settledEnd));
  let windowHigh = -Infinity;
  let windowLow = Infinity;
  for (const b of recentWindow) {
    if (b.high > windowHigh) windowHigh = b.high;
    if (b.low < windowLow) windowLow = b.low;
  }

  const activeLow = protectedLow ?? recentLowSwing?.price ?? windowLow;
  const activeHigh = protectedHigh ?? recentHighSwing?.price ?? windowHigh;
  const bullLegHigh = Math.max(activeLow * 1.001, recentHighSwing?.price ?? windowHigh);
  const bearLegLow = Math.min(activeHigh * 0.999, recentLowSwing?.price ?? windowLow);

  const swingRangeBull = Math.max(1e-12, bullLegHigh - activeLow);
  const swingRangeBear = Math.max(1e-12, activeHigh - bearLegLow);

  const bullRetracementPct = Number(
    Math.max(0, Math.min(140, ((bullLegHigh - closedPrice) / swingRangeBull) * 100)).toFixed(1)
  );
  const bearRetracementPct = Number(
    Math.max(0, Math.min(140, ((closedPrice - bearLegLow) / swingRangeBear) * 100)).toFixed(1)
  );

  // Heavy structural weight so trend never flips without real structural breakdown
  let structureScore = regime === 'bullish' ? 34 : -34;
  const latestHighLabel = recentHighSwing?.label ?? 'HH';
  const latestLowLabel = recentLowSwing?.label ?? 'HL';
  if (latestHighLabel === 'HH' && latestLowLabel === 'HL') {
    structureScore += 8;
  } else if (latestHighLabel === 'LH' && latestLowLabel === 'LL') {
    structureScore -= 8;
  }
  if (latestEvent?.type === 'CHOCH_BULL') structureScore += 6;
  if (latestEvent?.type === 'CHOCH_BEAR') structureScore -= 6;
  structureScore = Math.max(-42, Math.min(42, structureScore));

  const retracementScore =
    regime === 'bullish'
      ? bullRetracementPct <= 61.8
        ? 10
        : bullRetracementPct <= 78.6
        ? 3
        : -5
      : bearRetracementPct <= 61.8
      ? -10
      : bearRetracementPct <= 78.6
      ? -3
      : 5;

  const netScore = Math.max(
    -100,
    Math.min(100, structureScore + emaScore + volumeScore + momentumScore + retracementScore)
  );

  // Hysteresis Guard: Hold closed-candle regime unless multi-pillar netScore decisively overrides by >= 22 pts
  let verdict: PrimaryTrendVerdict = regime === 'bullish' ? 'BULLISH' : 'BEARISH';
  if (regime === 'bullish' && netScore <= -22) {
    verdict = 'BEARISH';
  } else if (regime === 'bearish' && netScore >= 22) {
    verdict = 'BULLISH';
  }

  const retracementPct = verdict === 'BULLISH' ? bullRetracementPct : bearRetracementPct;
  const invalidationPrice =
    verdict === 'BULLISH'
      ? activeLow > 0
        ? activeLow
        : null
      : activeHigh > 0
      ? activeHigh
      : null;
  const continuationPrice =
    verdict === 'BULLISH'
      ? bullLegHigh > 0
        ? bullLegHigh
        : null
      : bearLegLow > 0
      ? bearLegLow
      : null;

  const invalidationDistancePct =
    invalidationPrice && invalidationPrice > 0
      ? Number((((livePrice - invalidationPrice) / invalidationPrice) * 100).toFixed(2))
      : null;

  // Phase Classification strictly distinguishes Confirmed Reversal vs Pullback/Bounce vs Live Critical Test
  let phase: TrendPhaseKind = 'TREND_IMPULSIVE';
  const chochFresh =
    latestEvent &&
    evalIdx - latestEvent.index <= 14 &&
    ((verdict === 'BULLISH' && latestEvent.type === 'CHOCH_BULL') ||
      (verdict === 'BEARISH' && latestEvent.type === 'CHOCH_BEAR'));

  const absDistToInvalidation =
    invalidationDistancePct !== null ? Math.abs(invalidationDistancePct) : 99;
  const liveTestingInvalidation =
    invalidationPrice !== null &&
    ((verdict === 'BULLISH' && livePrice <= invalidationPrice * 1.015) ||
      (verdict === 'BEARISH' && livePrice >= invalidationPrice * 0.985));

  if (chochFresh) {
    phase = 'REVERSAL_CONFIRMED';
  } else if (liveTestingInvalidation || absDistToInvalidation <= 2.0 || retracementPct >= 74) {
    phase = 'CRITICAL_TEST';
  } else if (
    verdict === 'BULLISH' &&
    ((lastEma9 !== null && closedPrice < lastEma9) || retracementPct >= 16) &&
    retracementPct < 74
  ) {
    phase = 'PULLBACK_CORRECTION';
  } else if (
    verdict === 'BEARISH' &&
    ((lastEma9 !== null && closedPrice > lastEma9) || retracementPct >= 16) &&
    retracementPct < 74
  ) {
    phase = 'PULLBACK_CORRECTION';
  } else {
    phase = 'TREND_IMPULSIVE';
  }

  const confidencePct = Math.min(97, Math.max(58, Math.round(54 + Math.abs(netScore) * 0.43)));

  const invalidationLabel =
    verdict === 'BULLISH' ? 'Bullish Guard (HL)' : 'Bearish Guard (LH)';
  const continuationLabel =
    verdict === 'BULLISH' ? 'BOS Target (HH)' : 'BOS Floor (LL)';

  const invText = invalidationPrice ? formatPrice(invalidationPrice) : '--';
  const contText = continuationPrice ? formatPrice(continuationPrice) : '--';

  let phaseLabel = '';
  let shortCallout = '';
  let antiBiasDirective = '';

  if (verdict === 'BULLISH') {
    if (phase === 'REVERSAL_CONFIRMED') {
      phaseLabel = 'TREND REVERSAL TO BULLISH (CONFIRMED)';
      shortCallout = 'CHoCH ▲ Confirmed on Close';
      antiBiasDirective = `Trend officially FLIPPED BULLISH after a closed candle broke above Lower High at ${contText} (CHoCH ▲). Previous bearish bias is invalidated while price holds above Higher Low guard ${invText}.`;
    } else if (phase === 'PULLBACK_CORRECTION') {
      phaseLabel = 'HEALTHY CORRECTION · TREND REMAINS BULLISH';
      shortCallout = 'Uptrend Pullback (Not a Reversal)';
      antiBiasDirective = `Do not get shaken out by short-term red candles: this ${retracementPct}% pullback is a HEALTHY CORRECTION while closed candles hold above Higher Low guard ${invText}. Trend only flips Bearish on a confirmed candle close below ${invText}.`;
    } else if (phase === 'CRITICAL_TEST') {
      phaseLabel = 'TESTING CRITICAL SUPPORT GUARD (HOLD WATCH)';
      shortCallout = 'Probing Bullish Guard HL';
      antiBiasDirective = `Price is testing the Bullish structural guard at ${invText} (${retracementPct}% retracement). Live wicks are ignored until candle close: holding above ${invText} preserves Bullish continuation toward ${contText}; a confirmed close below ${invText} triggers CHoCH ▼ to Bearish.`;
    } else {
      phaseLabel = 'IMPULSIVE BULLISH (CONTINUATION)';
      shortCallout = 'HH/HL Structure Intact';
      antiBiasDirective = `Active Bullish market structure (${latestHighLabel}/${latestLowLabel}) locked on closed candles above key moving averages. Stay disciplined: trend only invalidates on a confirmed candle close below ${invText}.`;
    }
  } else {
    if (phase === 'REVERSAL_CONFIRMED') {
      phaseLabel = 'TREND REVERSAL TO BEARISH (CONFIRMED)';
      shortCallout = 'CHoCH ▼ Confirmed on Close';
      antiBiasDirective = `Trend officially FLIPPED BEARISH after a closed candle broke below Higher Low at ${invText} (CHoCH ▼). Avoid outdated bullish bias unless a candle reclaims and closes above ${invText}.`;
    } else if (phase === 'PULLBACK_CORRECTION') {
      phaseLabel = 'RELIEF BOUNCE ONLY · TREND REMAINS BEARISH';
      shortCallout = 'Downtrend Bounce (Bull Trap Risk)';
      antiBiasDirective = `Do not chase temporary green candles: this ${retracementPct}% bounce is only a RELIEF CORRECTION (Dead Cat Bounce) inside a Bearish structure until a candle closes above Lower High guard ${invText}.`;
    } else if (phase === 'CRITICAL_TEST') {
      phaseLabel = 'TESTING CRITICAL RESISTANCE GUARD (BREAK WATCH)';
      shortCallout = 'Probing Bearish Guard LH';
      antiBiasDirective = `Price is pressing the Bearish structural ceiling at ${invText} (${retracementPct}% bounce). Rejection keeps Bearish target at ${contText}; only a confirmed candle close above ${invText} triggers CHoCH ▲ to Bullish.`;
    } else {
      phaseLabel = 'IMPULSIVE BEARISH (DOWNTREND CONTINUATION)';
      shortCallout = 'LH/LL Structure Intact';
      antiBiasDirective = `Active Bearish market structure (${latestHighLabel}/${latestLowLabel}) locked on closed candles below trend EMAs. Do not counter-trend FOMO unless a candle closes decisively above ${invText}.`;
    }
  }

  const latestSwingsSummary = swingPoints
    .slice(-4)
    .map((s) => `${s.label} (${formatPrice(s.price)})`)
    .join(' → ');

  const eventProofText = latestEvent
    ? `${
        latestEvent.type === 'CHOCH_BULL'
          ? 'CHoCH ▲ Bullish Shift'
          : latestEvent.type === 'CHOCH_BEAR'
          ? 'CHoCH ▼ Bearish Shift'
          : latestEvent.type === 'BOS_BULL'
          ? 'BOS ▲ Bullish Cont.'
          : 'BOS ▼ Bearish Cont.'
      } @ ${formatPrice(latestEvent.brokenLevelPrice)}`
    : `${latestHighLabel}/${latestLowLabel} Structure Active`;

  const emaMetric =
    lastEma9 !== null && lastEma21 !== null && lastMa50 !== null
      ? `EMA9 ${closedPrice >= lastEma9 ? '▲' : '▼'} · EMA21 ${closedPrice >= lastEma21 ? '▲' : '▼'} · MA50 ${closedPrice >= lastMa50 ? '▲' : '▼'}`
      : lastEma21 !== null
      ? `Close vs EMA21: ${closedPrice >= lastEma21 ? 'Above' : 'Below'}`
      : 'Waiting for EMA bars';

  const volMetric =
    volumeImpulseRatio !== null
      ? `Wave Vol Ratio ${volumeImpulseRatio.toFixed(2)}x${currentBarVolRatio !== null ? ` · Closed Bar ${currentBarVolRatio.toFixed(2)}x VolMA` : ''}`
      : 'Volume Steady';

  const momMetric = `${lastRsi !== null ? `RSI ${lastRsi.toFixed(1)}` : 'RSI --'} · MACD ${macdBias === 'BULLISH' ? 'Positive' : 'Negative'}${
    rsiDivergence === 'BEARISH_DIV'
      ? ' · Bearish Div'
      : rsiDivergence === 'BULLISH_DIV'
      ? ' · Bullish Div'
      : ''
  }`;

  const retraceMetric = `Retrace ${retracementPct}% ${
    retracementPct <= 38.2
      ? '(Shallow)'
      : retracementPct <= 61.8
      ? '(Golden Zone 0.382–0.618)'
      : retracementPct <= 78.6
      ? '(Deep / Testing 0.786)'
      : '(Overextended >78.6%)'
  }`;

  const evidences: TrendProofFactor[] = [
    {
      id: 'structure',
      title: 'Swing Structure & Closed BOS/CHoCH',
      signal: verdict,
      metricText: eventProofText,
      explanation: latestSwingsSummary
        ? `Closed-candle swing sequence: ${latestSwingsSummary}.`
        : 'Monitoring closed-candle swing highs and lows.',
    },
    {
      id: 'ema',
      title: 'Closed Price vs EMA 9 / 21 / MA50',
      signal:
        emaAlignment === 'BULLISH_ALIGNED' || emaAlignment === 'CROSSING_UP'
          ? 'BULLISH'
          : emaAlignment === 'BEARISH_ALIGNED' || emaAlignment === 'CROSSING_DOWN'
          ? 'BEARISH'
          : 'CORRECTION',
      metricText: emaMetric,
      explanation:
        emaAlignment === 'BULLISH_ALIGNED'
          ? 'Closed price and short-term EMAs sit cleanly stacked above MA50 (intact uptrend).'
          : emaAlignment === 'BEARISH_ALIGNED'
          ? 'Closed price remains suppressed beneath EMA21 and MA50 (distribution pressure).'
          : phase === 'PULLBACK_CORRECTION'
          ? 'Closed bar dipped briefly across EMA9 without breaking primary swing structure.'
          : 'EMAs are compressing and crossing as closed momentum transitions.',
    },
    {
      id: 'volume',
      title: 'Volume Validation (Correction vs Reversal)',
      signal:
        volumeBehavior === 'PULLBACK_WEAK_VOL'
          ? 'CORRECTION'
          : volumeScore >= 0
          ? 'BULLISH'
          : 'BEARISH',
      metricText: volMetric,
      explanation:
        volumeBehavior === 'REVERSAL_VOLUME_SPIKE'
          ? 'CHoCH structural break closed with expanded volume — confirms genuine control shift.'
          : volumeBehavior === 'PULLBACK_WEAK_VOL'
          ? 'Counter-trend volume contracted (<0.92x prior impulse wave), confirming a healthy correction.'
          : volumeBehavior === 'IMPULSE_SUPPORTED'
          ? 'Closed candle volume expanded in the dominant trend direction (>1.15x VolMA20).'
          : 'Moderate volume; follow the plotted structural guard line on the chart.',
    },
    {
      id: 'momentum',
      title: 'RSI(14), Divergence & MACD (Closed)',
      signal:
        rsiDivergence === 'BEARISH_DIV'
          ? 'BEARISH'
          : rsiDivergence === 'BULLISH_DIV'
          ? 'BULLISH'
          : momentumScore >= 0
          ? 'BULLISH'
          : 'BEARISH',
      metricText: momMetric,
      explanation:
        rsiDivergence === 'BEARISH_DIV'
          ? 'Bearish Divergence detected on closed swings (higher price high, lower RSI peak) — watch guard closely.'
          : rsiDivergence === 'BULLISH_DIV'
          ? 'Bullish Divergence detected on closed swings (lower price low, higher RSI trough) — early reversal warning.'
          : macdBias === 'BULLISH'
          ? 'MACD remains above Signal Line on closed candles, sustaining upside momentum.'
          : 'MACD sits below Signal Line on closed candles, maintaining downside pressure.',
    },
    {
      id: 'retracement',
      title: 'Fibonacci Retracement Depth',
      signal:
        phase === 'PULLBACK_CORRECTION'
          ? 'CORRECTION'
          : retracementPct <= 61.8
          ? verdict
          : verdict === 'BULLISH'
          ? 'BEARISH'
          : 'BULLISH',
      metricText: retraceMetric,
      explanation:
        retracementPct <= 61.8
          ? `Pullback stays inside healthy bounds (${retracementPct}% <= 61.8%) relative to guard ${invText}.`
          : `Deep retracement (${retracementPct}%) approaching invalidation guard ${invText}.`,
    },
  ];

  const chartProofSummary = `Active Chart Guards: ${invalidationLabel} at ${invText} · ${continuationLabel} at ${contText}${
    latestEvent ? ` · Latest Closed Break: ${eventProofText}` : ''
  }`;

  return {
    verdict,
    phase,
    phaseLabel,
    shortCallout,
    confidencePct,
    netScore,
    swingPoints,
    structureEvents,
    latestEvent,
    invalidationPrice,
    invalidationLabel,
    invalidationDistancePct,
    continuationPrice,
    continuationLabel,
    retracementPct,
    emaAlignment,
    volumeBehavior,
    volumeImpulseRatio,
    rsiValue: lastRsi,
    rsiDivergence,
    macdBias,
    antiBiasDirective,
    chartProofSummary,
    evidences,
  };
}

export interface QuickTokenTrendVerdict {
  verdict: PrimaryTrendVerdict;
  phase: TrendPhaseKind;
  phaseLabel: string;
  confidencePct: number;
  summary: string;
  keyCheckpoints: string[];
}

/**
 * Stable multi-timeframe structural bias classifier for Market Scanner Inspector.
 * Anchors heavily on 24h/6h trajectory & priceHistory HH/HL swings so 5m jitter
 * classifies as PULLBACK_CORRECTION rather than flipping the primary trend verdict.
 */
export function analyzeMarketTokenTrendBias(token: SolanaTokenMarket): QuickTokenTrendVerdict {
  const sig = token.smartEntrySignal;
  const hist = (token.priceHistory ?? []).filter((p) => Number.isFinite(p) && p > 0);

  let score = 0;
  const checkpoints: string[] = [];

  // 1. Higher-timeframe structural weights first (24h + 6h + 1h)
  if (token.priceChange24h > 3) score += 26;
  else if (token.priceChange24h < -3) score -= 26;

  if (token.priceChange6h > 2.5) score += 26;
  else if (token.priceChange6h < -2.5) score -= 26;

  if (token.priceChange1h > 2.5) score += 14;
  else if (token.priceChange1h < -2.5) score -= 14;

  // 2. PriceHistory ZigZag check (HH/HL vs LH/LL)
  if (hist.length >= 6) {
    const mid = Math.floor(hist.length / 2);
    const firstMin = Math.min(...hist.slice(0, mid));
    const secondMin = Math.min(...hist.slice(mid));
    const firstMax = Math.max(...hist.slice(0, mid));
    const secondMax = Math.max(...hist.slice(mid));
    if (secondMin > firstMin && secondMax >= firstMax) {
      score += 20;
      checkpoints.push('Curve forms HH/HL');
    } else if (secondMax < firstMax && secondMin <= firstMin) {
      score -= 20;
      checkpoints.push('Curve forms LH/LL');
    } else if (secondMax > firstMax && token.priceChange5m < 0) {
      score += 10;
      checkpoints.push('Pullback from higher peak');
    }
  }

  // 3. Orderflow buy ratio dominance
  if (token.buyRatio1h >= 54) {
    score += 12;
    checkpoints.push(`Buy ratio ${token.buyRatio1h.toFixed(0)}% dominant`);
  } else if (token.buyRatio1h <= 46) {
    score -= 12;
    checkpoints.push(`Sell pressure ${(100 - token.buyRatio1h).toFixed(0)}% dominant`);
  }

  // 4. Server technical signal if present
  if (sig) {
    if (sig.rsi14 >= 52 && !sig.isOverbought) score += 6;
    else if (sig.rsi14 < 45 && !sig.isOversold) score -= 6;

    if (sig.atSupportDemand && token.priceChange1h >= -3) {
      score += 8;
      checkpoints.push('Holding support/demand zone');
    }

    if (sig.smartEntryScore >= 65) score += 6;
    else if (sig.smartEntryScore <= 35) score -= 6;
  }

  const macroAnchor: PrimaryTrendVerdict =
    token.priceChange6h >= 0 || token.priceChange24h >= 4 ? 'BULLISH' : 'BEARISH';

  // Hysteresis band: stay anchored on 6h/24h macro structure unless score decisively breaks ±14
  const verdict: PrimaryTrendVerdict =
    score >= 14 ? 'BULLISH' : score <= -14 ? 'BEARISH' : macroAnchor;

  const total5mTx = (token.txns5mBuys ?? 0) + (token.txns5mSells ?? 0);
  const buyPct5m = total5mTx > 0 ? (token.txns5mBuys / total5mTx) * 100 : token.buyRatio1h;

  let phase: TrendPhaseKind = 'TREND_IMPULSIVE';
  let phaseLabel = verdict === 'BULLISH' ? 'BULLISH CONTINUATION' : 'BEARISH CONTINUATION';
  let summary = '';

  if (verdict === 'BULLISH') {
    if (token.priceChange24h < -10 && token.priceChange1h > 5 && buyPct5m >= 56) {
      phase = 'REVERSAL_CONFIRMED';
      phaseLabel = 'SHIFTING TO BULLISH (REVERSAL)';
      summary = `1h momentum (${token.priceChange1h >= 0 ? '+' : ''}${token.priceChange1h.toFixed(1)}%) with ${buyPct5m.toFixed(0)}% buy ratio is overturning the 24h downtrend. Open the candlestick chart to verify closed CHoCH ▲ proof.`;
    } else if (token.priceChange5m < -1.0 || (token.priceChange1h < -1.0 && token.priceChange6h > 4)) {
      phase = 'PULLBACK_CORRECTION';
      phaseLabel = 'HEALTHY CORRECTION · TREND BULLISH';
      summary = `Short-term 5m/1h dip remains a normal pullback inside the broader 6h uptrend (+${token.priceChange6h.toFixed(1)}%). Inspect the Bullish Guard (HL) line on the chart before assuming reversal.`;
    } else {
      phase = 'TREND_IMPULSIVE';
      phaseLabel = 'BULLISH CONFIRMED';
      summary = `Buy flow (${token.buyRatio1h.toFixed(0)}%) and higher-timeframe structure remain cleanly aligned upward.`;
    }
  } else {
    if (token.priceChange24h > 12 && token.priceChange1h < -5 && buyPct5m <= 45) {
      phase = 'REVERSAL_CONFIRMED';
      phaseLabel = 'SHIFTING TO BEARISH (REVERSAL)';
      summary = `1h selling pressure (${token.priceChange1h.toFixed(1)}%) is breaking down the 24h rally. Open the candlestick chart to check closed CHoCH ▼ breakdown.`;
    } else if (token.priceChange5m > 1.0 || (token.priceChange1h > 1.5 && token.priceChange6h < -4)) {
      phase = 'PULLBACK_CORRECTION';
      phaseLabel = 'RELIEF BOUNCE · TREND BEARISH';
      summary = `Short-term 5m/1h bounce risks a Dead Cat Bounce inside the broader 6h downtrend (${token.priceChange6h.toFixed(1)}%). Avoid bullish bias until price closes above the Bearish Guard (LH).`;
    } else {
      phase = 'TREND_IMPULSIVE';
      phaseLabel = 'BEARISH CONFIRMED';
      summary = `Sell pressure (${(100 - token.buyRatio1h).toFixed(0)}%) and multi-timeframe momentum remain pointed lower.`;
    }
  }

  if (sig?.supportPrice && sig.supportPrice > 0) {
    checkpoints.push(`Key Support ${formatPrice(sig.supportPrice)}`);
  }
  if (sig?.resistancePrice && sig.resistancePrice > 0) {
    checkpoints.push(`Resistance ${formatPrice(sig.resistancePrice)}`);
  }

  const confidencePct = Math.min(94, Math.max(58, Math.round(54 + Math.abs(score) * 0.4)));

  return {
    verdict,
    phase,
    phaseLabel,
    confidencePct,
    summary,
    keyCheckpoints: checkpoints.slice(0, 3),
  };
}

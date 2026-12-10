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
  signal: 'BULLISH' | 'BEARISH' | 'KOREKSI';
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

function extractAlternatingPivots(bars: CandleInputBar[]): RawPivot[] {
  const n = bars.length;
  if (n < 5) return [];

  const wing = n >= 24 ? 2 : 1;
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

  // Fallback if candles are monotonic/sparse so we still anchor structural swings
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

  // Enforce strictly alternating High <-> Low ZigZag pivots (keeping more extreme pivot on consecutive same-side swings)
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

export function analyzeCandleTrendStructure(
  bars: CandleInputBar[],
  indicators: TrendIndicatorInputs,
  currentPriceOverride?: number
): CandleTrendAnalysisResult | null {
  const n = bars.length;
  if (n < 6) return null;

  const lastBar = bars[n - 1];
  const livePrice =
    typeof currentPriceOverride === 'number' && Number.isFinite(currentPriceOverride) && currentPriceOverride > 0
      ? currentPriceOverride
      : lastBar.close;

  const alternating = extractAlternatingPivots(bars);
  const swingPoints = labelSwingSequence(alternating);

  const pivotsByIndex = new Map<number, StructuralSwingPoint>();
  for (const sp of swingPoints) {
    pivotsByIndex.set(sp.index, sp);
  }

  // 1. Walk forward to detect genuine BOS (Break of Structure) & CHoCH (Change of Character)
  let regime: 'bullish' | 'bearish' =
    bars[Math.min(n - 1, Math.floor(n * 0.4))].close >= bars[0].open ? 'bullish' : 'bearish';
  let protectedLow: number | null = null;
  let protectedHigh: number | null = null;
  let targetHigh: number | null = null;
  let targetLow: number | null = null;
  let lastBreakIdx = -999;

  const structureEvents: StructureBreakEvent[] = [];

  // Initialize from earliest two opposite pivots if available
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
  for (let i = startWalk; i < n; i++) {
    const bar = bars[i];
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

    // Avoid firing duplicate breaks on consecutive bars
    if (i - lastBreakIdx < 2) continue;

    if (regime === 'bullish') {
      if (protectedLow !== null && bar.close < protectedLow * 0.9985) {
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
        protectedHigh = targetHigh ?? Math.max(...bars.slice(Math.max(0, i - 10), i + 1).map((b) => b.high));
        targetLow = bar.low;
        lastBreakIdx = i;
      } else if (targetHigh !== null && bar.close > targetHigh * 1.0015) {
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
        // Raise protectedLow to most recent higher low pivot before this BOS
        const recentLow = [...swingPoints]
          .reverse()
          .find((s) => s.kind === 'low' && s.index < i);
        if (recentLow) {
          protectedLow = recentLow.price;
        }
        lastBreakIdx = i;
      }
    } else {
      if (protectedHigh !== null && bar.close > protectedHigh * 1.0015) {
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
        protectedLow = targetLow ?? Math.min(...bars.slice(Math.max(0, i - 10), i + 1).map((b) => b.low));
        targetHigh = bar.high;
        lastBreakIdx = i;
      } else if (targetLow !== null && bar.close < targetLow * 0.9985) {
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

  // 2. EMA Alignment & Slope Analysis
  const lastEma9 = indicators.ema9[n - 1];
  const lastEma21 = indicators.ema21[n - 1];
  const prevEma21 = indicators.ema21[Math.max(0, n - 5)];
  const lastMa50 = indicators.ma50[n - 1];

  const ema21Rising =
    lastEma21 !== null && prevEma21 !== null ? lastEma21 > prevEma21 : livePrice >= bars[Math.max(0, n - 5)].close;

  let emaAlignment: CandleTrendAnalysisResult['emaAlignment'] = 'MIXED';
  let emaScore = 0;

  if (lastEma9 !== null && lastEma21 !== null) {
    if (lastMa50 !== null) {
      if (livePrice >= lastEma21 && lastEma9 >= lastEma21 && lastEma21 >= lastMa50) {
        emaAlignment = 'BULLISH_ALIGNED';
        emaScore = 25;
      } else if (livePrice <= lastEma21 && lastEma9 <= lastEma21 && lastEma21 <= lastMa50) {
        emaAlignment = 'BEARISH_ALIGNED';
        emaScore = -25;
      } else if (livePrice > lastMa50 && (lastEma9 > lastEma21 || ema21Rising)) {
        emaAlignment = 'CROSSING_UP';
        emaScore = 14;
      } else if (livePrice < lastMa50 && (lastEma9 < lastEma21 || !ema21Rising)) {
        emaAlignment = 'CROSSING_DOWN';
        emaScore = -14;
      } else {
        emaScore = livePrice >= lastMa50 ? 6 : -6;
      }
    } else {
      if (livePrice >= lastEma9 && lastEma9 >= lastEma21) {
        emaAlignment = 'BULLISH_ALIGNED';
        emaScore = 22;
      } else if (livePrice <= lastEma9 && lastEma9 <= lastEma21) {
        emaAlignment = 'BEARISH_ALIGNED';
        emaScore = -22;
      } else {
        emaScore = livePrice >= lastEma21 ? 10 : -10;
      }
    }
  }

  // 3. Volume Proof (Impulse vs Pullback/Reversal Candle Volume)
  const latestVolMa = indicators.volMa20[n - 1];
  const recent4AvgVol =
    bars.slice(-4).reduce((acc, b) => acc + b.volume, 0) / Math.min(4, bars.length);
  const priorImpulseSlice = bars.slice(Math.max(0, n - 14), Math.max(1, n - 4));
  const priorAvgVol =
    priorImpulseSlice.length > 0
      ? priorImpulseSlice.reduce((acc, b) => acc + b.volume, 0) / priorImpulseSlice.length
      : recent4AvgVol;
  const volumeImpulseRatio =
    priorAvgVol > 0 ? Number((recent4AvgVol / priorAvgVol).toFixed(2)) : null;
  const currentBarVolRatio =
    latestVolMa && latestVolMa > 0 ? Number((lastBar.volume / latestVolMa).toFixed(2)) : null;

  let volumeBehavior: CandleTrendAnalysisResult['volumeBehavior'] = 'LOW_CONVICTION';
  let volumeScore = 0;

  const isRecentChoch = latestEvent && n - 1 - latestEvent.index <= 12;
  if (
    isRecentChoch &&
    (latestEvent.type === 'CHOCH_BULL' || latestEvent.type === 'CHOCH_BEAR') &&
    (latestEvent.volumeConfirmed || (currentBarVolRatio !== null && currentBarVolRatio >= 1.1))
  ) {
    volumeBehavior = 'REVERSAL_VOLUME_SPIKE';
    volumeScore = latestEvent.type === 'CHOCH_BULL' ? 15 : -15;
  } else if (volumeImpulseRatio !== null && volumeImpulseRatio < 0.92) {
    volumeBehavior = 'PULLBACK_WEAK_VOL';
    volumeScore = regime === 'bullish' ? 8 : -8;
  } else if (currentBarVolRatio !== null && currentBarVolRatio >= 1.15) {
    volumeBehavior = 'IMPULSE_SUPPORTED';
    volumeScore = lastBar.close >= lastBar.open ? 14 : -14;
  } else {
    volumeScore = lastBar.close >= lastBar.open ? 5 : -5;
  }

  // 4. Momentum (RSI14 + Divergence + MACD Histogram)
  const lastRsi = indicators.rsi14[n - 1];
  const lastMacd = indicators.macd.macdLine[n - 1];
  const lastMacdSig = indicators.macd.signalLine[n - 1];
  const lastHist = indicators.macd.histogram[n - 1];
  const prevHist = indicators.macd.histogram[Math.max(0, n - 2)];

  const macdBias: 'BULLISH' | 'BEARISH' =
    lastMacd !== null && lastMacdSig !== null
      ? lastMacd >= lastMacdSig
        ? 'BULLISH'
        : 'BEARISH'
      : lastHist !== null
      ? lastHist >= 0
        ? 'BULLISH'
        : 'BEARISH'
      : livePrice >= bars[Math.max(0, n - 3)].close
      ? 'BULLISH'
      : 'BEARISH';

  // RSI Divergence check across last 2 swing highs or last 2 swing lows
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
      hLast.price > hPrev.price * 1.003 &&
      rsiLast < rsiPrev - 3.5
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
      lLast.price < lPrev.price * 0.997 &&
      rsiLast > rsiPrev + 3.5
    ) {
      rsiDivergence = 'BULLISH_DIV';
    }
  }

  let momentumScore = 0;
  if (lastRsi !== null) {
    if (lastRsi >= 55) momentumScore += 8;
    else if (lastRsi >= 45) momentumScore += macdBias === 'BULLISH' ? 4 : -2;
    else momentumScore -= 8;
  }
  momentumScore += macdBias === 'BULLISH' ? 7 : -7;
  if (lastHist !== null && prevHist !== null) {
    momentumScore += lastHist > prevHist ? 3 : -3;
  }
  if (rsiDivergence === 'BEARISH_DIV') momentumScore -= 5;
  if (rsiDivergence === 'BULLISH_DIV') momentumScore += 5;
  momentumScore = Math.max(-15, Math.min(15, momentumScore));

  // 5. Structural Score + Retracement Depth vs Active Swing Leg
  const recentWindow = bars.slice(-Math.min(48, n));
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
    Math.max(0, Math.min(140, ((bullLegHigh - livePrice) / swingRangeBull) * 100)).toFixed(1)
  );
  const bearRetracementPct = Number(
    Math.max(0, Math.min(140, ((livePrice - bearLegLow) / swingRangeBear) * 100)).toFixed(1)
  );

  let structureScore = regime === 'bullish' ? 28 : -28;
  const latestHighLabel = recentHighSwing?.label ?? 'HH';
  const latestLowLabel = recentLowSwing?.label ?? 'HL';
  if (latestHighLabel === 'HH' && latestLowLabel === 'HL') {
    structureScore += 7;
  } else if (latestHighLabel === 'LH' && latestLowLabel === 'LL') {
    structureScore -= 7;
  }
  if (latestEvent?.type === 'CHOCH_BULL') structureScore += 6;
  if (latestEvent?.type === 'CHOCH_BEAR') structureScore -= 6;
  structureScore = Math.max(-35, Math.min(35, structureScore));

  const retracementScore =
    regime === 'bullish'
      ? bullRetracementPct <= 61.8
        ? 10
        : bullRetracementPct <= 78.6
        ? 3
        : -6
      : bearRetracementPct <= 61.8
      ? -10
      : bearRetracementPct <= 78.6
      ? -3
      : 6;

  const netScore = Math.max(
    -100,
    Math.min(100, structureScore + emaScore + volumeScore + momentumScore + retracementScore)
  );

  // Strict unambiguous primary verdict (no wishy-washy "neutral" dodge)
  const verdict: PrimaryTrendVerdict =
    netScore > 0
      ? 'BULLISH'
      : netScore < 0
      ? 'BEARISH'
      : livePrice >= (lastEma21 ?? lastBar.open)
      ? 'BULLISH'
      : 'BEARISH';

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

  // Phase Classification: Reversal (Ganti Trend) vs Correction (Koreksi) vs Critical Test vs Impulsive
  let phase: TrendPhaseKind = 'TREND_IMPULSIVE';
  const chochFresh =
    latestEvent &&
    n - 1 - latestEvent.index <= 14 &&
    ((verdict === 'BULLISH' && latestEvent.type === 'CHOCH_BULL') ||
      (verdict === 'BEARISH' && latestEvent.type === 'CHOCH_BEAR'));

  const absDistToInvalidation =
    invalidationDistancePct !== null ? Math.abs(invalidationDistancePct) : 99;

  if (chochFresh) {
    phase = 'REVERSAL_CONFIRMED';
  } else if (absDistToInvalidation <= 2.2 || retracementPct >= 72) {
    phase = 'CRITICAL_TEST';
  } else if (
    verdict === 'BULLISH' &&
    ((lastEma9 !== null && livePrice < lastEma9) || retracementPct >= 14) &&
    retracementPct < 72
  ) {
    phase = 'PULLBACK_CORRECTION';
  } else if (
    verdict === 'BEARISH' &&
    ((lastEma9 !== null && livePrice > lastEma9) || retracementPct >= 14) &&
    retracementPct < 72
  ) {
    phase = 'PULLBACK_CORRECTION';
  } else {
    phase = 'TREND_IMPULSIVE';
  }

  const confidencePct = Math.min(97, Math.max(54, Math.round(52 + Math.abs(netScore) * 0.45)));

  const invalidationLabel =
    verdict === 'BULLISH' ? 'Batas Bullish (HL)' : 'Batas Bearish (LH)';
  const continuationLabel =
    verdict === 'BULLISH' ? 'Target BOS (HH)' : 'Break BOS (LL)';

  const invText = invalidationPrice ? formatPrice(invalidationPrice) : '--';
  const contText = continuationPrice ? formatPrice(continuationPrice) : '--';

  let phaseLabel = '';
  let shortCallout = '';
  let antiBiasDirective = '';

  if (verdict === 'BULLISH') {
    if (phase === 'REVERSAL_CONFIRMED') {
      phaseLabel = 'GANTI TREND KE BULLISH (REVERSAL)';
      shortCallout = 'CHoCH ▲ Terkonfirmasi';
      antiBiasDirective = `Trend resmi GANTI KE BULLISH setelah candle mematahkan Lower High di ${contText} (CHoCH ▲). Bias bearish lama sudah patah selama harga bertahan di atas support HL ${invText}.`;
    } else if (phase === 'PULLBACK_CORRECTION') {
      phaseLabel = 'HANYA KOREKSI SEHAT · TREND TETAP BULLISH';
      shortCallout = 'Pullback Dalam Uptrend (Bukan Reversal)';
      antiBiasDirective = `Jangan terkecoh candle merah jangka pendek: penurunan ${retracementPct}% ini HANYA KOREKSI SEHAT selama harga tetap bertahan di atas batas struktural HL ${invText}. Baru berubah ke Bearish jika candle tutup di bawah ${invText}.`;
    } else if (phase === 'CRITICAL_TEST') {
      phaseLabel = 'UJI BATAS SUPPORT KRITIS (WASPADA)';
      shortCallout = 'Dekat Batas Invalidation HL';
      antiBiasDirective = `Harga menguji batas akhir Bullish di ${invText} (retracement ${retracementPct}%). Bertahan & memantul = lanjut Bullish menuju ${contText}; candle tutup menembus ke bawah ${invText} = sinyal CHoCH ▼ Ganti Trend ke Bearish.`;
    } else {
      phaseLabel = 'BULLISH IMPULSIF (LANJUT NAIK)';
      shortCallout = 'Struktur HH/HL Utuh';
      antiBiasDirective = `Struktur Bullish aktif (${latestHighLabel}/${latestLowLabel}) dengan harga berada di atas EMA utama. Tetap objektif: trend baru patah hanya jika harga jebol tutup di bawah ${invText}.`;
    }
  } else {
    if (phase === 'REVERSAL_CONFIRMED') {
      phaseLabel = 'GANTI TREND KE BEARISH (REVERSAL)';
      shortCallout = 'CHoCH ▼ Terkonfirmasi';
      antiBiasDirective = `Trend resmi GANTI KE BEARISH setelah candle menjebol Higher Low di ${invText} (CHoCH ▼). Jangan terjebak bias bullish lama sampai harga mampu merebut kembali di atas ${invText}.`;
    } else if (phase === 'PULLBACK_CORRECTION') {
      phaseLabel = 'HANYA PANTULAN KOREKSI · TREND TETAP BEARISH';
      shortCallout = 'Relief Bounce Dalam Downtrend (Awas Bull Trap)';
      antiBiasDirective = `Jangan terkecoh candle hijau sementara: pantulan ${retracementPct}% ini baru KOREKSI NAIK (Dead Cat Bounce) selama belum mampu tutup di atas resistance LH ${invText}. Baru ganti ke Bullish jika menembus ${invText}.`;
    } else if (phase === 'CRITICAL_TEST') {
      phaseLabel = 'UJI BATAS RESISTANCE KRITIS (WASPADA)';
      shortCallout = 'Dekat Batas Invalidation LH';
      antiBiasDirective = `Harga menekan batas atas Bearish di ${invText} (retracement ${retracementPct}%). Gagal tembus & ditolak = lanjut Bearish menuju ${contText}; candle tutup di atas ${invText} = CHoCH ▲ Ganti Trend ke Bullish.`;
    } else {
      phaseLabel = 'BEARISH IMPULSIF (LANJUT TURUN)';
      shortCallout = 'Struktur LH/LL Utuh';
      antiBiasDirective = `Struktur Bearish aktif (${latestHighLabel}/${latestLowLabel}) di bawah tekanan EMA. Jangan FOMO melawan arus kecuali candle berhasil break & tutup di atas ${invText}.`;
    }
  }

  // Build 5 explicit on-chart proof items
  const latestSwingsSummary = swingPoints
    .slice(-4)
    .map((s) => `${s.label} (${formatPrice(s.price)})`)
    .join(' → ');

  const eventProofText = latestEvent
    ? `${
        latestEvent.type === 'CHOCH_BULL'
          ? 'CHoCH ▲ Ganti Bullish'
          : latestEvent.type === 'CHOCH_BEAR'
          ? 'CHoCH ▼ Ganti Bearish'
          : latestEvent.type === 'BOS_BULL'
          ? 'BOS ▲ Lanjut Bullish'
          : 'BOS ▼ Lanjut Bearish'
      } @ ${formatPrice(latestEvent.brokenLevelPrice)}`
    : `${latestHighLabel}/${latestLowLabel} Aktif`;

  const emaMetric =
    lastEma9 !== null && lastEma21 !== null && lastMa50 !== null
      ? `EMA9 ${livePrice >= lastEma9 ? '▲' : '▼'} · EMA21 ${livePrice >= lastEma21 ? '▲' : '▼'} · MA50 ${livePrice >= lastMa50 ? '▲' : '▼'}`
      : lastEma21 !== null
      ? `Harga vs EMA21: ${livePrice >= lastEma21 ? 'Di Atas' : 'Di Bawah'}`
      : 'Menunggu bar EMA';

  const volMetric =
    volumeImpulseRatio !== null
      ? `Rasio Vol Wave ${volumeImpulseRatio.toFixed(2)}x${currentBarVolRatio !== null ? ` · Bar ${currentBarVolRatio.toFixed(2)}x VolMA` : ''}`
      : 'Volume Stabil';

  const momMetric = `${lastRsi !== null ? `RSI ${lastRsi.toFixed(1)}` : 'RSI --'} · MACD ${macdBias === 'BULLISH' ? 'Positif' : 'Negatif'}${
    rsiDivergence === 'BEARISH_DIV'
      ? ' · Bearish Div'
      : rsiDivergence === 'BULLISH_DIV'
      ? ' · Bullish Div'
      : ''
  }`;

  const retraceMetric = `Retrace ${retracementPct}% ${
    retracementPct <= 38.2
      ? '(Dangkal)'
      : retracementPct <= 61.8
      ? '(Golden Zone 0.382–0.618)'
      : retracementPct <= 78.6
      ? '(Dalam / Uji 0.786)'
      : '(Patah Struktur >78.6%)'
  }`;

  const evidences: TrendProofFactor[] = [
    {
      id: 'structure',
      title: 'Struktur Swing & BOS/CHoCH',
      signal: verdict,
      metricText: eventProofText,
      explanation: latestSwingsSummary
        ? `Urutan swing di chart: ${latestSwingsSummary}.`
        : 'Memantau pembentukan swing high/low terbaru.',
    },
    {
      id: 'ema',
      title: 'Posisi Harga vs EMA 9 / 21 / MA50',
      signal:
        emaAlignment === 'BULLISH_ALIGNED' || emaAlignment === 'CROSSING_UP'
          ? 'BULLISH'
          : emaAlignment === 'BEARISH_ALIGNED' || emaAlignment === 'CROSSING_DOWN'
          ? 'BEARISH'
          : 'KOREKSI',
      metricText: emaMetric,
      explanation:
        emaAlignment === 'BULLISH_ALIGNED'
          ? 'Harga & EMA jangka pendek tersusun rapi di atas MA50 (struktur naik solid).'
          : emaAlignment === 'BEARISH_ALIGNED'
          ? 'Harga tertekan di bawah EMA21 & MA50 (tekanan distribusi dominan).'
          : phase === 'PULLBACK_CORRECTION'
          ? 'Harga sempat menyentuh/melampaui EMA9 sementara tanpa mematahkan struktur utama.'
          : 'EMA sedang bersilangan mengonfirmasi transisi momentum.',
    },
    {
      id: 'volume',
      title: 'Validasi Volume (Koreksi vs Reversal)',
      signal:
        volumeBehavior === 'PULLBACK_WEAK_VOL'
          ? 'KOREKSI'
          : volumeScore >= 0
          ? 'BULLISH'
          : 'BEARISH',
      metricText: volMetric,
      explanation:
        volumeBehavior === 'REVERSAL_VOLUME_SPIKE'
          ? 'Patah struktur CHoCH disertai lonjakan volume nyata — konfirmasi perpindahan kendali.'
          : volumeBehavior === 'PULLBACK_WEAK_VOL'
          ? 'Volume saat counter-move mengecil (<0.92x wave impuls sebelumnya), tanda hanya koreksi sehat.'
          : volumeBehavior === 'IMPULSE_SUPPORTED'
          ? 'Volume mengembang searah candle dominan (>1.15x VolMA20).'
          : 'Volume moderat; ikuti batas invalidation di garis chart.',
    },
    {
      id: 'momentum',
      title: 'RSI(14), Divergensi & MACD',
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
          ? 'Terdeteksi Bearish Divergence (harga cetak puncak lebih tinggi, RSI melemah) — waspada koreksi dalam/reversal.'
          : rsiDivergence === 'BULLISH_DIV'
          ? 'Terdeteksi Bullish Divergence (harga cetak lembah lebih rendah, RSI menguat) — sinyal awal pembalikan naik.'
          : macdBias === 'BULLISH'
          ? 'MACD di atas Signal Line menjaga momentum dorongan naik.'
          : 'MACD berada di bawah Signal Line menandakan tekanan jual masih dominan.',
    },
    {
      id: 'retracement',
      title: 'Kedalaman Retracement Fibonacci',
      signal:
        phase === 'PULLBACK_CORRECTION'
          ? 'KOREKSI'
          : retracementPct <= 61.8
          ? verdict
          : verdict === 'BULLISH'
          ? 'BEARISH'
          : 'BULLISH',
      metricText: retraceMetric,
      explanation:
        retracementPct <= 61.8
          ? `Retracement masih di area sehat (${retracementPct}% <= 61.8%) terhadap batas ${invText}.`
          : `Retracement dalam (${retracementPct}%) mendekati batas pembatalan ${invText}.`,
    },
  ];

  const chartProofSummary = `Garis chart aktif: ${invalidationLabel} di ${invText} & ${continuationLabel} di ${contText}${
    latestEvent ? ` · Event terakhir: ${eventProofText}` : ''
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
 * Fast multi-timeframe + priceHistory structural bias classifier for Market Scanner Inspector
 * before the full candlestick modal is opened.
 */
export function analyzeMarketTokenTrendBias(token: SolanaTokenMarket): QuickTokenTrendVerdict {
  const sig = token.smartEntrySignal;
  const hist = (token.priceHistory ?? []).filter((p) => Number.isFinite(p) && p > 0);

  let score = 0;
  const checkpoints: string[] = [];

  // 1. Multi-timeframe directional alignment (5m, 1h, 6h, 24h)
  if (token.priceChange1h > 2) score += 20;
  else if (token.priceChange1h < -2) score -= 20;

  if (token.priceChange6h > 3) score += 22;
  else if (token.priceChange6h < -3) score -= 22;

  if (token.priceChange24h > 4) score += 18;
  else if (token.priceChange24h < -4) score -= 18;

  // 2. PriceHistory ZigZag check (higher low vs lower high)
  if (hist.length >= 6) {
    const mid = Math.floor(hist.length / 2);
    const firstMin = Math.min(...hist.slice(0, mid));
    const secondMin = Math.min(...hist.slice(mid));
    const firstMax = Math.max(...hist.slice(0, mid));
    const secondMax = Math.max(...hist.slice(mid));
    if (secondMin > firstMin && secondMax >= firstMax) {
      score += 18;
      checkpoints.push('Kurva membentuk HH/HL');
    } else if (secondMax < firstMax && secondMin <= firstMin) {
      score -= 18;
      checkpoints.push('Kurva membentuk LH/LL');
    } else if (secondMax > firstMax && token.priceChange5m < 0) {
      score += 8;
      checkpoints.push('Retrace dari puncak baru');
    }
  }

  // 3. Orderflow buy ratio & 5m txns
  const total5mTx = (token.txns5mBuys ?? 0) + (token.txns5mSells ?? 0);
  const buyPct5m = total5mTx > 0 ? (token.txns5mBuys / total5mTx) * 100 : token.buyRatio1h;
  if (token.buyRatio1h >= 54 && buyPct5m >= 50) {
    score += 14;
    checkpoints.push(`Buy ratio ${token.buyRatio1h.toFixed(0)}% dominan`);
  } else if (token.buyRatio1h <= 46 && buyPct5m <= 48) {
    score -= 14;
    checkpoints.push(`Sell pressure ${(100 - token.buyRatio1h).toFixed(0)}% dominan`);
  }

  // 4. Server technical signal if present
  if (sig) {
    if (sig.rsi14 >= 52 && !sig.isOverbought) score += 8;
    else if (sig.rsi14 < 45 && !sig.isOversold) score -= 8;

    if (sig.atSupportDemand && token.priceChange1h >= -2) {
      score += 10;
      checkpoints.push('Bertahan di zona support/demand');
    }

    if (sig.smartEntryScore >= 65) score += 8;
    else if (sig.smartEntryScore <= 35) score -= 8;
  }

  const verdict: PrimaryTrendVerdict =
    score > 0 ? 'BULLISH' : score < 0 ? 'BEARISH' : token.priceChange1h >= 0 ? 'BULLISH' : 'BEARISH';

  // Detect Correction vs Reversal
  let phase: TrendPhaseKind = 'TREND_IMPULSIVE';
  let phaseLabel = verdict === 'BULLISH' ? 'BULLISH LANJUT' : 'BEARISH LANJUT';
  let summary = '';

  if (verdict === 'BULLISH') {
    if (token.priceChange24h < -8 && token.priceChange1h > 4 && buyPct5m >= 56) {
      phase = 'REVERSAL_CONFIRMED';
      phaseLabel = 'INDIKASI GANTI KE BULLISH';
      summary = `Momentum 1j (${token.priceChange1h >= 0 ? '+' : ''}${token.priceChange1h.toFixed(1)}%) membalikkan tren turun 24j dengan rasio beli ${buyPct5m.toFixed(0)}%. Buka chart candlestick untuk konfirmasi CHoCH ▲.`;
    } else if (token.priceChange5m < -0.8 || (token.priceChange1h < 0 && token.priceChange6h > 5)) {
      phase = 'PULLBACK_CORRECTION';
      phaseLabel = 'HANYA KOREKSI · TREND BULLISH';
      summary = `Penurunan 5m/1j ini masih tergolong koreksi wajar di dalam struktur naik 6j (+${token.priceChange6h.toFixed(1)}%). Cek garis Batas Bullish (HL) di chart untuk pastikan tidak jebol.`;
    } else {
      phase = 'TREND_IMPULSIVE';
      phaseLabel = 'BULLISH TERKONFIRMASI';
      summary = `Aliran beli (${token.buyRatio1h.toFixed(0)}%) dan struktur timeframe selaras mengarah naik.`;
    }
  } else {
    if (token.priceChange24h > 10 && token.priceChange1h < -4 && buyPct5m <= 46) {
      phase = 'REVERSAL_CONFIRMED';
      phaseLabel = 'INDIKASI GANTI KE BEARISH';
      summary = `Tekanan jual 1j (${token.priceChange1h.toFixed(1)}%) mulai mematahkan reli 24j. Buka chart candlestick untuk cek penembusan CHoCH ▼.`;
    } else if (token.priceChange5m > 0.8 || (token.priceChange1h > 1.5 && token.priceChange6h < -5)) {
      phase = 'PULLBACK_CORRECTION';
      phaseLabel = 'PANTULAN KOREKSI · TREND BEARISH';
      summary = `Kenaikan pendek 5m/1j ini rawan Dead Cat Bounce di dalam tren turun 6j (${token.priceChange6h.toFixed(1)}%). Jangan terjebak bias bullish sebelum LH di chart ditembus.`;
    } else {
      phase = 'TREND_IMPULSIVE';
      phaseLabel = 'BEARISH TERKONFIRMASI';
      summary = `Tekanan jual (${(100 - token.buyRatio1h).toFixed(0)}%) & momentum multi-timeframe masih turun.`;
    }
  }

  if (sig?.supportPrice && sig.supportPrice > 0) {
    checkpoints.push(`Support kunci ${formatPrice(sig.supportPrice)}`);
  }
  if (sig?.resistancePrice && sig.resistancePrice > 0) {
    checkpoints.push(`Resistance ${formatPrice(sig.resistancePrice)}`);
  }

  const confidencePct = Math.min(94, Math.max(55, Math.round(52 + Math.abs(score) * 0.42)));

  return {
    verdict,
    phase,
    phaseLabel,
    confidencePct,
    summary,
    keyCheckpoints: checkpoints.slice(0, 3),
  };
}

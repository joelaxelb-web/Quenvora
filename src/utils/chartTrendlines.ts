export interface TrendlineCandleInput {
  timeSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface TrendlinePoint {
  time: number;
  value: number;
}

export type TrendlineSlopeBias = 'Rising' | 'Falling' | 'Flat';

export interface ShortTermTrendlineSegment {
  points: TrendlinePoint[];
  anchor1TimeSec: number;
  anchor1Price: number;
  anchor2TimeSec: number;
  anchor2Price: number;
  projectedLatestPrice: number;
  bias: TrendlineSlopeBias;
  changePct: number;
}

export interface ComputedShortTermTrendlines {
  resistance: ShortTermTrendlineSegment | null;
  support: ShortTermTrendlineSegment | null;
}

function classifySlopeBias(p1: number, p2: number): { bias: TrendlineSlopeBias; changePct: number } {
  if (!Number.isFinite(p1) || p1 <= 0 || !Number.isFinite(p2)) {
    return { bias: 'Flat', changePct: 0 };
  }
  const changePct = ((p2 - p1) / p1) * 100;
  if (changePct > 0.35) return { bias: 'Rising', changePct };
  if (changePct < -0.35) return { bias: 'Falling', changePct };
  return { bias: 'Flat', changePct };
}

function findPivotHighIndices(bars: TrendlineCandleInput[], wing: number): number[] {
  const out: number[] = [];
  for (let i = wing; i < bars.length - wing; i++) {
    const h = bars[i].high;
    let isPivot = true;
    for (let k = 1; k <= wing; k++) {
      if (h < bars[i - k].high || h < bars[i + k].high) {
        isPivot = false;
        break;
      }
    }
    if (isPivot) out.push(i);
  }
  return out;
}

function findPivotLowIndices(bars: TrendlineCandleInput[], wing: number): number[] {
  const out: number[] = [];
  for (let i = wing; i < bars.length - wing; i++) {
    const l = bars[i].low;
    let isPivot = true;
    for (let k = 1; k <= wing; k++) {
      if (l > bars[i - k].low || l > bars[i + k].low) {
        isPivot = false;
        break;
      }
    }
    if (isPivot) out.push(i);
  }
  return out;
}

function buildCollinearTrendlineSegment(
  bars: TrendlineCandleInput[],
  idx1: number,
  idx2: number,
  priceKey: 'high' | 'low',
  windowFloor: number,
  windowCap: number
): ShortTermTrendlineSegment | null {
  if (idx1 < 0 || idx2 <= idx1 || idx2 >= bars.length) return null;
  const b1 = bars[idx1];
  const b2 = bars[idx2];
  const t1 = b1.timeSec;
  const t2 = b2.timeSec;
  const p1 = b1[priceKey];
  const p2 = b2[priceKey];
  if (!Number.isFinite(p1) || !Number.isFinite(p2) || p1 <= 0 || p2 <= 0 || t2 <= t1) {
    return null;
  }

  const slope = (p2 - p1) / (t2 - t1);
  const lastTimeSec = bars[bars.length - 1].timeSec;
  const prevTimeSec = bars.length >= 2 ? bars[bars.length - 2].timeSec : lastTimeSec - 60;
  const stepSec = Math.max(60, lastTimeSec - prevTimeSec || 60);
  const targetEndSec = lastTimeSec + stepSec * 3;

  const yAtLast = p2 + slope * Math.max(0, lastTimeSec - t2);
  const yAtExtend = p2 + slope * Math.max(0, targetEndSec - t2);

  const points: TrendlinePoint[] = [{ time: t1, value: p1 }];
  if (t2 > t1) {
    points.push({ time: t2, value: p2 });
  }

  let projectedLatestPrice = yAtLast;
  if (targetEndSec > t2 && yAtExtend >= windowFloor && yAtExtend <= windowCap) {
    points.push({ time: targetEndSec, value: yAtExtend });
  } else if (lastTimeSec > t2 && yAtLast >= windowFloor && yAtLast <= windowCap) {
    points.push({ time: lastTimeSec, value: yAtLast });
  } else {
    projectedLatestPrice = Math.min(windowCap, Math.max(windowFloor, yAtLast));
  }

  const { bias, changePct } = classifySlopeBias(p1, p2);
  return {
    points,
    anchor1TimeSec: t1,
    anchor1Price: p1,
    anchor2TimeSec: t2,
    anchor2Price: p2,
    projectedLatestPrice,
    bias,
    changePct,
  };
}

/**
 * Automatically detects recent short-term swing highs (resistance trendline)
 * and short-term swing lows (support trendline) from OHLC candles.
 */
export function computeShortTermTrendlines(
  candles: TrendlineCandleInput[],
  lookbackBars = 42
): ComputedShortTermTrendlines {
  if (candles.length < 6) {
    return { resistance: null, support: null };
  }

  const slice = candles.slice(-Math.min(candles.length, lookbackBars));
  const n = slice.length;

  let windowMaxHigh = -Infinity;
  let windowMinLow = Infinity;
  for (const c of slice) {
    if (c.high > windowMaxHigh) windowMaxHigh = c.high;
    if (c.low < windowMinLow) windowMinLow = c.low;
  }
  const range = Math.max(1e-12, windowMaxHigh - windowMinLow);
  const windowCap = windowMaxHigh + range * 0.25;
  const windowFloor = Math.max(1e-12, windowMinLow - range * 0.25);

  // 1. Resistance Trendline (Recent Short-Term Highs)
  let highPivots = findPivotHighIndices(slice, 2);
  if (highPivots.length < 2) {
    highPivots = findPivotHighIndices(slice, 1);
  }

  let hIdx1 = -1;
  let hIdx2 = -1;
  if (highPivots.length >= 2) {
    hIdx2 = highPivots[highPivots.length - 1];
    // Prefer an earlier pivot at least 3 bars prior that gives a clean outer envelope
    const earlier = highPivots.filter((idx) => hIdx2 - idx >= 3);
    if (earlier.length > 0) {
      // Pick the most prominent high among the recent earlier pivots
      hIdx1 = earlier.reduce((best, idx) =>
        slice[idx].high >= slice[best].high ? idx : best
      , earlier[0]);
    } else {
      hIdx1 = highPivots[highPivots.length - 2];
    }
  } else {
    const mid = Math.floor(n / 2);
    let leftBest = 0;
    for (let i = 1; i < mid; i++) {
      if (slice[i].high > slice[leftBest].high) leftBest = i;
    }
    let rightBest = mid;
    for (let i = mid + 1; i < n; i++) {
      if (slice[i].high > slice[rightBest].high) rightBest = i;
    }
    if (rightBest - leftBest >= 2) {
      hIdx1 = leftBest;
      hIdx2 = rightBest;
    }
  }

  // 2. Support Trendline (Recent Short-Term Lows)
  let lowPivots = findPivotLowIndices(slice, 2);
  if (lowPivots.length < 2) {
    lowPivots = findPivotLowIndices(slice, 1);
  }

  let lIdx1 = -1;
  let lIdx2 = -1;
  if (lowPivots.length >= 2) {
    lIdx2 = lowPivots[lowPivots.length - 1];
    const earlier = lowPivots.filter((idx) => lIdx2 - idx >= 3);
    if (earlier.length > 0) {
      lIdx1 = earlier.reduce((best, idx) =>
        slice[idx].low <= slice[best].low ? idx : best
      , earlier[0]);
    } else {
      lIdx1 = lowPivots[lowPivots.length - 2];
    }
  } else {
    const mid = Math.floor(n / 2);
    let leftBest = 0;
    for (let i = 1; i < mid; i++) {
      if (slice[i].low < slice[leftBest].low) leftBest = i;
    }
    let rightBest = mid;
    for (let i = mid + 1; i < n; i++) {
      if (slice[i].low < slice[rightBest].low) rightBest = i;
    }
    if (rightBest - leftBest >= 2) {
      lIdx1 = leftBest;
      lIdx2 = rightBest;
    }
  }

  let resistance = buildCollinearTrendlineSegment(
    slice,
    hIdx1,
    hIdx2,
    'high',
    windowFloor,
    windowCap
  );
  let support = buildCollinearTrendlineSegment(
    slice,
    lIdx1,
    lIdx2,
    'low',
    windowFloor,
    windowCap
  );

  const lastBar = slice[n - 1];
  // Prevent crossed trendlines or steep extrapolated support sitting above current price
  if (
    support &&
    ((resistance && support.projectedLatestPrice >= resistance.projectedLatestPrice * 0.996) ||
      support.projectedLatestPrice > lastBar.high * 1.03)
  ) {
    if (lowPivots.length >= 2) {
      const altIdx1 = lowPivots[lowPivots.length - 2];
      const altIdx2 = lowPivots[lowPivots.length - 1];
      const altSupport = buildCollinearTrendlineSegment(
        slice,
        altIdx1,
        altIdx2,
        'low',
        windowFloor,
        windowCap
      );
      if (
        altSupport &&
        altSupport.projectedLatestPrice <= lastBar.high * 1.02 &&
        (!resistance || altSupport.projectedLatestPrice < resistance.projectedLatestPrice * 0.995)
      ) {
        support = altSupport;
      } else {
        support = null;
      }
    } else {
      support = null;
    }
  }

  if (
    resistance &&
    ((support && resistance.projectedLatestPrice <= support.projectedLatestPrice * 1.004) ||
      resistance.projectedLatestPrice < lastBar.low * 0.97)
  ) {
    if (highPivots.length >= 2) {
      const altIdx1 = highPivots[highPivots.length - 2];
      const altIdx2 = highPivots[highPivots.length - 1];
      const altResistance = buildCollinearTrendlineSegment(
        slice,
        altIdx1,
        altIdx2,
        'high',
        windowFloor,
        windowCap
      );
      if (
        altResistance &&
        altResistance.projectedLatestPrice >= lastBar.low * 0.98 &&
        (!support || altResistance.projectedLatestPrice > support.projectedLatestPrice * 1.005)
      ) {
        resistance = altResistance;
      } else {
        resistance = null;
      }
    } else {
      resistance = null;
    }
  }

  return { resistance, support };
}

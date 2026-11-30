import type { OhlcvCandle } from '../types/solana';

export type PivotMethod = 'classic' | 'fibonacci' | 'camarilla' | 'woodie';

export interface PivotPointLevels {
  method: PivotMethod;
  high: number;
  low: number;
  close: number;
  p: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
}

export function calculatePivotPoints(params: {
  high: number;
  low: number;
  close: number;
  method: PivotMethod;
}): PivotPointLevels | null {
  const { high, low, close, method } = params;
  if (
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close) ||
    high <= 0 ||
    low <= 0 ||
    close <= 0
  ) {
    return null;
  }

  const h = Math.max(high, low);
  const l = Math.min(high, low);
  const c = Math.min(Math.max(close, l), h);
  const range = Math.max(h - l, c * 0.0001);

  if (method === 'fibonacci') {
    const p = (h + l + c) / 3;
    return {
      method,
      high: h,
      low: l,
      close: c,
      p,
      r1: p + 0.382 * range,
      r2: p + 0.618 * range,
      r3: p + 1.0 * range,
      s1: Math.max(0, p - 0.382 * range),
      s2: Math.max(0, p - 0.618 * range),
      s3: Math.max(0, p - 1.0 * range),
    };
  }

  if (method === 'camarilla') {
    const p = (h + l + c) / 3;
    return {
      method,
      high: h,
      low: l,
      close: c,
      p,
      r1: c + (range * 1.1) / 12,
      r2: c + (range * 1.1) / 6,
      r3: c + (range * 1.1) / 4,
      s1: Math.max(0, c - (range * 1.1) / 12),
      s2: Math.max(0, c - (range * 1.1) / 6),
      s3: Math.max(0, c - (range * 1.1) / 4),
    };
  }

  if (method === 'woodie') {
    const p = (h + l + 2 * c) / 4;
    return {
      method,
      high: h,
      low: l,
      close: c,
      p,
      r1: 2 * p - l,
      r2: p + range,
      r3: h + 2 * (p - l),
      s1: Math.max(0, 2 * p - h),
      s2: Math.max(0, p - range),
      s3: Math.max(0, l - 2 * (h - p)),
    };
  }

  // Standard (Classic) Pivot Point
  const p = (h + l + c) / 3;
  return {
    method: 'classic',
    high: h,
    low: l,
    close: c,
    p,
    r1: 2 * p - l,
    r2: p + range,
    r3: h + 2 * (p - l),
    s1: Math.max(0, 2 * p - h),
    s2: Math.max(0, p - range),
    s3: Math.max(0, l - 2 * (h - p)),
  };
}

export function deriveDailyOhlcFromCandles(
  dailyCandles: OhlcvCandle[],
  fallbackCandles: OhlcvCandle[],
  currentPrice: number
): { high: number; low: number; close: number; sourceLabel: string } {
  const sortedDaily = [...dailyCandles].sort((a, b) => a.timestamp - b.timestamp);
  if (sortedDaily.length >= 2) {
    // Use previous completed daily session candle for true daily pivot levels
    const prev = sortedDaily[sortedDaily.length - 2];
    if (prev.high > 0 && prev.low > 0 && prev.close > 0) {
      return {
        high: prev.high,
        low: prev.low,
        close: prev.close,
        sourceLabel: 'Candle Harian Sebelumnya (1D)',
      };
    }
  }

  if (sortedDaily.length === 1) {
    const only = sortedDaily[0];
    if (only.high > 0 && only.low > 0 && only.close > 0) {
      return {
        high: only.high,
        low: only.low,
        close: only.close,
        sourceLabel: 'Candle Harian Aktif (1D)',
      };
    }
  }

  if (fallbackCandles.length > 0) {
    const windowCandles = fallbackCandles.slice(-24);
    let high = -Infinity;
    let low = Infinity;
    for (const c of windowCandles) {
      if (c.high > high) high = c.high;
      if (c.low > 0 && c.low < low) low = c.low;
    }
    const close = windowCandles[windowCandles.length - 1]?.close || currentPrice;
    if (Number.isFinite(high) && Number.isFinite(low) && high > 0 && low > 0 && close > 0) {
      return {
        high,
        low,
        close,
        sourceLabel: 'Agregasi 24 Bar Terakhir',
      };
    }
  }

  const safePrice = currentPrice > 0 ? currentPrice : 1;
  return {
    high: safePrice * 1.08,
    low: safePrice * 0.92,
    close: safePrice,
    sourceLabel: 'Estimasi Range Harian',
  };
}

import type { TradeExpectancyMetrics } from '../types/solana';

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function estimateSolanaRoundTripCostPct(liquidityUsd: number): number {
  // Base Solana DEX swap fee (0.25% x 2 = 0.50%) + priority/Jito tip (~0.12%)
  const baseFeePct = 0.62;
  // Pool slippage impact for a typical 0.5–2 SOL entry based on real pool liquidity
  let slippagePct = 0.25;
  if (liquidityUsd <= 0) {
    slippagePct = 1.85;
  } else if (liquidityUsd < 8_000) {
    slippagePct = 2.15;
  } else if (liquidityUsd < 20_000) {
    slippagePct = 1.45;
  } else if (liquidityUsd < 50_000) {
    slippagePct = 0.95;
  } else if (liquidityUsd < 150_000) {
    slippagePct = 0.55;
  }
  return Number((baseFeePct + slippagePct).toFixed(2));
}

export interface CalculateExpectancyInput {
  priceUsd: number;
  pw: number;
  wPct?: number;
  lPct?: number;
  cPct?: number;
  liquidityUsd?: number;
  tpOptimalPct?: number;
}

export function calculateTradeExpectancy(
  input: CalculateExpectancyInput
): TradeExpectancyMetrics {
  const price = Number.isFinite(input.priceUsd) && input.priceUsd > 0 ? input.priceUsd : 0;
  const pw = Number(clamp(input.pw, 0.12, 0.88).toFixed(4));
  const pl = Number((1 - pw).toFixed(4));

  // Enforce strict target profit band: minimal 25%, maksimal 50%
  const tpMinPct = 25;
  const tpMaxPct = 50;
  const wPct = Number(clamp(input.wPct ?? 35, tpMinPct, tpMaxPct).toFixed(1));
  const tpOptimalPct = Number(
    clamp(input.tpOptimalPct ?? Math.max(wPct, 35), tpMinPct, tpMaxPct).toFixed(1)
  );
  const lPct = Number(clamp(input.lPct ?? 9, 4, 22).toFixed(1));
  const cPct = Number(
    clamp(
      input.cPct ?? estimateSolanaRoundTripCostPct(input.liquidityUsd ?? 25_000),
      0.4,
      8.0
    ).toFixed(2)
  );

  // Core formula: E = (Pw × W) - (Pl × L) - C
  const expectedPct = Number((pw * wPct - pl * lPct - cPct).toFixed(2));
  const denominator = Math.max(0.1, pl * lPct + cPct);
  const profitFactor = Number(((pw * wPct) / denominator).toFixed(2));

  const tradesForDaily25 = expectedPct > 0 ? Math.max(1, Math.ceil(25 / expectedPct)) : null;
  const projectedDaily2TradesPct = Number((expectedPct * 2).toFixed(2));
  const meetsDaily25Rule =
    expectedPct >= 10.0 && pw >= 0.52 && cPct <= 6.5;

  const evGrade: TradeExpectancyMetrics['evGrade'] = meetsDaily25Rule
    ? 'Strong EV (+25%/Day Ready)'
    : expectedPct > 0
    ? 'Positive EV'
    : 'Weak EV / Skip';

  return {
    pw,
    pl,
    wPct,
    lPct,
    cPct,
    expectedPct,
    profitFactor,
    tpMinPct,
    tpMaxPct,
    tpOptimalPct,
    slPct: lPct,
    target25PriceUsd: price > 0 ? price * 1.25 : 0,
    target50PriceUsd: price > 0 ? price * 1.5 : 0,
    targetOptimalPriceUsd: price > 0 ? price * (1 + tpOptimalPct / 100) : 0,
    stopLossPriceUsd: price > 0 ? price * (1 - lPct / 100) : 0,
    tradesForDaily25,
    projectedDaily2TradesPct,
    meetsDaily25Rule,
    evGrade,
  };
}

export interface CoinExpectancyInput {
  priceUsd: number;
  liquidityUsd: number;
  marketCap?: number;
  buyPressurePct?: number;
  rugSafetyScore?: number;
  mintAuthorityRenounced?: boolean;
  freezeAuthorityDisabled?: boolean;
  devDumpDetected?: boolean;
  top10HoldersPct?: number | null;
  priceChange5m?: number;
  priceChange1h?: number;
  priceChange24h?: number;
  pairAgeHours?: number | null;
  buyRatio5m?: number;
  volume1h?: number;
  whaleWinRatePct?: number;
  whaleTrackScore?: number;
  repeatWhaleCount?: number;
  slPctOverride?: number;
  tp1PctOverride?: number;
  tp2PctOverride?: number;
  cPctOverride?: number;
}

export function evaluateCoinExpectancyProfile(
  coin: CoinExpectancyInput
): TradeExpectancyMetrics {
  const buyPct = coin.buyPressurePct ?? 50;
  const buy5m = coin.buyRatio5m ?? buyPct;
  const safety = coin.rugSafetyScore ?? 60;
  const mcap = coin.marketCap ?? 0;
  const chg5m = coin.priceChange5m ?? 0;
  const chg1h = coin.priceChange1h ?? 0;
  const chg24h = coin.priceChange24h ?? 0;

  // Calibrate win probability (Pw) strictly from on-chain safety, buy pressure & smart money track record
  let pw = 0.34;
  if (safety >= 82) pw += 0.14;
  else if (safety >= 72) pw += 0.10;
  else if (safety >= 60) pw += 0.05;
  else pw -= 0.08;

  if (coin.mintAuthorityRenounced) pw += 0.04;
  else pw -= 0.12;

  if (coin.freezeAuthorityDisabled) pw += 0.03;
  else pw -= 0.10;

  if (coin.devDumpDetected) pw -= 0.24;

  if (buyPct >= 64) pw += 0.10;
  else if (buyPct >= 56) pw += 0.06;
  else if (buyPct >= 50) pw += 0.02;
  else pw -= 0.08;

  if (typeof coin.whaleWinRatePct === 'number' && coin.whaleWinRatePct > 0) {
    if (coin.whaleWinRatePct >= 70) pw += 0.09;
    else if (coin.whaleWinRatePct >= 60) pw += 0.05;
  } else if ((coin.whaleTrackScore ?? 0) >= 70) {
    pw += 0.07;
  } else if ((coin.repeatWhaleCount ?? 0) >= 2) {
    pw += 0.06;
  }

  if (coin.liquidityUsd >= 20_000) pw += 0.03;
  else if (coin.liquidityUsd > 0 && coin.liquidityUsd < 5_000) pw -= 0.08;

  if (typeof coin.top10HoldersPct === 'number' && coin.top10HoldersPct > 55) {
    pw -= 0.07;
  }

  // Favor fresh 5m/1h rising momentum; penalize falling knives or overextended blow-off tops
  if (chg5m >= 0.5 && chg5m <= 25 && buy5m >= 54) pw += 0.03;
  else if (chg5m <= -2.0) pw -= 0.06;

  const isOver24h = coin.pairAgeHours === undefined || coin.pairAgeHours === null || coin.pairAgeHours > 24;
  if (chg1h > 75 || (isOver24h && chg24h > 250)) pw -= 0.10;
  else if (chg1h >= 1.5 && chg1h <= 45) pw += 0.03;

  // Calibrate W strictly within [25%, 50%] (blended TP1=25%..32% and TP2=36%..50%)
  const tp1 = clamp(coin.tp1PctOverride ?? 25, 25, 35);
  let tp2 = coin.tp2PctOverride;
  if (tp2 === undefined) {
    if (mcap > 0 && mcap <= 1_500_000 && buyPct >= 58 && chg1h <= 35 && !coin.devDumpDetected) {
      tp2 = 48;
    } else if (mcap > 0 && mcap <= 5_000_000 && buyPct >= 54 && chg1h <= 55) {
      tp2 = 42;
    } else {
      tp2 = 35;
    }
  }
  tp2 = clamp(tp2, 25, 50);

  // Average realized Win W% assuming 50% scale-out at TP1 (+25%+) and 50% at TP2 (up to +50%)
  const wPct = clamp((tp1 + tp2) / 2, 25, 50);

  // Calibrate Stop-Loss L% tightly so R:R remains favorable (8%–12% default)
  const lPct =
    coin.slPctOverride ??
    (coin.liquidityUsd >= 30_000 ? 8.5 : coin.liquidityUsd >= 12_000 ? 9.5 : 11.0);

  const cPct =
    coin.cPctOverride !== undefined
      ? clamp(coin.cPctOverride, 0.4, 8.0)
      : estimateSolanaRoundTripCostPct(coin.liquidityUsd);

  return calculateTradeExpectancy({
    priceUsd: coin.priceUsd,
    pw,
    wPct,
    lPct,
    cPct,
    liquidityUsd: coin.liquidityUsd,
    tpOptimalPct: tp2,
  });
}

export interface StrategyNotificationValidationInput {
  winRatePct: number;
  takeProfitPct: number;
  stopLossPct: number;
  liquidityUsd?: number;
  cPctOverride?: number;
  priceUsd?: number;
}

export interface StrategyNotificationValidationResult {
  isValid: boolean;
  inTargetBand25to50: boolean;
  pw: number;
  pl: number;
  wPct: number;
  lPct: number;
  cPct: number;
  expectedPct: number;
  profitFactor: number;
  tradesForDaily25: number | null;
  reason: string;
  metrics: TradeExpectancyMetrics;
}

export function validateStrategyNotificationExpectancy(
  input: StrategyNotificationValidationInput
): StrategyNotificationValidationResult {
  const pw = Number(clamp((input.winRatePct || 50) / 100, 0.12, 0.92).toFixed(4));
  const pl = Number((1 - pw).toFixed(4));
  const rawW = Number((input.takeProfitPct || 0).toFixed(1));
  const rawL = Number(clamp(input.stopLossPct || 8, 1, 50).toFixed(1));
  const cPct = Number(
    clamp(
      input.cPctOverride ?? estimateSolanaRoundTripCostPct(input.liquidityUsd ?? 25_000),
      0.4,
      6.0
    ).toFixed(2)
  );

  // Raw Expectancy E = (Pw * W) - (Pl * L) - C using actual strategy TP & SL
  const expectedPct = Number((pw * rawW - pl * rawL - cPct).toFixed(2));
  const denominator = Math.max(0.1, pl * rawL + cPct);
  const profitFactor = Number(((pw * rawW) / denominator).toFixed(2));
  const inTargetBand25to50 = rawW >= 25 && rawW <= 50;
  const tradesForDaily25 = expectedPct > 0 ? Math.max(1, Math.ceil(25 / expectedPct)) : null;

  const metrics = calculateTradeExpectancy({
    priceUsd: input.priceUsd ?? 1,
    pw,
    wPct: clamp(rawW, 25, 50),
    lPct: clamp(rawL, 4, 22),
    cPct,
    liquidityUsd: input.liquidityUsd ?? 25_000,
    tpOptimalPct: clamp(rawW, 25, 50),
  });

  let reason = 'Passed EV+ validation · Ready to send notification';
  if (!inTargetBand25to50) {
    reason = `TP target (+${rawW}%) is outside the required 25%–50% range`;
  } else if (expectedPct <= 0) {
    reason = `Expectancy E = ${expectedPct.toFixed(2)}% <= 0% (notification held)`;
  }

  return {
    isValid: inTargetBand25to50 && expectedPct > 0,
    inTargetBand25to50,
    pw,
    pl,
    wPct: rawW,
    lPct: rawL,
    cPct,
    expectedPct,
    profitFactor,
    tradesForDaily25,
    reason,
    metrics,
  };
}

export interface WhaleTrustScoreInput {
  winRatePct: number;
  profitFactor: number;
  expectedPct: number;
  rugSafetyScore?: number;
  totalAccumulatedUsd?: number;
}

export interface WhaleTrustScoreResult {
  score: number;
  tier: 'S-Tier (Trust ≥85)' | 'A-Tier (Trust 75–84)' | 'B-Tier (Trust 65–74)' | 'Low (<65)';
  winRateContribution: number;
  profitFactorContribution: number;
  safetyAccumContribution: number;
  isHighestQuality: boolean;
}

/**
 * Combines Whale Win-Rate (anchored at >=70% threshold, 50 pts weight)
 * with Profit Factor & Expectancy EV% (35 pts weight) plus Anti-Rug/Accumulation conviction (15 pts).
 */
export function calculateWhaleTrustScore(
  input: WhaleTrustScoreInput
): WhaleTrustScoreResult {
  const wr = Number.isFinite(input.winRatePct) ? Math.max(0, Math.min(100, input.winRatePct)) : 0;
  const pf = Number.isFinite(input.profitFactor) ? Math.max(0, input.profitFactor) : 0;
  const ev = Number.isFinite(input.expectedPct) ? input.expectedPct : 0;
  const safety = Number.isFinite(input.rugSafetyScore)
    ? clamp(input.rugSafetyScore ?? 0, 0, 100)
    : 70;
  const accumUsd = Math.max(0, input.totalAccumulatedUsd ?? 0);

  // 1. Win-Rate 70% component (max 50 pts)
  const wrPoints =
    wr >= 70
      ? 35 + ((clamp(wr, 70, 95) - 70) / 25) * 15
      : (clamp(wr, 0, 70) / 70) * 28;

  // 2. Profit Factor & EV% from expectancy calculation (max 35 pts)
  const pfPoints = clamp(((pf - 0.8) / 3.2) * 25, 0, 25);
  const evBonus = ev > 0 ? clamp((ev / 25) * 10, 0, 10) : 0;
  const pfAndEvPoints = pfPoints + evBonus;

  // 3. Anti-Rug Safety & Accumulation Conviction (max 15 pts)
  const safetyPts = (safety / 100) * 10;
  const accumPts =
    accumUsd >= 1000 ? clamp(2 + Math.log10(accumUsd / 1000) * 2.5, 0, 5) : 0;
  const safetyAccumPoints = safetyPts + accumPts;

  const score = Math.round(clamp(wrPoints + pfAndEvPoints + safetyAccumPoints, 0, 100));
  const tier: WhaleTrustScoreResult['tier'] =
    score >= 85
      ? 'S-Tier (Trust ≥85)'
      : score >= 75
      ? 'A-Tier (Trust 75–84)'
      : score >= 65
      ? 'B-Tier (Trust 65–74)'
      : 'Low (<65)';

  const isHighestQuality = wr >= 70 && pf >= 1.5 && ev >= 10 && score >= 70;

  return {
    score,
    tier,
    winRateContribution: Number(wrPoints.toFixed(1)),
    profitFactorContribution: Number(pfAndEvPoints.toFixed(1)),
    safetyAccumContribution: Number(safetyAccumPoints.toFixed(1)),
    isHighestQuality,
  };
}


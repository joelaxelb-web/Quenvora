import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Eye,
  Minus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  OhlcvCandle,
  OhlcvTimeframe,
  SentimentAnalysisResult,
  SentimentReasonPoint,
  SolanaTokenMarket,
} from '../types/solana';
import { formatCompactUsd, formatPrice, formatSignedPct, getPumpFunChainMeta } from '../utils/solanaWallet';
import { TokenChartPanel } from './TokenChartPanel';
import { DeepMarketInsight } from './DeepMarketInsight';
import { CoinAndLayer1NewsPanel } from './CoinAndLayer1NewsPanel';

interface SentimentPanelViewProps {
  tokens: SolanaTokenMarket[];
  selectedToken: SolanaTokenMarket | null;
  analysis: SentimentAnalysisResult | null;
  analyzing: boolean;
  error: string | null;
  onSelectToken: (token: SolanaTokenMarket) => void;
  onRunAnalysis: (token: SolanaTokenMarket) => void;
}

function getSentimentColorClass(label?: SentimentAnalysisResult['sentimentLabel']): string {
  switch (label) {
    case 'Bullish Kuat':
    case 'Bullish':
      return 'text-emerald-400';
    case 'Bearish':
    case 'Tekanan Jual':
      return 'text-red-400';
    default:
      return 'text-amber-400';
  }
}

function deriveClientSentimentReasons(
  analysis: SentimentAnalysisResult,
  token: SolanaTokenMarket | null
): SentimentReasonPoint[] {
  const m = analysis.metricsSnapshot;
  const volRatio = m?.volumeSpikeRatio ?? token?.volumeSpikeRatio ?? 1;
  const buyRatio = m?.buyRatio1h ?? token?.buyRatio1h ?? 50;
  const chg1h = m?.priceChange1h ?? token?.priceChange1h ?? 0;
  const liq = m?.liquidityUsd ?? token?.liquidityUsd ?? 0;

  const reasons: SentimentReasonPoint[] = [];

  if (volRatio >= 1.8) {
    reasons.push({
      title:
        buyRatio >= 50
          ? `Bullish karena volume naik ${volRatio.toFixed(1)}x`
          : `Waspada karena lonjakan volume jual ${volRatio.toFixed(1)}x`,
      detail: analysis.volumeDriver,
      impact: buyRatio >= 50 ? 'bullish' : 'bearish',
      metricTag: `Vol ${volRatio.toFixed(1)}x`,
    });
  } else {
    reasons.push({
      title: `Volume 5m cenderung tenang (${volRatio.toFixed(1)}x)`,
      detail: analysis.volumeDriver,
      impact: 'netral',
      metricTag: `Vol ${volRatio.toFixed(1)}x`,
    });
  }

  reasons.push({
    title:
      buyRatio >= 55
        ? `Bullish karena dominasi order beli ${buyRatio.toFixed(1)}%`
        : buyRatio <= 45
        ? `Bearish karena tekanan jual ${(100 - buyRatio).toFixed(1)}%`
        : `Order flow seimbang (${buyRatio.toFixed(1)}% beli)`,
    detail: analysis.orderFlowInsight,
    impact: buyRatio >= 55 ? 'bullish' : buyRatio <= 45 ? 'bearish' : 'netral',
    metricTag: `Beli ${buyRatio.toFixed(0)}%`,
  });

  reasons.push({
    title:
      chg1h >= 2
        ? `Momentum harga 1 jam positif (${formatSignedPct(chg1h)})`
        : chg1h <= -2
        ? `Bearish karena koreksi harga 1 jam (${formatSignedPct(chg1h)})`
        : `Pergerakan harga 1 jam konsolidasi (${formatSignedPct(chg1h)})`,
    detail:
      chg1h >= 2
        ? 'Harga bergerak naik konsisten sejalan dengan minat transaksi DEX.'
        : chg1h <= -2
        ? 'Penurunan jangka pendek menahan konfirmasi kelanjutan tren naik.'
        : 'Harga bertahan di rentang konsolidasi menunggu pemicu volume berikutnya.',
    impact: chg1h >= 2 ? 'bullish' : chg1h <= -2 ? 'bearish' : 'netral',
    metricTag: `1j ${formatSignedPct(chg1h)}`,
  });

  if (liq > 0) {
    reasons.push({
      title:
        liq >= 100_000
          ? `Likuiditas pool memadai (${formatCompactUsd(liq)})`
          : `Risiko slippage pada likuiditas terbatas (${formatCompactUsd(liq)})`,
      detail:
        analysis.riskFactors[0] ??
        'Kedalaman likuiditas menentukan stabilitas eksekusi order masuk dan keluar.',
      impact: liq >= 100_000 ? 'bullish' : 'bearish',
      metricTag: `Liq ${formatCompactUsd(liq)}`,
    });
  }

  return reasons;
}

const STORAGE_SENTIMENT_HISTORY_KEY = 'solscope_sentiment_history_v1';

interface PersistedAiSentimentSnapshot {
  analyzedAt: string;
  timestampMs: number;
  score: number;
  label: SentimentAnalysisResult['sentimentLabel'];
  buyRatio1h?: number;
  volumeSpikeRatio?: number;
}

interface SentimentTrendChartPoint {
  key: string;
  timestampMs: number;
  timeLabel: string;
  fullTimeLabel: string;
  onChainScore: number;
  aiScore: number | null;
  aiLabel?: SentimentAnalysisResult['sentimentLabel'];
  priceUsd: number;
  rsi14: number;
}

function readPersistedSentimentMap(): Record<string, PersistedAiSentimentSnapshot[]> {
  try {
    const raw = localStorage.getItem(STORAGE_SENTIMENT_HISTORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePersistedSentimentSnapshot(
  mint: string,
  snap: PersistedAiSentimentSnapshot
): Record<string, PersistedAiSentimentSnapshot[]> {
  const map = readPersistedSentimentMap();
  const key = mint.trim();
  const existing = Array.isArray(map[key]) ? map[key] : [];
  const deduped = existing.filter((item) => item.analyzedAt !== snap.analyzedAt);
  const nextList = [...deduped, snap]
    .sort((a, b) => a.timestampMs - b.timestampMs)
    .slice(-30);
  const nextMap = { ...map, [key]: nextList };
  try {
    localStorage.setItem(STORAGE_SENTIMENT_HISTORY_KEY, JSON.stringify(nextMap));
  } catch {
    // Ignore quota limits cleanly
  }
  return nextMap;
}

function computeCandleRsiSeries(closes: number[], period = 14): number[] {
  if (closes.length === 0) return [];
  const rsiOut = new Array<number>(closes.length).fill(50);
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;

    if (i <= period) {
      avgGain += gain / period;
      avgLoss += loss / period;
      if (i === period) {
        const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
        rsiOut[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
      } else {
        rsiOut[i] = Math.min(85, Math.max(15, 50 + delta * 100));
      }
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      if (avgLoss === 0) {
        rsiOut[i] = 100;
      } else {
        const rs = avgGain / avgLoss;
        rsiOut[i] = 100 - 100 / (1 + rs);
      }
    }
  }
  return rsiOut;
}

function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const ema = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

function buildOnChainSentimentTrajectory(
  candles: OhlcvCandle[],
  snapshots: PersistedAiSentimentSnapshot[],
  timeframe: OhlcvTimeframe,
  liveBuyRatio?: number
): SentimentTrendChartPoint[] {
  const sortedCandles = [...candles]
    .filter((c) => Number.isFinite(c.timestamp) && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-48);

  if (sortedCandles.length === 0) {
    return snapshots.map((s, idx) => {
      const dt = new Date(s.timestampMs);
      return {
        key: `ai-${s.analyzedAt}-${idx}`,
        timestampMs: s.timestampMs,
        timeLabel: dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
        fullTimeLabel: dt.toLocaleString('id-ID'),
        onChainScore: Math.round(s.score),
        aiScore: Math.round(s.score),
        aiLabel: s.label,
        priceUsd: 0,
        rsi14: 50,
      };
    });
  }

  const closes = sortedCandles.map((c) => c.close);
  const rsis = computeCandleRsiSeries(closes, 14);
  const ema9 = computeEmaSeries(closes, 9);
  const ema21 = computeEmaSeries(closes, 21);
  const avgVol =
    sortedCandles.reduce((sum, c) => sum + (Number.isFinite(c.volume) ? c.volume : 0), 0) /
    Math.max(1, sortedCandles.length);

  const points: SentimentTrendChartPoint[] = sortedCandles.map((c, idx) => {
    const tsMs = c.timestamp > 1e12 ? c.timestamp : c.timestamp * 1000;
    const dt = new Date(tsMs);
    const rsi = rsis[idx] ?? 50;
    const trendPct = ema21[idx] > 0 ? ((ema9[idx] - ema21[idx]) / ema21[idx]) * 100 : 0;
    const barChangePct = c.open > 0 ? ((c.close - c.open) / c.open) * 100 : 0;
    const volRatio = avgVol > 0 ? c.volume / avgVol : 1;
    const signedVolBias =
      Math.min(12, Math.max(-12, (volRatio - 1) * 4)) * (barChangePct >= 0 ? 1 : -1);
    const buyBias =
      idx === sortedCandles.length - 1 && typeof liveBuyRatio === 'number'
        ? (liveBuyRatio - 50) * 0.25
        : 0;

    const rawScore =
      50 +
      (rsi - 50) * 0.45 +
      Math.min(18, Math.max(-18, trendPct * 2.2)) +
      Math.min(14, Math.max(-14, barChangePct * 1.4)) +
      signedVolBias +
      buyBias;
    const clampedScore = Math.round(Math.min(98, Math.max(4, rawScore)));

    const timeLabel =
      timeframe === '4h'
        ? dt.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })
        : dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

    return {
      key: `${tsMs}-${idx}`,
      timestampMs: tsMs,
      timeLabel,
      fullTimeLabel: dt.toLocaleString('id-ID'),
      onChainScore: clampedScore,
      aiScore: null,
      priceUsd: c.close,
      rsi14: Math.round(rsi),
    };
  });

  // Match real Gemini AI snapshots onto nearest candle points on the timeline
  for (const snap of snapshots) {
    let bestIdx = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < points.length; i++) {
      const diff = Math.abs(points[i].timestampMs - snap.timestampMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      points[bestIdx] = {
        ...points[bestIdx],
        aiScore: Math.round(snap.score),
        aiLabel: snap.label,
      };
    }
  }

  return points;
}

const SENTIMENT_CHART_MARGIN = { top: 10, right: 14, left: 0, bottom: 4 };
const SENTIMENT_AXIS_TICK = { fill: '#94a3b8', fontSize: 11 };

const SentimentTrendTooltip: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: SentimentTrendChartPoint }>;
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  const scoreColor =
    pt.onChainScore >= 65
      ? 'text-emerald-400'
      : pt.onChainScore <= 35
      ? 'text-red-400'
      : 'text-amber-300';
  return (
    <div className="rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 shadow-xl text-xs space-y-1">
      <p className="font-mono text-[11px] text-slate-400">{pt.fullTimeLabel}</p>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-300">Indeks Sentimen On-Chain:</span>
        <span className={`font-mono font-bold tabular-nums ${scoreColor}`}>
          {pt.onChainScore} / 100
        </span>
      </div>
      {pt.aiScore !== null && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-sky-300">Skor AI Gemini:</span>
          <span className="font-mono font-bold text-sky-300 tabular-nums">
            {pt.aiScore} / 100 {pt.aiLabel ? `(${pt.aiLabel})` : ''}
          </span>
        </div>
      )}
      {pt.priceUsd > 0 && (
        <div className="flex items-center justify-between gap-4 font-mono text-[11px] text-slate-400 tabular-nums">
          <span>Close: {formatPrice(pt.priceUsd)}</span>
          <span>RSI14: {pt.rsi14}</span>
        </div>
      )}
    </div>
  );
};

export const SentimentPanelView: React.FC<SentimentPanelViewProps> = ({
  tokens,
  selectedToken,
  analysis,
  analyzing,
  error,
  onSelectToken,
  onRunAnalysis,
}) => {
  const active = selectedToken ?? tokens[0] ?? null;
  const [trendTf, setTrendTf] = useState<OhlcvTimeframe>('15m');
  const [trendCandles, setTrendCandles] = useState<OhlcvCandle[]>([]);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState<string | null>(null);
  const [historyByMint, setHistoryByMint] = useState<
    Record<string, PersistedAiSentimentSnapshot[]>
  >(() => readPersistedSentimentMap());

  useEffect(() => {
    if (!analysis || !analysis.mint) return;
    const tsMs = Date.parse(analysis.analyzedAt) || Date.now();
    const updated = writePersistedSentimentSnapshot(analysis.mint, {
      analyzedAt: analysis.analyzedAt,
      timestampMs: tsMs,
      score: Math.round(analysis.score),
      label: analysis.sentimentLabel,
      buyRatio1h: analysis.metricsSnapshot?.buyRatio1h,
      volumeSpikeRatio: analysis.metricsSnapshot?.volumeSpikeRatio,
    });
    setHistoryByMint(updated);
  }, [analysis]);

  const fetchSentimentOhlcv = useCallback(async () => {
    if (!active?.pairAddress) {
      setTrendCandles([]);
      return;
    }
    setTrendLoading(true);
    setTrendError(null);
    try {
      const chainParam = encodeURIComponent(active.chainId || 'solana');
      const res = await fetch(
        `/api/solana/ohlcv/${encodeURIComponent(active.pairAddress)}?tf=${trendTf}&chain=${chainParam}`
      );
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Gagal memuat data historis sentimen.');
      }
      const data = (await res.json()) as { candles?: OhlcvCandle[] };
      setTrendCandles(Array.isArray(data.candles) ? data.candles : []);
    } catch (err) {
      setTrendError(err instanceof Error ? err.message : 'Gagal memuat grafik tren sentimen.');
    } finally {
      setTrendLoading(false);
    }
  }, [active?.pairAddress, active?.chainId, trendTf]);

  useEffect(() => {
    void fetchSentimentOhlcv();
  }, [fetchSentimentOhlcv]);

  const activeSnapshots = useMemo(
    () => (active?.mint ? historyByMint[active.mint] ?? [] : []),
    [active?.mint, historyByMint]
  );

  const sentimentTrendSeries = useMemo(
    () =>
      buildOnChainSentimentTrajectory(
        trendCandles,
        activeSnapshots,
        trendTf,
        active?.buyRatio1h
      ),
    [trendCandles, activeSnapshots, trendTf, active?.buyRatio1h]
  );

  const trendStats = useMemo(() => {
    if (sentimentTrendSeries.length === 0) {
      return { latest: 50, delta: 0, min: 50, max: 50 };
    }
    const latest = sentimentTrendSeries[sentimentTrendSeries.length - 1].onChainScore;
    const first = sentimentTrendSeries[0].onChainScore;
    const scores = sentimentTrendSeries.map((p) => p.onChainScore);
    return {
      latest,
      delta: latest - first,
      min: Math.min(...scores),
      max: Math.max(...scores),
    };
  }, [sentimentTrendSeries]);

  const renderSentimentTooltip = useCallback(
    (props: { active?: boolean; payload?: ReadonlyArray<{ payload?: SentimentTrendChartPoint }> }) => (
      <SentimentTrendTooltip active={props.active} payload={props.payload} />
    ),
    []
  );

  return (
    <div className="space-y-6">
      {/* Selector & Trigger Header */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 overflow-hidden">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between min-w-0">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-semibold text-slate-100">
              Analisa Sentimen Pasar On-Chain &amp; AI
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Menggabungkan rasio beli/jual DEX real-time, kecepatan volume 5 menit, dan sintesis AI Gemini
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto min-w-0">
            <select
              aria-label="Pilih altcoin untuk analisa sentimen"
              value={active?.mint ?? ''}
              onChange={(e) => {
                const found = tokens.find((t) => t.mint === e.target.value);
                if (found) onSelectToken(found);
              }}
              className="w-full sm:w-auto sm:max-w-[290px] max-w-full min-w-0 truncate rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs font-medium text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {tokens.map((t, idx) => (
                <option key={`${t.chainId || 'chain'}-${t.mint.toLowerCase()}-${idx}`} value={t.mint}>
                  {t.symbol} — {t.name} ({formatPrice(t.priceUsd)})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!active || analyzing}
              onClick={() => active && onRunAnalysis(active)}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {analyzing ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{analyzing ? 'Menganalisa...' : 'Analisa Sentimen Sekarang'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Quantitative Telemetry for Selected Token */}
      {active && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
            <p className="text-xs text-slate-400">Harga {active.symbol}</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-50 tabular-nums">
              {formatPrice(active.priceUsd)}
            </p>
            <p
              className={`mt-1 inline-flex items-center gap-1 font-mono text-xs tabular-nums ${
                active.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {active.priceChange1h >= 0 ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5" />
              )}
              {formatSignedPct(active.priceChange1h)} (1 jam)
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
            <p className="text-xs text-slate-400">Dominasi Order Flow (1j)</p>
            <p
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                active.buyRatio1h >= 50 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {active.buyRatio1h.toFixed(1)}% Beli
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              {active.txns1hBuys} beli · {active.txns1hSells} jual
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
            <p className="text-xs text-slate-400">Kecepatan Volume 5m</p>
            <p
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                active.volumeSpikeRatio >= 2 ? 'text-amber-400' : 'text-slate-50'
              }`}
            >
              {active.volumeSpikeRatio.toFixed(2)}x
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              Vol 5m: {formatCompactUsd(active.volume5m)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
            <p className="text-xs text-slate-400">Rasio Vol 24j / Likuiditas</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-50 tabular-nums">
              {active.liquidityUsd > 0
                ? `${(active.volume24h / active.liquidityUsd).toFixed(2)}x`
                : '—'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              Likuiditas: {formatCompactUsd(active.liquidityUsd)}
            </p>
          </div>
        </div>
      )}

      {active && (
        <TokenChartPanel
          mint={active.mint}
          pairAddress={active.pairAddress}
          chainId={active.chainId}
          symbol={active.symbol}
          name={active.name}
          currentPrice={active.priceUsd}
          dexUrl={active.url}
          target50Price={active.priceUsd * 1.5}
          target2xPrice={active.priceUsd * 2}
          height={250}
        />
      )}

      {/* Historical Sentiment Score Fluctuation Chart */}
      {active && (
        <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4">
          <div className="flex flex-col gap-3 border-b border-slate-800 pb-3.5 lg:flex-row lg:items-start lg:justify-between">
            <div className="w-full min-w-0 lg:flex-1">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-400 shrink-0" />
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Tren Skor Sentimen {active.symbol} ({getPumpFunChainMeta(active.chainId, active.mint).shortLabel})
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Fluktuasi indeks sentimen on-chain (RSI, EMA-9/21 &amp; tekanan volume) beserta titik snapshot AI Gemini dari waktu ke waktu
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
                {(
                  [
                    { id: '15m', label: '15m' },
                    { id: '1h', label: '1j' },
                    { id: '4h', label: '4j' },
                  ] as const
                ).map((tfOpt) => (
                  <button
                    key={tfOpt.id}
                    type="button"
                    onClick={() => setTrendTf(tfOpt.id)}
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                      trendTf === tfOpt.id
                        ? 'bg-slate-800 text-slate-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tfOpt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void fetchSentimentOhlcv()}
                disabled={trendLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${trendLoading ? 'animate-spin' : ''}`} />
                <span>Segarkan Tren</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-400">Skor Sentimen Terkini</p>
              <p
                className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                  trendStats.latest >= 65
                    ? 'text-emerald-400'
                    : trendStats.latest <= 35
                    ? 'text-red-400'
                    : 'text-amber-300'
                }`}
              >
                {trendStats.latest} / 100
              </p>
            </div>
            <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-400">Delta Periode</p>
              <p
                className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                  trendStats.delta >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {trendStats.delta >= 0 ? '+' : ''}
                {trendStats.delta} pts
              </p>
            </div>
            <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-400">Rentang Min – Max</p>
              <p className="mt-0.5 font-mono text-base font-bold text-slate-100 tabular-nums">
                {trendStats.min} – {trendStats.max}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-400">Snapshot AI Tersimpan</p>
              <p className="mt-0.5 font-mono text-base font-bold text-sky-300 tabular-nums">
                {activeSnapshots.length} kali
              </p>
            </div>
          </div>

          {trendError && (
            <div
              role="alert"
              className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
            >
              {trendError}
            </div>
          )}

          {trendLoading && sentimentTrendSeries.length === 0 ? (
            <div className="h-[220px] w-full rounded-lg border border-slate-800/80 bg-[#090D16] animate-pulse" />
          ) : sentimentTrendSeries.length === 0 ? (
            <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-5 py-10 text-center text-xs text-slate-400">
              Belum ada data historis candle atau snapshot AI yang cukup untuk menampilkan tren sentimen {active.symbol}.
            </div>
          ) : (
            <div className="h-[240px] w-full rounded-lg border border-slate-800/80 bg-[#090D16] pt-3 pr-3 pb-2 pl-1">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <ComposedChart data={sentimentTrendSeries} margin={SENTIMENT_CHART_MARGIN}>
                  <defs>
                    <linearGradient id="sentimentScoreFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="timeLabel"
                    stroke="#94a3b8"
                    tick={SENTIMENT_AXIS_TICK}
                    axisLine={{ stroke: '#1e293b' }}
                    tickLine={false}
                    minTickGap={22}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[20, 35, 50, 65, 80]}
                    stroke="#94a3b8"
                    tick={SENTIMENT_AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <ReferenceLine y={65} stroke="#10b981" strokeDasharray="3 3" strokeOpacity={0.45} />
                  <ReferenceLine y={50} stroke="#64748b" strokeDasharray="2 2" strokeOpacity={0.5} />
                  <ReferenceLine y={35} stroke="#ef4444" strokeDasharray="3 3" strokeOpacity={0.45} />
                  <Tooltip content={renderSentimentTooltip} />
                  <Area
                    type="monotone"
                    dataKey="onChainScore"
                    stroke="#10b981"
                    strokeWidth={2}
                    fill="url(#sentimentScoreFill)"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="aiScore"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    dot={{ r: 4, fill: '#38bdf8', stroke: '#090D16', strokeWidth: 1.5 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-3 font-mono">
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Skor On-Chain (0–100)
              </span>
              <span className="inline-flex items-center gap-1.5 text-sky-300">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                Snapshot AI Gemini ({activeSnapshots.length})
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              Zona: &ge;65 Bullish · 35–65 Netral · &le;35 Bearish
            </span>
          </div>
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-semibold text-red-300">Analisa Sentimen Gagal</p>
            <p className="mt-0.5 leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {/* AI Sentiment Output */}
      {analyzing ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-8 space-y-4">
          <div className="flex items-center gap-3 text-sm font-medium text-emerald-400">
            <RefreshCw className="h-4 w-4 animate-spin" />
            <span>Menghitung metrik order flow &amp; mensintesis sentimen pasar {active?.symbol}...</span>
          </div>
          <div className="space-y-2.5">
            <div className="h-4 w-3/4 rounded bg-slate-800/70" />
            <div className="h-4 w-full rounded bg-slate-800/50" />
            <div className="h-4 w-5/6 rounded bg-slate-800/50" />
          </div>
        </div>
      ) : analysis ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Verdict & Summary */}
          <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <p className="text-xs text-slate-400">
                  Verdict Sentimen · {analysis.symbol}
                </p>
                <h3
                  className={`mt-1 font-display text-2xl font-bold ${getSentimentColorClass(
                    analysis.sentimentLabel
                  )}`}
                >
                  {analysis.sentimentLabel}
                </h3>
              </div>

              <div className="text-right">
                <p className="text-xs text-slate-400">Indeks Sentimen</p>
                <p className="mt-0.5 font-mono text-2xl font-bold text-slate-50 tabular-nums">
                  {Math.round(analysis.score)}
                  <span className="text-sm font-normal text-slate-500"> / 100</span>
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-300">Ringkasan Pasar</h4>
              <p className="text-sm leading-relaxed text-slate-200">{analysis.summary}</p>
            </div>

            {/* Visual Key Reasons Breakdown Behind AI Sentiment */}
            {(() => {
              const reasons =
                analysis.keyReasons && analysis.keyReasons.length > 0
                  ? analysis.keyReasons
                  : deriveClientSentimentReasons(analysis, active);
              const bullishCount = reasons.filter((r) => r.impact === 'bullish').length;
              const bearishCount = reasons.filter((r) => r.impact === 'bearish').length;
              const neutralCount = reasons.filter((r) => r.impact === 'netral').length;
              const total = Math.max(reasons.length, 1);
              const bullPct = (bullishCount / total) * 100;
              const neutralPct = (neutralCount / total) * 100;
              const bearPct = (bearishCount / total) * 100;

              return (
                <div className="space-y-3 border-t border-slate-800/80 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-200">
                      Poin Alasan Utama di Balik Sentimen AI
                    </h4>
                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-emerald-400 font-semibold">
                        {bullishCount} Bullish
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-red-400 font-semibold">
                        {bearishCount} Bearish
                      </span>
                      {neutralCount > 0 && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="text-slate-400">{neutralCount} Netral</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Driver Proportion Bar */}
                  <div
                    className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
                    aria-label={`Proporsi alasan sentimen: ${bullishCount} bullish, ${neutralCount} netral, ${bearishCount} bearish`}
                  >
                    {bullPct > 0 && (
                      <div className="bg-emerald-500 transition-all" style={{ width: `${bullPct}%` }} />
                    )}
                    {neutralPct > 0 && (
                      <div className="bg-slate-500 transition-all" style={{ width: `${neutralPct}%` }} />
                    )}
                    {bearPct > 0 && (
                      <div className="bg-red-500 transition-all" style={{ width: `${bearPct}%` }} />
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {reasons.map((reason, idx) => {
                      const isBull = reason.impact === 'bullish';
                      const isBear = reason.impact === 'bearish';
                      return (
                        <div
                          key={`${reason.title}-${idx}`}
                          className={`rounded-lg border bg-[#090D16] p-3 space-y-1.5 ${
                            isBull
                              ? 'border-emerald-500/25'
                              : isBear
                              ? 'border-red-500/25'
                              : 'border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                isBull
                                  ? 'text-emerald-400'
                                  : isBear
                                  ? 'text-red-400'
                                  : 'text-amber-300'
                              }`}
                            >
                              {isBull ? (
                                <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                              ) : isBear ? (
                                <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <Minus className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>
                                {isBull ? 'Pendukung Bullish' : isBear ? 'Faktor Bearish' : 'Faktor Netral'}
                              </span>
                            </span>
                            {reason.metricTag && (
                              <span className="font-mono text-[10px] text-slate-300 tabular-nums shrink-0">
                                {reason.metricTag}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-slate-100 leading-snug">
                            {reason.title}
                          </p>
                          <p className="text-[11px] leading-relaxed text-slate-400">
                            {reason.detail}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 gap-4 border-t border-slate-800/80 pt-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <BarChart3 className="h-3.5 w-3.5 text-amber-400" />
                  Pemicu Volume
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  {analysis.volumeDriver}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  Dinamika Order Flow
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  {analysis.orderFlowInsight}
                </p>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 border-t border-slate-800/70 pt-3">
              Dianalisa pada {new Date(analysis.analyzedAt).toLocaleString('id-ID')} · Indeks sentimen bersifat informasional dan bukan nasihat keuangan.
            </p>
          </div>

          {/* Right Risk & Tactical Watch */}
          <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-5">
            <div className="space-y-3">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <ShieldAlert className="h-4 w-4 text-red-400" />
                Faktor Risiko Teridentifikasi
              </h4>
              <ul className="space-y-2.5 text-xs text-slate-300">
                {analysis.riskFactors.map((risk, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5 leading-relaxed"
                  >
                    {risk}
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2 border-t border-slate-800/80 pt-4">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Eye className="h-4 w-4 text-emerald-400" />
                Fokus Pantauan Berikutnya
              </h4>
              <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-3 text-xs leading-relaxed text-slate-200">
                {analysis.tacticalWatch}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-10 text-center space-y-3">
          <Sparkles className="mx-auto h-6 w-6 text-emerald-400" />
          <h3 className="font-display text-base font-semibold text-slate-100">
            Siap Menganalisa Sentimen {active?.symbol ?? 'Altcoin'}
          </h3>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-400">
            Klik tombol &ldquo;Analisa Sentimen Sekarang&rdquo; di atas untuk mengevaluasi ketidakseimbangan order beli/jual, rasio lonjakan volume, dan risiko likuiditas secara real-time.
          </p>
        </div>
      )}

      {/* Live Per-Coin & Layer-1 X/Google News & Interest Gauge (1-Hour Auto-Update) */}
      <CoinAndLayer1NewsPanel
        symbol={active?.symbol ?? 'SOL'}
        name={active?.name ?? 'Solana'}
        mint={active?.mint}
        chainId={active?.chainId}
      />

      {/* DeepMarketInsight: AI Correlation Between Twitter/Reddit & Volume Spikes */}
      <DeepMarketInsight selectedToken={active} />
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Flame,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  MarketHeatResponse,
  PumpFunChainId,
  SolanaTokenMarket,
} from '../types/solana';
import {
  formatCompactUsd,
  formatSignedPct,
  getPumpFunChainMeta,
} from '../utils/solanaWallet';

interface MarketHeatAndVolumePanelProps {
  tokens: SolanaTokenMarket[];
  allTokens?: SolanaTokenMarket[];
  activeChain: PumpFunChainId;
  loading: boolean;
  onSelectToken?: (token: SolanaTokenMarket) => void;
}

type VolumeChartMode = 'dex' | 'chain';

function normalizeDexVenueLabel(dexId: string): {
  key: string;
  label: string;
  color: string;
} {
  const d = (dexId || '').toLowerCase();
  if (d.includes('pumpswap')) {
    return { key: 'pumpswap', label: 'PumpSwap', color: '#06b6d4' };
  }
  if (d.includes('pump')) {
    return { key: 'pumpfun', label: 'Pump.fun', color: '#10b981' };
  }
  if (d.includes('raydium')) {
    return { key: 'raydium', label: 'Raydium', color: '#38bdf8' };
  }
  if (d.includes('orca')) {
    return { key: 'orca', label: 'Orca', color: '#a855f7' };
  }
  if (d.includes('meteora')) {
    return { key: 'meteora', label: 'Meteora', color: '#f59e0b' };
  }
  if (d.includes('uniswap')) {
    return { key: 'uniswap', label: 'Uniswap', color: '#ec4899' };
  }
  if (d.includes('pancake')) {
    return { key: 'pancakeswap', label: 'PancakeSwap', color: '#eab308' };
  }
  if (d.includes('aerodrome')) {
    return { key: 'aerodrome', label: 'Aerodrome', color: '#3b82f6' };
  }
  return {
    key: d || 'lainnya',
    label: dexId ? dexId.slice(0, 12) : 'DEX Lain',
    color: '#64748b',
  };
}

export const MarketHeatAndVolumePanel: React.FC<MarketHeatAndVolumePanelProps> = React.memo(({
  tokens,
  allTokens,
  activeChain,
  loading,
  onSelectToken,
}) => {
  const [heatData, setHeatData] = useState<MarketHeatResponse | null>(null);
  const [heatLoading, setHeatLoading] = useState(false);
  const [heatError, setHeatError] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<VolumeChartMode>('dex');
  const lastFetchedSignatureRef = useRef<string>('');
  const lastFetchedAtRef = useRef<number>(0);

  const local1hMetrics = useMemo(() => {
    let totalVol1h = 0;
    let buyVol1h = 0;
    let sellVol1h = 0;
    let buys = 0;
    let sells = 0;
    let weightedNum = 0;
    let bull = 0;
    let bear = 0;
    let neut = 0;

    for (const t of tokens) {
      const v1h = Math.max(0, t.volume1h || 0);
      const ratio = Math.min(100, Math.max(0, t.buyRatio1h || 50)) / 100;
      totalVol1h += v1h;
      buyVol1h += v1h * ratio;
      sellVol1h += v1h * (1 - ratio);
      buys += Math.max(0, t.txns1hBuys || 0);
      sells += Math.max(0, t.txns1hSells || 0);
      weightedNum += (t.priceChange1h || 0) * Math.max(v1h, 1000);
      if (t.priceChange1h >= 1.5 || (t.priceChange1h > -0.5 && ratio >= 0.54)) bull += 1;
      else if (t.priceChange1h <= -1.5 || (t.priceChange1h < 0.5 && ratio <= 0.46)) bear += 1;
      else neut += 1;
    }

    const denom = tokens.reduce((acc, t) => acc + Math.max(t.volume1h || 0, 1000), 0);
    const buyPct = totalVol1h > 0 ? (buyVol1h / totalVol1h) * 100 : 50;
    const weightedChg = denom > 0 ? weightedNum / denom : 0;
    const rawScore = Math.round(
      Math.min(
        98,
        Math.max(
          4,
          50 +
            (buyPct - 50) * 1.35 +
            Math.max(-22, Math.min(22, weightedChg * 1.4)) +
            (tokens.length > 0 ? ((bull - bear) / tokens.length) * 16 : 0)
        )
      )
    );
    const sentiment: 'Bullish' | 'Bearish' | 'Netral' =
      rawScore >= 56 ? 'Bullish' : rawScore <= 44 ? 'Bearish' : 'Netral';

    return {
      totalVol1h,
      buyVol1h,
      sellVol1h,
      buys,
      sells,
      buyPct,
      weightedChg,
      bull,
      bear,
      neut,
      rawScore,
      sentiment,
    };
  }, [tokens]);

  const fetchMarketHeat = useCallback(
    async (forceAi = false) => {
      if (tokens.length === 0) return;
      setHeatLoading(true);
      setHeatError(null);
      try {
        const compactPayload = tokens.slice(0, 60).map((t) => ({
          mint: t.mint,
          symbol: t.symbol,
          name: t.name,
          chainId: t.chainId,
          dexId: t.dexId,
          volume1h: t.volume1h,
          priceChange1h: t.priceChange1h,
          buyRatio1h: t.buyRatio1h,
          txns1hBuys: t.txns1hBuys,
          txns1hSells: t.txns1hSells,
        }));
        const res = await fetch('/api/market/heat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chain: activeChain,
            tokens: compactPayload,
            forceAi,
          }),
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Gagal memuat indikator Market Heat.');
        }
        const data = (await res.json()) as MarketHeatResponse;
        setHeatData(data);
      } catch (err) {
        setHeatError(err instanceof Error ? err.message : 'Gagal menghitung AI Market Heat.');
      } finally {
        setHeatLoading(false);
      }
    },
    [tokens, activeChain]
  );

  useEffect(() => {
    if (tokens.length === 0) return;
    const signature = `${activeChain}:${tokens.length}:${Math.round(
      local1hMetrics.totalVol1h / 50_000
    )}:${Math.round(local1hMetrics.buyPct)}`;
    const now = Date.now();
    if (
      signature !== lastFetchedSignatureRef.current ||
      now - lastFetchedAtRef.current > 18_000
    ) {
      lastFetchedSignatureRef.current = signature;
      lastFetchedAtRef.current = now;
      void fetchMarketHeat(false);
    }
  }, [activeChain, tokens.length, local1hMetrics.totalVol1h, local1hMetrics.buyPct, fetchMarketHeat]);

  const volumeSourceTokens = useMemo(
    () => (allTokens && allTokens.length > 0 ? allTokens : tokens),
    [allTokens, tokens]
  );

  const dexComparison = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        color: string;
        volume1hUsd: number;
        volume24hUsd: number;
        txCount1h: number;
        pairCount: number;
      }
    >();

    // Ensure Pump.fun and Raydium always appear cleanly side by side for instant comparison
    map.set('pumpfun', {
      key: 'pumpfun',
      name: 'Pump.fun',
      color: '#10b981',
      volume1hUsd: 0,
      volume24hUsd: 0,
      txCount1h: 0,
      pairCount: 0,
    });
    map.set('raydium', {
      key: 'raydium',
      name: 'Raydium',
      color: '#38bdf8',
      volume1hUsd: 0,
      volume24hUsd: 0,
      txCount1h: 0,
      pairCount: 0,
    });

    for (const tok of volumeSourceTokens) {
      const venue = normalizeDexVenueLabel(tok.dexId);
      const existing = map.get(venue.key) ?? {
        key: venue.key,
        name: venue.label,
        color: venue.color,
        volume1hUsd: 0,
        volume24hUsd: 0,
        txCount1h: 0,
        pairCount: 0,
      };
      existing.volume1hUsd += Math.max(0, tok.volume1h || 0);
      existing.volume24hUsd += Math.max(0, tok.volume24h || 0);
      existing.txCount1h += Math.max(0, (tok.txns1hBuys || 0) + (tok.txns1hSells || 0));
      existing.pairCount += 1;
      map.set(venue.key, existing);
    }

    const sorted = Array.from(map.values()).sort(
      (a, b) => b.volume1hUsd + b.volume24hUsd * 0.1 - (a.volume1hUsd + a.volume24hUsd * 0.1)
    );
    const pumpRow = map.get('pumpfun')!;
    const raydiumRow = map.get('raydium')!;
    return {
      rows: sorted.slice(0, 7),
      pumpRow,
      raydiumRow,
    };
  }, [volumeSourceTokens]);

  const chainComparison = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        color: string;
        volume1hUsd: number;
        volume24hUsd: number;
        txCount1h: number;
        pairCount: number;
      }
    >();

    const chainColors: Record<string, string> = {
      solana: '#10b981',
      elysium: '#22d3ee',
      base: '#3b82f6',
      ethereum: '#a855f7',
      bsc: '#f59e0b',
      arc: '#38bdf8',
      ink: '#ec4899',
    };

    for (const tok of volumeSourceTokens) {
      const meta = getPumpFunChainMeta(tok.chainId, tok.mint);
      const existing = map.get(meta.id) ?? {
        key: meta.id,
        name: meta.shortLabel,
        color: chainColors[meta.id] ?? '#64748b',
        volume1hUsd: 0,
        volume24hUsd: 0,
        txCount1h: 0,
        pairCount: 0,
      };
      existing.volume1hUsd += Math.max(0, tok.volume1h || 0);
      existing.volume24hUsd += Math.max(0, tok.volume24h || 0);
      existing.txCount1h += Math.max(0, (tok.txns1hBuys || 0) + (tok.txns1hSells || 0));
      existing.pairCount += 1;
      map.set(meta.id, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.volume1hUsd - a.volume1hUsd);
  }, [volumeSourceTokens]);

  const chartData = chartMode === 'dex' ? dexComparison.rows : chainComparison;

  const effectiveSentiment = heatData?.dominantSentiment ?? local1hMetrics.sentiment;
  const effectiveScore = heatData?.heatScore ?? local1hMetrics.rawScore;
  const effectiveBuyPct = heatData?.buyPressure1hPct ?? local1hMetrics.buyPct;
  const effectiveVol1h = heatData?.totalVolume1hUsd ?? local1hMetrics.totalVol1h;
  const effectiveBuys = heatData?.txns1hBuys ?? local1hMetrics.buys;
  const effectiveSells = heatData?.txns1hSells ?? local1hMetrics.sells;
  const effectiveWeightedChg = heatData?.weightedChange1hPct ?? local1hMetrics.weightedChg;

  const sentimentTone =
    effectiveSentiment === 'Bullish'
      ? {
          text: 'text-emerald-400',
          border: 'border-emerald-500/35',
          bg: 'bg-emerald-500/10',
          bar: 'bg-emerald-400',
        }
      : effectiveSentiment === 'Bearish'
      ? {
          text: 'text-red-400',
          border: 'border-red-500/35',
          bg: 'bg-red-500/10',
          bar: 'bg-red-400',
        }
      : {
          text: 'text-amber-300',
          border: 'border-amber-500/35',
          bg: 'bg-amber-500/10',
          bar: 'bg-amber-400',
        };

  return (
    <section
      aria-label="Indikator Market Heat AI dan Perbandingan Volume Antar Chain"
      className="grid grid-cols-1 gap-4 xl:grid-cols-12"
    >
      {/* Left: AI Market Heat 1H Indicator */}
      <div className="xl:col-span-6 rounded-xl border border-slate-800 bg-[#0F1623] p-4 flex flex-col justify-between space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Flame className={`h-4 w-4 shrink-0 ${sentimentTone.text}`} />
              <span>AI Market Heat · Sentimen Volume 1 Jam Terakhir</span>
            </div>
            <p className="text-[11px] text-slate-400">
              {heatData?.marketHeatHeadline ??
                `Agresi order beli vs jual di ${getPumpFunChainMeta(activeChain).label}`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-[10px] text-slate-400">
              {heatData?.engine === 'gemini-ai' ? 'Gemini AI' : 'Kuantitatif 1J'}
            </span>
            <button
              type="button"
              onClick={() => void fetchMarketHeat(true)}
              disabled={heatLoading || tokens.length === 0}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3 w-3 ${heatLoading ? 'animate-spin' : ''}`} />
              <span>Analisa Ulang</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 items-center">
          {/* Dominant Sentiment & Heat Gauge */}
          <div className={`sm:col-span-5 rounded-lg border p-3 ${sentimentTone.border} ${sentimentTone.bg}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-300">Sentimen Dominan</span>
              {effectiveSentiment === 'Bullish' ? (
                <TrendingUp className="h-4 w-4 text-emerald-400" />
              ) : effectiveSentiment === 'Bearish' ? (
                <TrendingDown className="h-4 w-4 text-red-400" />
              ) : (
                <Activity className="h-4 w-4 text-amber-300" />
              )}
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className={`font-display text-2xl font-bold tracking-tight ${sentimentTone.text}`}>
                {effectiveSentiment.toUpperCase()}
              </span>
              <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {effectiveScore}/100
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-900/90">
              <div
                className={`h-full transition-all duration-500 ${sentimentTone.bar}`}
                style={{ width: `${Math.min(100, Math.max(4, effectiveScore))}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
              <span>Bearish 0</span>
              <span>Netral 50</span>
              <span>Bullish 100</span>
            </div>
          </div>

          {/* 1H Flow Breakdown Metrics */}
          <div className="sm:col-span-7 grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5">
              <p className="text-[10px] text-slate-400">Volume 1 Jam Terakhir</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {formatCompactUsd(effectiveVol1h)}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                Δ Tertimbang:{' '}
                <span className={effectiveWeightedChg >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                  {formatSignedPct(effectiveWeightedChg)}
                </span>
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5">
              <p className="text-[10px] text-slate-400">Dominasi Order Flow 1J</p>
              <p
                className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                  effectiveBuyPct >= 52
                    ? 'text-emerald-400'
                    : effectiveBuyPct <= 48
                    ? 'text-red-400'
                    : 'text-amber-300'
                }`}
              >
                {effectiveBuyPct.toFixed(1)}% Beli
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {effectiveBuys.toLocaleString('en-US')}B / {effectiveSells.toLocaleString('en-US')}J tx
              </p>
            </div>
            <div className="col-span-2 rounded-lg border border-slate-800 bg-[#090D16] px-2.5 py-2 space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                <span className="text-emerald-300">
                  Beli {effectiveBuyPct.toFixed(1)}% ({formatCompactUsd(heatData?.buyVolume1hEstUsd ?? local1hMetrics.buyVol1h)})
                </span>
                <span className="text-red-300">
                  Jual {(100 - effectiveBuyPct).toFixed(1)}% ({formatCompactUsd(heatData?.sellVolume1hEstUsd ?? local1hMetrics.sellVol1h)})
                </span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-red-500/70">
                <div
                  className="bg-emerald-400 transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, effectiveBuyPct))}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* AI Summary & Top 1H Volume Drivers */}
        <div className="rounded-lg border border-slate-800/90 bg-[#090D16] p-3 space-y-2">
          <div className="flex items-start gap-2 text-xs text-slate-200 leading-relaxed">
            <Sparkles className="h-3.5 w-3.5 text-cyan-400 shrink-0 mt-0.5" />
            <p>
              {heatError
                ? heatError
                : heatData?.aiNarrative ??
                  (loading
                    ? 'Mengumpulkan arus transaksi 1 jam terakhir dari DEX...'
                    : `Volume 1 jam tercatat ${formatCompactUsd(effectiveVol1h)} dengan rasio beli ${effectiveBuyPct.toFixed(
                        1
                      )}%.`)}
            </p>
          </div>

          {heatData?.topHeatDrivers && heatData.topHeatDrivers.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-800/80 pt-2 font-mono text-[11px] tabular-nums">
              <span className="text-slate-500">Penggerak 1J:</span>
              {heatData.topHeatDrivers.map((drv, idx) => {
                const matched = tokens.find(
                  (t) =>
                    t.mint.toLowerCase() === drv.mint.toLowerCase() &&
                    (!drv.chainId || !t.chainId || t.chainId === drv.chainId)
                );
                return (
                  <button
                    key={`${drv.chainId || 'chain'}-${drv.mint.toLowerCase()}-${drv.dexId || idx}`}
                    type="button"
                    onClick={() => matched && onSelectToken?.(matched)}
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    <strong className="text-slate-100">{drv.symbol}</strong>
                    <span className="text-slate-400">{formatCompactUsd(drv.volume1hUsd)}</span>
                    <span className={drv.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                      ({formatSignedPct(drv.priceChange1h)})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Cross-Chain & DEX Volume Comparison Bar Chart */}
      <div className="xl:col-span-6 rounded-xl border border-slate-800 bg-[#0F1623] p-4 flex flex-col justify-between space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <BarChart3 className="h-4 w-4 shrink-0 text-cyan-400" />
              <span>Perbandingan Volume Transaksi DEX &amp; Chain</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Pump.fun vs Raydium serta distribusi volume antar rantai secara real-time
            </p>
          </div>
          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#090D16] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setChartMode('dex')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'dex'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Pump.fun vs Raydium (DEX)
            </button>
            <button
              type="button"
              onClick={() => setChartMode('chain')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'chain'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Antar Chain ({chainComparison.length})
            </button>
          </div>
        </div>

        {/* Direct Pump.fun vs Raydium Side-by-Side Comparison Strip */}
        <div className="grid grid-cols-2 gap-2.5 font-mono text-[11px] tabular-nums">
          <div className="rounded-lg border border-emerald-500/30 bg-[#090D16] px-3 py-2 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] text-emerald-400 font-semibold">Pump.fun</p>
              <p className="text-xs font-semibold text-slate-100">
                {formatCompactUsd(dexComparison.pumpRow.volume1hUsd)}{' '}
                <span className="text-[10px] font-normal text-slate-400">1J</span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-slate-400">24J: {formatCompactUsd(dexComparison.pumpRow.volume24hUsd)}</p>
              <p className="text-[10px] text-slate-500">
                {dexComparison.pumpRow.txCount1h.toLocaleString('en-US')} tx · {dexComparison.pumpRow.pairCount} pair
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-sky-500/30 bg-[#090D16] px-3 py-2 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] text-sky-400 font-semibold">Raydium</p>
              <p className="text-xs font-semibold text-slate-100">
                {formatCompactUsd(dexComparison.raydiumRow.volume1hUsd)}{' '}
                <span className="text-[10px] font-normal text-slate-400">1J</span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-slate-400">24J: {formatCompactUsd(dexComparison.raydiumRow.volume24hUsd)}</p>
              <p className="text-[10px] text-slate-500">
                {dexComparison.raydiumRow.txCount1h.toLocaleString('en-US')} tx · {dexComparison.raydiumRow.pairCount} pair
              </p>
            </div>
          </div>
        </div>

        {/* Grouped Bar Chart (Volume 1H vs Volume 24H) */}
        <div className="h-[175px] w-full">
          {chartData.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-lg border border-slate-800/80 bg-[#090D16] text-xs text-slate-400">
              Menunggu data volume transaksi lintas chain...
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 2 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  axisLine={{ stroke: '#334155' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  tickFormatter={(v: number) => formatCompactUsd(v)}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(56, 189, 248, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#090D16',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    fontSize: '11px',
                    color: '#f1f5f9',
                  }}
                  formatter={(value, name) => [
                    formatCompactUsd(Number(value ?? 0) || 0),
                    name === 'volume1hUsd' ? 'Volume 1 Jam' : 'Volume 24 Jam',
                  ]}
                  labelFormatter={(label, payload) => {
                    const first = payload?.[0] as
                      | { payload?: { txCount1h?: number; pairCount?: number } }
                      | undefined;
                    const row = first?.payload;
                    const labelStr = String(label ?? '');
                    if (!row) return labelStr;
                    return `${labelStr} · ${row.pairCount ?? 0} pair · ${(row.txCount1h ?? 0).toLocaleString(
                      'en-US'
                    )} tx (1J)`;
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }}
                  formatter={(val) => (val === 'volume1hUsd' ? 'Volume 1 Jam' : 'Volume 24 Jam')}
                />
                <Bar
                  dataKey="volume1hUsd"
                  name="volume1hUsd"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={32}
                  isAnimationActive={false}
                >
                  {chartData.map((entry) => (
                    <Cell key={`v1h-${entry.key}`} fill={entry.color} />
                  ))}
                </Bar>
                <Bar
                  dataKey="volume24hUsd"
                  name="volume24hUsd"
                  fill="#334155"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={26}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </section>
  );
});

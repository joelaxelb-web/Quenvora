import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart2, Flame, LayoutGrid } from 'lucide-react';
import type { SolanaTokenMarket } from '../types/solana';
import { formatCompactUsd, formatPrice, formatSignedPct } from '../utils/solanaWallet';

interface MarketHeatmapProps {
  tokens: SolanaTokenMarket[];
  loading: boolean;
  selectedMint: string | null;
  spikeMultiplierThreshold: number;
  onSelectToken: (token: SolanaTokenMarket) => void;
  onOpenChart: (token: SolanaTokenMarket) => void;
}

type HeatmapTimeframe = '5m' | '1h' | '24h';

function getTimeframeChange(token: SolanaTokenMarket, tf: HeatmapTimeframe): number {
  if (tf === '5m') return token.priceChange5m;
  if (tf === '24h') return token.priceChange24h;
  return token.priceChange1h;
}

function getHeatmapTileStyle(
  pctChange: number,
  buyRatio1h: number,
  timeframe: HeatmapTimeframe,
  isSelected: boolean
): {
  bgStyle: React.CSSProperties;
  borderClass: string;
  pctClass: string;
  directionLabel: string;
} {
  const fullScalePct = timeframe === '24h' ? 28 : timeframe === '5m' ? 8 : 15;
  const absPct = Math.abs(pctChange);
  const ratioNorm = Math.min(1, Math.max(0.14, absPct / fullScalePct));
  const bullishBias = pctChange > 0 || (pctChange === 0 && buyRatio1h >= 52);
  const bearishBias = pctChange < 0 || (pctChange === 0 && buyRatio1h <= 48);

  if (Math.abs(pctChange) < 0.05 && !bullishBias && !bearishBias) {
    return {
      bgStyle: { backgroundColor: 'rgba(15, 23, 42, 0.92)' },
      borderClass: isSelected ? 'border-sky-400 ring-1 ring-sky-400/50' : 'border-slate-800',
      pctClass: 'text-slate-300',
      directionLabel: 'Neutral',
    };
  }

  if (pctChange >= 0) {
    // Bullish Green intensity scaled cleanly from subtle dark green to rich emerald
    const alpha = (0.14 + ratioNorm * 0.44).toFixed(3);
    const borderClass = isSelected
      ? 'border-sky-400 ring-1 ring-sky-400/60'
      : absPct >= fullScalePct * 0.45
      ? 'border-emerald-500/60 hover:border-emerald-400'
      : 'border-emerald-500/30 hover:border-emerald-400/60';
    return {
      bgStyle: {
        backgroundColor: `rgba(16, 185, 129, ${alpha})`,
      },
      borderClass,
      pctClass: ratioNorm >= 0.45 ? 'text-emerald-200' : 'text-emerald-300',
      directionLabel: 'Bullish',
    };
  }

  // Bearish Red intensity scaled cleanly from subtle dark red to rich crimson
  const alpha = (0.14 + ratioNorm * 0.44).toFixed(3);
  const borderClass = isSelected
    ? 'border-sky-400 ring-1 ring-sky-400/60'
    : absPct >= fullScalePct * 0.45
    ? 'border-red-500/60 hover:border-red-400'
    : 'border-red-500/30 hover:border-red-400/60';
  return {
    bgStyle: {
      backgroundColor: `rgba(239, 68, 68, ${alpha})`,
    },
    borderClass,
    pctClass: ratioNorm >= 0.45 ? 'text-red-200' : 'text-red-300',
    directionLabel: 'Bearish',
  };
}

export const MarketHeatmap: React.FC<MarketHeatmapProps> = React.memo(({
  tokens,
  loading,
  selectedMint,
  spikeMultiplierThreshold,
  onSelectToken,
  onOpenChart,
}) => {
  const [timeframe, setTimeframe] = useState<HeatmapTimeframe>('1h');

  const heatmapTokens = useMemo(() => {
    const eligible = tokens.filter((t) => t.liquidityUsd >= 5_000 || t.volume5m > 0);
    const seen = new Set<string>();
    return [...eligible]
      .sort((a, b) => {
        if (b.volumeSpikeRatio !== a.volumeSpikeRatio) {
          return b.volumeSpikeRatio - a.volumeSpikeRatio;
        }
        return b.volume5m - a.volume5m;
      })
      .filter((t) => {
        const k = `${(t.chainId || 'solana').toLowerCase()}:${t.mint.toLowerCase()}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 14);
  }, [tokens]);

  const { bullishCount, bearishCount, activeSpikeTotal } = useMemo(() => {
    let bull = 0;
    let bear = 0;
    let spikes = 0;
    for (const tok of heatmapTokens) {
      const chg = getTimeframeChange(tok, timeframe);
      if (chg >= 0) bull += 1;
      else bear += 1;
      if (tok.volumeSpikeRatio >= spikeMultiplierThreshold) spikes += 1;
    }
    return { bullishCount: bull, bearishCount: bear, activeSpikeTotal: spikes };
  }, [heatmapTokens, spikeMultiplierThreshold, timeframe]);

  const maxSpike = useMemo(
    () => Math.max(1, ...heatmapTokens.map((t) => t.volumeSpikeRatio)),
    [heatmapTokens]
  );

  return (
    <section
      aria-label="Multi-Chain Volume Spike Market Heatmap"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 space-y-3.5"
    >
      <div className="flex flex-col gap-3 border-b border-slate-800/80 pb-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <LayoutGrid className="h-4 w-4 text-emerald-400 shrink-0" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Market Heatmap · Highest Volume Spikes
            </h2>
            {heatmapTokens.length > 0 && (
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                · <span className="text-emerald-400">{bullishCount} Bullish</span> /{' '}
                <span className="text-red-400">{bearishCount} Bearish</span>
                {activeSpikeTotal > 0 ? ` · ${activeSpikeTotal} Spike` : ''}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Ranked by highest 5-minute volume spike ratio. Green intensity indicates bullish momentum, red indicates bearish pressure. Click any tile to inspect.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Color Intensity Legend */}
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-400">
            <span className="text-red-300 font-medium">Bearish</span>
            <span className="inline-flex h-2.5 w-2.5 rounded-xs bg-red-500/75" aria-hidden="true" />
            <span className="inline-flex h-2.5 w-2.5 rounded-xs bg-red-500/35" aria-hidden="true" />
            <span className="inline-flex h-2.5 w-2.5 rounded-xs bg-slate-800 border border-slate-700" aria-hidden="true" />
            <span className="inline-flex h-2.5 w-2.5 rounded-xs bg-emerald-500/35" aria-hidden="true" />
            <span className="inline-flex h-2.5 w-2.5 rounded-xs bg-emerald-500/75" aria-hidden="true" />
            <span className="text-emerald-300 font-medium">Bullish</span>
          </div>

          {/* Timeframe Selector */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
            {(
              [
                { id: '5m', label: '5m' },
                { id: '1h', label: '1h' },
                { id: '24h', label: '24h' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTimeframe(opt.id)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === opt.id
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && heatmapTokens.length === 0 ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="h-20 rounded-lg border border-slate-800 bg-[#090D16] animate-pulse"
            />
          ))}
        </div>
      ) : heatmapTokens.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-6 text-center text-xs text-slate-400">
          Waiting for DEX volume spike data...
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
          {heatmapTokens.map((token, idx) => {
            const pctChange = getTimeframeChange(token, timeframe);
            const isPositive = pctChange >= 0;
            const isSelected = selectedMint === token.mint;
            const isSpike = token.volumeSpikeRatio >= spikeMultiplierThreshold;
            const isTopLeader = idx < 2;
            const style = getHeatmapTileStyle(
              pctChange,
              token.buyRatio1h,
              timeframe,
              isSelected
            );
            const spikeBarPct = Math.min(100, Math.max(12, (token.volumeSpikeRatio / maxSpike) * 100));

            return (
              <div
                key={`${token.chainId || 'chain'}-${token.mint.toLowerCase()}-${token.pairAddress || idx}`}
                role="button"
                tabIndex={0}
                onClick={() => onSelectToken(token)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectToken(token);
                  }
                }}
                style={style.bgStyle}
                title={`${token.symbol} (${token.name}) · Price ${formatPrice(token.priceUsd)} · Spike ${token.volumeSpikeRatio.toFixed(1)}x · 5m Vol ${formatCompactUsd(token.volume5m)}`}
                className={`group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isTopLeader ? 'col-span-2 min-h-[88px]' : 'col-span-1 min-h-[84px]'
                } ${style.borderClass}`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span translate="no" className="notranslate font-display text-xs font-bold text-slate-50 truncate">
                        {token.symbol}
                      </span>
                      {isSpike && (
                        <Flame
                          className="h-3 w-3 shrink-0 text-amber-300"
                          aria-label="Volume Spike"
                        />
                      )}
                    </div>
                    <p translate="no" className="notranslate font-mono text-[10px] text-slate-300/90 tabular-nums truncate">
                      {token.volumeSpikeRatio.toFixed(1)}x Vol
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectToken(token);
                      onOpenChart(token);
                    }}
                    title={`Open ${token.symbol} Chart`}
                    aria-label={`Open ${token.symbol} Chart`}
                    className="rounded p-1 text-slate-300/80 opacity-80 hover:bg-slate-950/50 hover:text-white group-hover:opacity-100 transition-opacity shrink-0"
                  >
                    <BarChart2 className="h-3 w-3" />
                  </button>
                </div>

                <div className="mt-1.5 space-y-0.5">
                  <div
                    translate="no"
                    className={`notranslate inline-flex items-center gap-0.5 font-mono font-bold tabular-nums ${
                      isTopLeader ? 'text-sm' : 'text-xs'
                    } ${style.pctClass}`}
                  >
                    {isPositive ? (
                      <ArrowUpRight className="h-3 w-3 shrink-0" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3 shrink-0" />
                    )}
                    <span>{formatSignedPct(pctChange)}</span>
                  </div>
                  <div translate="no" className="notranslate flex items-center justify-between gap-1 font-mono text-[10px] text-slate-300/85 tabular-nums">
                    <span className="truncate">{formatCompactUsd(token.volume5m)}</span>
                    <span className="shrink-0">
                      {token.buyRatio1h.toFixed(0)}% B
                    </span>
                  </div>
                </div>

                {/* Volume Spike Intensity Indicator along bottom edge */}
                <div
                  className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-slate-950/50"
                  aria-hidden="true"
                >
                  <div
                    className={isPositive ? 'h-full bg-emerald-400/85' : 'h-full bg-red-400/85'}
                    style={{ width: `${spikeBarPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
});

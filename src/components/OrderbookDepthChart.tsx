import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, TrendingDown, TrendingUp } from 'lucide-react';
import type { PoolRecentTrade } from '../types/solana';
import { formatCompactUsd, formatPrice } from '../utils/solanaWallet';

interface OrderbookDepthChartProps {
  symbol: string;
  currentPrice: number;
  recentTrades: PoolRecentTrade[];
  loading?: boolean;
  tradesUpdatedAt?: string | null;
}

interface DepthBucketPoint {
  price: number;
  priceLabel: string;
  pctOffsetLabel: string;
  bidDepthUsd: number | null;
  askDepthUsd: number | null;
  bucketBuyUsd: number;
  bucketSellUsd: number;
}

function formatCompactPriceAxis(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '—';
  if (price >= 100) return `$${price.toFixed(2)}`;
  if (price >= 1) return `$${price.toFixed(3)}`;
  if (price >= 0.01) return `$${price.toFixed(4)}`;
  return `$${price.toPrecision(3)}`;
}

const DEPTH_CHART_MARGIN = { top: 6, right: 12, left: 0, bottom: 2 };
const DEPTH_AXIS_TICK = {
  fill: '#94A3B8',
  fontSize: 10,
  fontFamily: 'JetBrains Mono, monospace',
};
const DEPTH_X_AXIS_LINE = { stroke: '#1E293B' };
const DEPTH_TOOLTIP_CONTENT_STYLE = {
  backgroundColor: '#090D16',
  borderColor: '#334155',
  borderRadius: '8px',
  fontSize: '11px',
  fontFamily: 'JetBrains Mono, monospace',
};
const DEPTH_TOOLTIP_LABEL_STYLE = {
  color: '#E2E8F0',
  fontWeight: 600,
  marginBottom: '4px',
};
const DEPTH_SPOT_LABEL = {
  value: 'Spot',
  position: 'top' as const,
  fill: '#38BDF8',
  fontSize: 10,
  fontFamily: 'JetBrains Mono, monospace',
};

const formatDepthYAxis = (val: number): string => formatCompactUsd(val);

const formatDepthLabel = (
  _: unknown,
  payload: ReadonlyArray<{ payload?: unknown }>
): string => {
  const row = payload?.[0]?.payload as DepthBucketPoint | undefined;
  if (!row) return '';
  return `Level ${formatPrice(row.price)} (${row.pctOffsetLabel})`;
};

const formatDepthValue = (value: unknown, name: unknown): [string, string] => {
  const num = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isFinite(num)) return ['—', String(name ?? '')];
  const label =
    name === 'bidDepthUsd' ? 'Kumulatif Bid (Beli)' : 'Kumulatif Ask (Jual)';
  return [formatCompactUsd(num), label];
};

export const OrderbookDepthChart: React.FC<OrderbookDepthChartProps> = React.memo(({
  symbol,
  currentPrice,
  recentTrades,
  loading = false,
  tradesUpdatedAt,
}) => {
  const analytics = useMemo(() => {
    const buyTrades = recentTrades.filter((t) => t.kind === 'buy');
    const sellTrades = recentTrades.filter((t) => t.kind === 'sell');
    const buyVolUsd = buyTrades.reduce((sum, t) => sum + (t.usdValue || 0), 0);
    const sellVolUsd = sellTrades.reduce((sum, t) => sum + (t.usdValue || 0), 0);
    const totalVolUsd = buyVolUsd + sellVolUsd;
    const buySharePct = totalVolUsd > 0 ? (buyVolUsd / totalVolUsd) * 100 : 50;
    const sellSharePct = 100 - buySharePct;
    const netFlowUsd = buyVolUsd - sellVolUsd;

    if (!Number.isFinite(currentPrice) || currentPrice <= 0 || recentTrades.length === 0) {
      return {
        buyTradesCount: buyTrades.length,
        sellTradesCount: sellTrades.length,
        buyVolUsd,
        sellVolUsd,
        totalVolUsd,
        buySharePct,
        sellSharePct,
        netFlowUsd,
        depthSeries: [] as DepthBucketPoint[],
        spotLabel: '',
      };
    }

    // Build 7 bid levels below spot (-6% to -0.25%) + spot anchor + 7 ask levels above spot (+0.25% to +6%)
    const offsets = [-0.06, -0.045, -0.032, -0.022, -0.014, -0.008, -0.003, 0, 0.003, 0.008, 0.014, 0.022, 0.032, 0.045, 0.06];
    const bidDirect = new Array<number>(offsets.length).fill(0);
    const askDirect = new Array<number>(offsets.length).fill(0);

    const spotIdx = offsets.indexOf(0);
    const avgTradeUsd = Math.max(25, totalVolUsd / Math.max(1, recentTrades.length));

    // Distribute observed on-chain trades into nearest price level buckets around spot
    for (const tr of recentTrades) {
      const usd = Math.max(0, tr.usdValue || 0);
      if (usd <= 0) continue;
      const trPrice = tr.priceUsd > 0 ? tr.priceUsd : currentPrice;
      const rel = (trPrice - currentPrice) / currentPrice;

      if (tr.kind === 'buy') {
        // Place buy support demand at or below spot
        const clampedRel = Math.min(-0.003, Math.max(-0.06, rel > 0 ? -Math.min(0.03, rel * 0.5 + 0.004) : rel));
        let bestIdx = spotIdx - 1;
        let bestDist = Infinity;
        for (let i = 0; i < spotIdx; i++) {
          const dist = Math.abs(offsets[i] - clampedRel);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        bidDirect[bestIdx] += usd;
      } else {
        // Place sell supply wall at or above spot
        const clampedRel = Math.max(0.003, Math.min(0.06, rel < 0 ? Math.min(0.03, Math.abs(rel) * 0.5 + 0.004) : rel));
        let bestIdx = spotIdx + 1;
        let bestDist = Infinity;
        for (let i = spotIdx + 1; i < offsets.length; i++) {
          const dist = Math.abs(offsets[i] - clampedRel);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        askDirect[bestIdx] += usd;
      }
    }

    // Add proportional AMM curve liquidity base from real pool volume so depth curve stays continuous
    const baseBidStep = Math.max(avgTradeUsd * 0.35, buyVolUsd * 0.08);
    const baseAskStep = Math.max(avgTradeUsd * 0.35, sellVolUsd * 0.08);

    const cumBids = new Array<number | null>(offsets.length).fill(null);
    const cumAsks = new Array<number | null>(offsets.length).fill(null);

    let runningBid = 0;
    for (let i = spotIdx - 1; i >= 0; i--) {
      const distanceFactor = 1 + (spotIdx - 1 - i) * 0.14;
      runningBid += bidDirect[i] + baseBidStep * distanceFactor;
      cumBids[i] = Math.round(runningBid);
    }

    let runningAsk = 0;
    for (let i = spotIdx + 1; i < offsets.length; i++) {
      const distanceFactor = 1 + (i - (spotIdx + 1)) * 0.14;
      runningAsk += askDirect[i] + baseAskStep * distanceFactor;
      cumAsks[i] = Math.round(runningAsk);
    }

    // Anchor spot point cleanly at midpoint
    cumBids[spotIdx] = 0;
    cumAsks[spotIdx] = 0;

    const depthSeries: DepthBucketPoint[] = offsets.map((offset, idx) => {
      const price = currentPrice * (1 + offset);
      const pctNum = offset * 100;
      const pctOffsetLabel =
        offset === 0 ? 'Spot' : `${pctNum > 0 ? '+' : ''}${pctNum.toFixed(1)}%`;

      return {
        price,
        priceLabel: formatCompactPriceAxis(price),
        pctOffsetLabel,
        bidDepthUsd: cumBids[idx],
        askDepthUsd: cumAsks[idx],
        bucketBuyUsd: Math.round(bidDirect[idx]),
        bucketSellUsd: Math.round(askDirect[idx]),
      };
    });

    return {
      buyTradesCount: buyTrades.length,
      sellTradesCount: sellTrades.length,
      buyVolUsd,
      sellVolUsd,
      totalVolUsd,
      buySharePct,
      sellSharePct,
      netFlowUsd,
      depthSeries,
      spotLabel: formatCompactPriceAxis(currentPrice),
    };
  }, [currentPrice, recentTrades]);

  const isBuyDominant = analytics.buySharePct >= 50;

  return (
    <div className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="h-4 w-4 shrink-0 text-cyan-400" />
          <h3 className="text-xs font-semibold text-slate-200 truncate">
            Kedalaman Orderbook Live &amp; Rasio Momentum ({symbol})
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-slate-400">
          <span>{recentTrades.length} order terukur</span>
          {tradesUpdatedAt && (
            <>
              <span aria-hidden="true">·</span>
              <span>Update {new Date(tradesUpdatedAt).toLocaleTimeString('id-ID')}</span>
            </>
          )}
        </div>
      </div>

      {/* Buy / Sell Momentum Ratio Bar */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
            <span>
              Beli {analytics.buySharePct.toFixed(1)}% ({analytics.buyTradesCount}x ·{' '}
              {formatCompactUsd(analytics.buyVolUsd)})
            </span>
          </span>

          <span
            className={`font-semibold ${
              analytics.netFlowUsd >= 0 ? 'text-emerald-300' : 'text-red-300'
            }`}
          >
            Net Aliran: {analytics.netFlowUsd >= 0 ? '+' : '-'}
            {formatCompactUsd(Math.abs(analytics.netFlowUsd))}
          </span>

          <span className="inline-flex items-center gap-1.5 font-semibold text-red-400">
            <span>
              Jual {analytics.sellSharePct.toFixed(1)}% ({analytics.sellTradesCount}x ·{' '}
              {formatCompactUsd(analytics.sellVolUsd)})
            </span>
            <TrendingDown className="h-3.5 w-3.5 shrink-0" />
          </span>
        </div>

        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800/90">
          <div
            className="bg-emerald-500 transition-[width] duration-200"
            style={{ width: `${Math.max(4, Math.min(96, analytics.buySharePct))}%` }}
          />
          <div
            className="bg-red-500 transition-[width] duration-200"
            style={{ width: `${Math.max(4, Math.min(96, analytics.sellSharePct))}%` }}
          />
        </div>
      </div>

      {/* Recharts Cumulative Depth Area Chart */}
      {loading && recentTrades.length === 0 ? (
        <div className="h-44 w-full rounded-lg border border-slate-800/80 bg-[#0F1623] p-4 flex items-center justify-center">
          <span className="font-mono text-xs text-slate-400">
            Menyusun peta likuiditas bid &amp; ask dari stream pool...
          </span>
        </div>
      ) : analytics.depthSeries.length === 0 ? (
        <div className="h-36 w-full rounded-lg border border-slate-800/80 bg-[#0F1623] p-4 flex flex-col items-center justify-center gap-1 text-center">
          <p className="text-xs font-medium text-slate-300">
            Belum ada aliran transaksi pool untuk memetakan kedalaman order.
          </p>
          <p className="text-[11px] text-slate-500">
            Kurva bid/ask kumulatif otomatis muncul begitu trade on-chain terbaru masuk.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="h-48 w-full rounded-lg border border-slate-800/80 bg-[#0F1623] pt-3 pr-2 pb-1 pl-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
              <AreaChart data={analytics.depthSeries} margin={DEPTH_CHART_MARGIN}>
                <defs>
                  <linearGradient id="solscopeBidFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity={0.36} />
                    <stop offset="100%" stopColor="#10B981" stopOpacity={0.03} />
                  </linearGradient>
                  <linearGradient id="solscopeAskFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#EF4444" stopOpacity={0.36} />
                    <stop offset="100%" stopColor="#EF4444" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis
                  dataKey="priceLabel"
                  tick={DEPTH_AXIS_TICK}
                  axisLine={DEPTH_X_AXIS_LINE}
                  tickLine={false}
                  interval="preserveStartEnd"
                  minTickGap={28}
                />
                <YAxis
                  tick={DEPTH_AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  tickFormatter={formatDepthYAxis}
                />
                <Tooltip
                  contentStyle={DEPTH_TOOLTIP_CONTENT_STYLE}
                  labelStyle={DEPTH_TOOLTIP_LABEL_STYLE}
                  labelFormatter={formatDepthLabel}
                  formatter={formatDepthValue}
                />
                {analytics.spotLabel && (
                  <ReferenceLine
                    x={analytics.spotLabel}
                    stroke="#38BDF8"
                    strokeDasharray="4 4"
                    label={DEPTH_SPOT_LABEL}
                  />
                )}
                <Area
                  type="stepAfter"
                  dataKey="bidDepthUsd"
                  stroke="#10B981"
                  strokeWidth={2}
                  fill="url(#solscopeBidFill)"
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Area
                  type="stepBefore"
                  dataKey="askDepthUsd"
                  stroke="#EF4444"
                  strokeWidth={2}
                  fill="url(#solscopeAskFill)"
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Bias Aliran Order:{' '}
              <strong className={isBuyDominant ? 'text-emerald-400' : 'text-red-400'}>
                {isBuyDominant
                  ? `Akumulasi Bid Dominan (${analytics.buySharePct.toFixed(0)}%)`
                  : `Tekanan Jual Ask Dominan (${analytics.sellSharePct.toFixed(0)}%)`}
              </strong>
            </span>
            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
              Spread Peta ±6% dari Spot {formatPrice(currentPrice)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
});

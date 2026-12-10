import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Gauge,
  Newspaper,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  useAdaptiveVisibilityPolling,
  useSmoothPriceHistory,
} from '../hooks/useAdaptiveVisibilityPolling';
import type {
  CustomPriceAlertTarget,
  DirectRouteVerificationResponse,
  FollowWhaleChartAnalysis,
  MiniSentimentGaugeResult,
  OhlcvCandle,
  OhlcvTimeframe,
  PoolRecentTrade,
  SmartTechnicalEntrySignal,
  TokenPnlHistoryResponse,
  WalletTokenHolding,
  WalletTxHistoryItem,
  WhaleTradeSummary,
} from '../types/solana';
import {
  STORAGE_FOLLOWED_WHALES_KEY,
  STORAGE_PRICE_ALERTS_KEY,
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';
import { shouldUseRealtimeSseStream } from '../utils/staticApiFallback';
import type { PivotPointLevels } from '../utils/pivotPoints';
import {
  LightweightTokenChart,
  type ChartFibonacciOverlayLevels,
  type SmartEntryChartLevels,
} from './LightweightTokenChart';
import { OrderbookDepthChart } from './OrderbookDepthChart';
import { PivotPointCalculator } from './PivotPointCalculator';
import { PriceSparkline } from './PriceSparkline';
import { SmartEntryAssistantCard } from './SmartEntryAssistantCard';
import { TradingViewWidgetEmbed } from './TradingViewWidgetEmbed';
import { CoinAndLayer1NewsPanel } from './CoinAndLayer1NewsPanel';

export { STORAGE_PRICE_ALERTS_KEY, STORAGE_FOLLOWED_WHALES_KEY };

interface TokenChartPanelProps {
  mint?: string;
  pairAddress: string;
  chainId?: string;
  symbol: string;
  name?: string;
  currentPrice: number;
  dexUrl?: string;
  target50Price?: number;
  target2xPrice?: number;
  customAbovePrice?: number | null;
  customBelowPrice?: number | null;
  pivotLevels?: PivotPointLevels | null;
  smartLevels?: SmartEntryChartLevels | null;
  fibonacciLevels?: ChartFibonacciOverlayLevels | null;
  defaultShowFibonacci?: boolean;
  height?: number;
  onCandlesLoaded?: (candles: OhlcvCandle[], timeframe: OhlcvTimeframe) => void;
}

export const TokenChartPanel: React.FC<TokenChartPanelProps> = ({
  mint,
  pairAddress,
  chainId,
  symbol,
  name,
  currentPrice,
  dexUrl,
  target50Price,
  target2xPrice,
  customAbovePrice,
  customBelowPrice,
  pivotLevels,
  smartLevels,
  fibonacciLevels,
  defaultShowFibonacci = true,
  height = 280,
  onCandlesLoaded,
}) => {
  const chainMeta = getPumpFunChainMeta(chainId, mint);
  const dexLabel = getChainDexLabel(chainId, mint);
  return (
    <div className="space-y-3 min-w-0">
      {mint && (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 min-w-0 overflow-hidden">
          <div className="flex items-center gap-2 text-[11px] text-slate-300 min-w-0 w-full sm:w-auto sm:flex-1">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold shrink-0 ${chainMeta.badgeClass}`}
            >
              {chainMeta.shortLabel}
            </span>
            <span className="truncate">
              Chart Basis TradingView untuk <strong className="text-slate-100">{symbol}</strong> · Eksekusi beli/jual tetap manual agar aman
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto max-w-full min-w-0">
            <a
              href={buildChainDexTradeUrl({ action: 'buy', mint, pairAddress, chainId, dexUrl })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 transition-colors max-w-full min-w-0"
            >
              <span className="truncate">Beli {symbol} di {dexLabel}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            <a
              href={buildChainDexTradeUrl({ action: 'sell', mint, pairAddress, chainId, dexUrl })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/25 transition-colors max-w-full min-w-0"
            >
              <span className="truncate">Jual {symbol} di {dexLabel}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            <a
              href={buildPumpFunTradeUrl(mint, chainId)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 transition-colors max-w-full min-w-0"
            >
              <span className="truncate">Trade {symbol} di Pump.fun</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            {dexUrl && (
              <a
                href={dexUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#090D16] px-2 py-1 text-[11px] text-slate-300 hover:text-white whitespace-nowrap shrink-0"
              >
                <span>DEX</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            )}
          </div>
        </div>
      )}

      <LightweightTokenChart
        pairAddress={pairAddress}
        chainId={chainMeta.id}
        symbol={symbol}
        name={name}
        currentPrice={currentPrice}
        target50Price={target50Price}
        target2xPrice={target2xPrice}
        customAbovePrice={customAbovePrice}
        customBelowPrice={customBelowPrice}
        pivotLevels={pivotLevels}
        smartLevels={smartLevels}
        fibonacciLevels={fibonacciLevels}
        defaultShowFibonacci={defaultShowFibonacci}
        height={height}
        defaultTimeframe="1h"
        defaultShowRsi={true}
        defaultShowMacd={false}
        onCandlesLoaded={onCandlesLoaded}
      />
    </div>
  );
};

interface HeaderSmoothPriceHistoryProps {
  history: number[];
  targetPrice: number;
  active: boolean;
  isTabVisible: boolean;
  fallbackChangePct: number;
  isOverbought: boolean;
  isOversold: boolean;
}

const HeaderSmoothPriceHistory: React.FC<HeaderSmoothPriceHistoryProps> = React.memo(
  ({
    history,
    targetPrice,
    active,
    isTabVisible,
    fallbackChangePct,
    isOverbought,
    isOversold,
  }) => {
    const { series, deltaPct } = useSmoothPriceHistory({
      history,
      targetPrice,
      active,
      isTabVisible,
      fallbackChangePct,
    });
    const isRising = deltaPct >= 0;

    return (
      <div
        className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-2.5 py-1"
        title="Kurva riwayat harga 60fps (requestAnimationFrame) terhadap sinyal RSI entry"
      >
        {series.length >= 2 && (
          <PriceSparkline
            data={series}
            positive={isRising}
            width={62}
            height={18}
            animateRaf={true}
            isTabVisible={isTabVisible}
          />
        )}
        <span
          className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
            isOverbought
              ? 'text-amber-300'
              : isOversold
              ? 'text-emerald-300'
              : isRising
              ? 'text-emerald-400'
              : 'text-red-400'
          }`}
        >
          {isRising ? (
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <TrendingDown className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>
            {deltaPct >= 0 ? '+' : ''}
            {deltaPct.toFixed(1)}%
          </span>
        </span>
      </div>
    );
  }
);
HeaderSmoothPriceHistory.displayName = 'HeaderSmoothPriceHistory';

interface TokenChartModalProps {
  open: boolean;
  onClose: () => void;
  mint: string;
  pairAddress: string;
  chainId?: string;
  symbol: string;
  name?: string;
  currentPrice: number;
  priceHistory?: number[];
  priceChange1h?: number;
  dexUrl?: string;
  target50Price?: number;
  target2xPrice?: number;
  smartEntrySignal?: SmartTechnicalEntrySignal | null;
  activeWalletAddress?: string | null;
  walletTransactions?: WalletTxHistoryItem[];
  walletHoldings?: WalletTokenHolding[];
  walletSolPriceUsd?: number;
  onConnectWallet?: () => void;
  followedWhaleAddresses?: string[];
  onToggleFollowWhale?: (walletAddress: string) => void | Promise<void>;
  savedAlertsMap?: Record<string, CustomPriceAlertTarget>;
  onPriceAlertChange?: (alertsMap: Record<string, CustomPriceAlertTarget>) => void;
  fibonacciLevels?: ChartFibonacciOverlayLevels | null;
  defaultShowFibonacci?: boolean;
}

type ModalSubTab = 'trades' | 'follow_whale' | 'news' | 'pnl';

function formatSignedUsdValue(val: number): string {
  const abs = Math.abs(val);
  const formatted =
    abs >= 1000
      ? `$${abs.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
      : abs >= 1
      ? `$${abs.toFixed(2)}`
      : `$${abs.toFixed(4)}`;
  return `${val >= 0 ? '+' : '-'}${formatted}`;
}

function formatTokenQty(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1000) return abs.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (abs >= 1) return abs.toFixed(3);
  return abs.toFixed(6);
}

function readStoredAlerts(): Record<string, CustomPriceAlertTarget> {
  try {
    const raw = localStorage.getItem(STORAGE_PRICE_ALERTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, CustomPriceAlertTarget>) : {};
  } catch {
    return {};
  }
}

function readFollowedWhales(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_FOLLOWED_WHALES_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export const TokenChartModal: React.FC<TokenChartModalProps> = ({
  open,
  onClose,
  mint,
  pairAddress,
  chainId,
  symbol,
  name,
  currentPrice,
  priceHistory = [],
  priceChange1h = 0,
  dexUrl,
  target50Price,
  target2xPrice,
  smartEntrySignal,
  activeWalletAddress,
  walletTransactions = [],
  walletHoldings = [],
  walletSolPriceUsd = 0,
  onConnectWallet,
  followedWhaleAddresses,
  onToggleFollowWhale,
  savedAlertsMap,
  onPriceAlertChange,
  fibonacciLevels,
  defaultShowFibonacci = true,
}) => {
  const chainMeta = useMemo(() => getPumpFunChainMeta(chainId, mint), [chainId, mint]);
  const dexLabel = useMemo(() => getChainDexLabel(chainId, mint), [chainId, mint]);
  const explorerLabel = useMemo(() => getChainExplorerLabel(chainId, mint), [chainId, mint]);
  const isSolanaChain = chainMeta.id === 'solana';

  const [subTab, setSubTab] = useState<ModalSubTab>('trades');
  const [chartEngine, setChartEngine] = useState<'tv_dex' | 'tv_widget'>('tv_dex');
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [timeframe, setTimeframe] = useState<OhlcvTimeframe>('1m');
  const [pivotLevels, setPivotLevels] = useState<PivotPointLevels | null>(null);
  const [showPivotOnChart, setShowPivotOnChart] = useState(true);
  const [smartLevels, setSmartLevels] = useState<SmartEntryChartLevels | null>(null);
  const [showSmartOnChart, setShowSmartOnChart] = useState(true);
  const [quickBuySol, setQuickBuySol] = useState<number>(0.01);
  const [copiedMint, setCopiedMint] = useState(false);

  // Dynamic Verified Direct Purchase Liquidity Route State
  const [directRoute, setDirectRoute] = useState<DirectRouteVerificationResponse | null>(null);
  const [directRouteLoading, setDirectRouteLoading] = useState(false);
  const [directRouteError, setDirectRouteError] = useState<string | null>(null);
  const directRouteSeqRef = useRef(0);

  // Real-Time Auto-Streaming Trades + SSE Stream + Suspected Whale Detection State
  const [recentTrades, setRecentTrades] = useState<PoolRecentTrade[]>([]);
  const [tradesLoading, setTradesLoading] = useState(false);
  const [tradesError, setTradesError] = useState<string | null>(null);
  const [tradesUpdatedAt, setTradesUpdatedAt] = useState<string | null>(null);
  const [whaleThresholdUsd, setWhaleThresholdUsd] = useState<number>(1200);
  const [whaleOnlyFilter, setWhaleOnlyFilter] = useState(false);
  const [newTradeIds, setNewTradeIds] = useState<Record<string, number>>({});
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [liveStreamPrice, setLiveStreamPrice] = useState<number | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [streamCandles, setStreamCandles] = useState<{
    timeframe: OhlcvTimeframe;
    candles: OhlcvCandle[];
  } | null>(null);
  const seenTradeIdsRef = useRef<Set<string>>(new Set());

  // Whale Flow State for Follow Whale (Synced per authenticated wallet when prop provided)
  const [whales, setWhales] = useState<WhaleTradeSummary[]>([]);
  const [whalesLoading, setWhalesLoading] = useState(false);
  const [whalesError, setWhalesError] = useState<string | null>(null);
  const [localFollowedWhales, setLocalFollowedWhales] = useState<string[]>(readFollowedWhales);
  const [followBusyMap, setFollowBusyMap] = useState<Record<string, boolean>>({});
  const effectiveFollowedWhales = followedWhaleAddresses ?? localFollowedWhales;

  // Follow Whale AI Price Opportunity Analysis
  const [followAnalysis, setFollowAnalysis] = useState<FollowWhaleChartAnalysis | null>(null);
  const [analyzingFollow, setAnalyzingFollow] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);

  // Custom Price Alert Targets (Wallet-Scoped + Local Cache)
  const [aboveInput, setAboveInput] = useState<string>('');
  const [belowInput, setBelowInput] = useState<string>('');
  const [savedAlert, setSavedAlert] = useState<CustomPriceAlertTarget | null>(null);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);

  // Mini-Sentiment Gauge State (AI short-term trade confidence)
  const [miniSentiment, setMiniSentiment] = useState<MiniSentimentGaugeResult | null>(null);
  const [miniSentimentLoading, setMiniSentimentLoading] = useState(false);
  const [miniSentimentError, setMiniSentimentError] = useState<string | null>(null);

  // Token-Specific Wallet PnL History State
  const [tokenPnl, setTokenPnl] = useState<TokenPnlHistoryResponse | null>(null);
  const [tokenPnlLoading, setTokenPnlLoading] = useState(false);
  const [tokenPnlError, setTokenPnlError] = useState<string | null>(null);
  const walletHoldingForMint = useMemo(
    () => walletHoldings.find((h) => h.mint === mint) ?? null,
    [walletHoldings, mint]
  );

  const [syncedFibLevels, setSyncedFibLevels] = useState<ChartFibonacciOverlayLevels | null>(
    fibonacciLevels ?? null
  );
  const [showRsiOverlay, setShowRsiOverlay] = useState(false);
  const [showTrendlines, setShowTrendlines] = useState(true);
  const [showTrendStructure, setShowTrendStructure] = useState(true);

  const activeTokenKeyRef = useRef(`${mint}::${pairAddress}::${symbol}`);
  activeTokenKeyRef.current = `${mint}::${pairAddress}::${symbol}`;

  const tradesSectionRef = useRef<HTMLDivElement | null>(null);
  const resumeSyncCallbackRef = useRef<() => void>(() => {});

  const useSseStream = shouldUseRealtimeSseStream();

  // Dynamic browser-tab visibility adaptive polling hook (lighter cadence in static GitHub Pages mode to avoid GeckoTerminal 429)
  const visibilityPolling = useAdaptiveVisibilityPolling({
    enabled: open && Boolean(pairAddress),
    activeIntervalMs: useSseStream ? 900 : 12_000,
    unfocusedIntervalMs: useSseStream ? 1600 : 24_000,
    hiddenIntervalMs: useSseStream ? 10_000 : 60_000,
    onResumeVisible: () => {
      resumeSyncCallbackRef.current();
    },
  });

  const mappedAlert = mint ? savedAlertsMap?.[mint] ?? null : null;

  useEffect(() => {
    setSyncedFibLevels(fibonacciLevels ?? null);
  }, [fibonacciLevels, mint, pairAddress]);

  useEffect(() => {
    if (!open || !mint) return;
    setCandles([]);
    setRecentTrades([]);
    setWhales([]);
    setTradesUpdatedAt(null);
    setTradesError(null);
    setWhalesError(null);
    setAlertFeedback(null);
    setFollowAnalysis(null);
    setFollowError(null);
    setMiniSentiment(null);
    setMiniSentimentError(null);
    setSmartLevels(null);
    setPivotLevels(null);
    setDirectRoute(null);
    setDirectRouteError(null);
    setLiveStreamPrice(null);
    setStreamCandles(null);
    setTokenPnl(null);
    setTokenPnlError(null);
    setCopiedMint(false);
    setSyncedFibLevels(fibonacciLevels ?? null);
    seenTradeIdsRef.current = new Set();
    setNewTradeIds({});
    setNowTickMs(Date.now());
  }, [open, mint, pairAddress, symbol, activeWalletAddress, fibonacciLevels]);

  useEffect(() => {
    if (!open || !mint) return;
    const all = savedAlertsMap ?? readStoredAlerts();
    const existing = all[mint] ?? null;
    setSavedAlert(existing);
    setAboveInput(existing?.abovePrice ? String(existing.abovePrice) : '');
    setBelowInput(existing?.belowPrice ? String(existing.belowPrice) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    mint,
    mappedAlert?.abovePrice,
    mappedAlert?.belowPrice,
    mappedAlert?.updatedAt,
    mappedAlert?.isRetestSupport,
  ]);

  useEffect(() => {
    if (!open || !visibilityPolling.clockTickMs) return;
    const timer = window.setInterval(
      () => setNowTickMs(Date.now()),
      visibilityPolling.clockTickMs
    );
    return () => window.clearInterval(timer);
  }, [open, visibilityPolling.clockTickMs]);

  const tradesSeqRef = useRef(0);
  const whalesSeqRef = useRef(0);
  const sentimentSeqRef = useRef(0);

  const applyIncomingTradesBatch = useCallback(
    (
      incoming: PoolRecentTrade[],
      nextWhaleThreshold?: number,
      nextUpdatedAt?: string,
      nextSpotPrice?: number
    ) => {
      const nowMs = Date.now();
      if (seenTradeIdsRef.current.size > 0) {
        const arrived: Record<string, number> = {};
        for (const tr of incoming) {
          const key = tr.txHash || tr.id;
          if (key && !seenTradeIdsRef.current.has(key)) {
            arrived[key] = nowMs;
          }
        }
        if (Object.keys(arrived).length > 0) {
          setNewTradeIds((prev) => {
            const cleaned: Record<string, number> = {};
            for (const [k, ts] of Object.entries(prev)) {
              if (nowMs - ts < 3000) cleaned[k] = ts;
            }
            return { ...cleaned, ...arrived };
          });
        }
      }
      for (const tr of incoming) {
        const key = tr.txHash || tr.id;
        if (key) seenTradeIdsRef.current.add(key);
      }
      setRecentTrades(incoming);
      if (typeof nextWhaleThreshold === 'number' && nextWhaleThreshold > 0) {
        setWhaleThresholdUsd(nextWhaleThreshold);
      }
      if (typeof nextSpotPrice === 'number' && nextSpotPrice > 0) {
        setLiveStreamPrice(nextSpotPrice);
      } else if (incoming[0]?.priceUsd && incoming[0].priceUsd > 0) {
        setLiveStreamPrice(incoming[0].priceUsd);
      }
      setTradesUpdatedAt(nextUpdatedAt ?? new Date(nowMs).toISOString());
      setTradesError(null);
      setTradesLoading(false);
    },
    []
  );

  const fetchRecentTrades = useCallback(
    async (showSpin = true) => {
      if (!pairAddress) return;
      const seq = ++tradesSeqRef.current;
      const reqKey = `${mint}::${pairAddress}::${symbol}`;
      if (showSpin) {
        setTradesLoading(true);
        setTradesError(null);
      }
      try {
        const res = await fetch(
          `/api/solana/trades/${encodeURIComponent(pairAddress)}?chain=${encodeURIComponent(
            chainMeta.id
          )}`
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Gagal memuat transaksi real-time pool.');
        }
        const data = (await res.json()) as {
          trades: PoolRecentTrade[];
          whaleThresholdUsd?: number;
          spotPriceUsd?: number;
          updatedAt?: string;
        };
        if (seq !== tradesSeqRef.current || activeTokenKeyRef.current !== reqKey) return;
        applyIncomingTradesBatch(
          data.trades ?? [],
          data.whaleThresholdUsd,
          data.updatedAt,
          data.spotPriceUsd
        );
      } catch (err) {
        if (showSpin && seq === tradesSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setTradesError(err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi.');
        }
      } finally {
        if (showSpin && seq === tradesSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setTradesLoading(false);
        }
      }
    },
    [pairAddress, chainMeta.id, mint, symbol, applyIncomingTradesBatch]
  );

  const fetchPoolWhales = useCallback(
    async (showSpin = true) => {
      if (!pairAddress) return;
      const seq = ++whalesSeqRef.current;
      const reqKey = `${mint}::${pairAddress}::${symbol}`;
      if (showSpin) {
        setWhalesLoading(true);
        setWhalesError(null);
      }
      try {
        const res = await fetch(
          `/api/solana/whales/pool/${encodeURIComponent(pairAddress)}?chain=${encodeURIComponent(
            chainMeta.id
          )}`
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Gagal memuat arus wallet whale.');
        }
        const data = (await res.json()) as { whales: WhaleTradeSummary[] };
        if (seq !== whalesSeqRef.current || activeTokenKeyRef.current !== reqKey) return;
        setWhales(data.whales ?? []);
        setWhalesError(null);
      } catch (err) {
        if (showSpin && seq === whalesSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setWhalesError(err instanceof Error ? err.message : 'Gagal memuat data whale pool.');
        }
      } finally {
        if (showSpin && seq === whalesSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setWhalesLoading(false);
        }
      }
    },
    [pairAddress, chainMeta.id, mint, symbol]
  );

  const effectiveCurrentPrice =
    liveStreamPrice !== null && liveStreamPrice > 0 ? liveStreamPrice : currentPrice;

  const latestPriceRef = useRef(effectiveCurrentPrice);
  latestPriceRef.current = effectiveCurrentPrice;

  const fetchTokenPnlHistory = useCallback(
    async (forceRefresh = false) => {
      if (!open || !mint || !activeWalletAddress) {
        setTokenPnl(null);
        setTokenPnlError(null);
        return;
      }
      setTokenPnlLoading(true);
      setTokenPnlError(null);
      try {
        const params = new URLSearchParams();
        const px = latestPriceRef.current;
        if (px > 0) params.set('priceUsd', String(px));
        if (walletHoldingForMint) {
          params.set('holdingAmount', String(walletHoldingForMint.amount));
        }
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(
          `/api/solana/wallet/${encodeURIComponent(activeWalletAddress)}/token-pnl/${encodeURIComponent(
            mint
          )}?${params.toString()}`
        );
        const data = (await res.json().catch(() => ({}))) as TokenPnlHistoryResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `Gagal memuat riwayat PnL ${symbol} dari wallet.`);
        }
        setTokenPnl(data);
      } catch (err) {
        setTokenPnlError(
          err instanceof Error ? err.message : `Gagal memindai riwayat PnL ${symbol} wallet.`
        );
      } finally {
        setTokenPnlLoading(false);
      }
    },
    [activeWalletAddress, mint, open, symbol, walletHoldingForMint]
  );

  useEffect(() => {
    if (!open || !activeWalletAddress || !mint) return;
    if (subTab === 'pnl' || !tokenPnl) {
      void fetchTokenPnlHistory(false);
    }
  }, [open, activeWalletAddress, mint, subTab, fetchTokenPnlHistory]);

  const fetchMiniSentimentGauge = useCallback(
    async (candlesSnapshot?: OhlcvCandle[], tradesSnapshot?: PoolRecentTrade[]) => {
      if (!mint || !pairAddress || !symbol) return;
      const seq = ++sentimentSeqRef.current;
      const reqKey = `${mint}::${pairAddress}::${symbol}`;
      setMiniSentimentLoading(true);
      setMiniSentimentError(null);
      try {
        const res = await fetch('/api/chart/mini-sentiment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mint,
            pairAddress,
            symbol,
            name,
            currentPrice: latestPriceRef.current,
            candles: (candlesSnapshot ?? candles).slice(-12),
            recentTrades: tradesSnapshot ?? recentTrades,
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Gagal memuat mini-sentimen AI.');
        }
        const data = (await res.json()) as MiniSentimentGaugeResult;
        if (seq !== sentimentSeqRef.current || activeTokenKeyRef.current !== reqKey) return;
        setMiniSentiment(data);
      } catch (err) {
        if (seq === sentimentSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setMiniSentimentError(
            err instanceof Error ? err.message : 'Gagal memuat mini-sentimen pair.'
          );
        }
      } finally {
        if (seq === sentimentSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setMiniSentimentLoading(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mint, pairAddress, symbol, name]
  );

  const verifyDirectRoute = useCallback(async () => {
    if (!mint) return;
    const seq = ++directRouteSeqRef.current;
    setDirectRouteLoading(true);
    setDirectRouteError(null);
    try {
      const qs = new URLSearchParams({
        mint,
        pairAddress: pairAddress || '',
        amountSol: String(quickBuySol),
        chain: chainMeta.id,
      });
      const res = await fetch(`/api/solana/direct-route?${qs.toString()}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal memverifikasi pool likuiditas rute optimal.');
      }
      const data = (await res.json()) as DirectRouteVerificationResponse;
      if (seq === directRouteSeqRef.current) {
        setDirectRoute(data);
        setDirectRouteError(null);
      }
    } catch (err) {
      if (seq === directRouteSeqRef.current) {
        setDirectRouteError(
          err instanceof Error ? err.message : 'Gagal verifikasi pool DEX.'
        );
      }
    } finally {
      if (seq === directRouteSeqRef.current) {
        setDirectRouteLoading(false);
      }
    }
  }, [mint, pairAddress, quickBuySol, chainMeta.id]);

  useEffect(() => {
    if (!open || !mint) return;
    void verifyDirectRoute();
  }, [open, mint, verifyDirectRoute]);

  // Keep tab-return resync callback up to date with latest pair fetchers
  resumeSyncCallbackRef.current = () => {
    void fetchRecentTrades(false);
    void fetchPoolWhales(false);
  };

  // Unified real-time SSE stream per pair & timeframe with dynamic visibility-adaptive fallback polling
  const fallbackPollMsRef = useRef<number>(visibilityPolling.pollingIntervalMs ?? (useSseStream ? 900 : 12_000));
  fallbackPollMsRef.current = visibilityPolling.pollingIntervalMs ?? (useSseStream ? 900 : 12_000);

  useEffect(() => {
    if (!open || !pairAddress) {
      setStreamConnected(false);
      return;
    }

    let fallbackTimer: number | null = null;
    const startFallbackPoll = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
      }
      fallbackTimer = window.setInterval(() => {
        void fetchRecentTrades(false);
      }, fallbackPollMsRef.current);
    };
    const stopFallbackPoll = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    if (!shouldUseRealtimeSseStream()) {
      setStreamConnected(false);
      startFallbackPoll();
      return () => {
        stopFallbackPoll();
      };
    }

    const es = new EventSource(
      `/api/solana/stream/${encodeURIComponent(pairAddress)}?tf=${encodeURIComponent(
        timeframe
      )}&chain=${encodeURIComponent(chainMeta.id)}`
    );

    es.onopen = () => {
      setStreamConnected(true);
      stopFallbackPoll();
    };

    es.addEventListener('tick', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent<string>).data) as {
          priceUsd?: number;
          whaleThresholdUsd?: number;
          trades?: PoolRecentTrade[];
          updatedAt?: string;
        };
        setStreamConnected(true);
        stopFallbackPoll();
        applyIncomingTradesBatch(
          payload.trades ?? [],
          payload.whaleThresholdUsd,
          payload.updatedAt,
          payload.priceUsd
        );
      } catch {
        // Ignore malformed frame
      }
    });

    es.addEventListener('candle', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent<string>).data) as {
          timeframe?: OhlcvTimeframe;
          candles?: OhlcvCandle[];
        };
        if (payload.candles && payload.candles.length > 0) {
          setStreamCandles({
            timeframe: payload.timeframe ?? timeframe,
            candles: payload.candles,
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    es.onerror = () => {
      setStreamConnected(false);
      startFallbackPoll();
    };

    return () => {
      es.close();
      setStreamConnected(false);
      stopFallbackPoll();
    };
  }, [open, pairAddress, timeframe, chainMeta.id, applyIncomingTradesBatch, fetchRecentTrades, visibilityPolling.pollingIntervalMs]);

  useEffect(() => {
    if (!open || !pairAddress) return;
    void fetchRecentTrades(true);
    void fetchPoolWhales(true);
    void fetchMiniSentimentGauge([], []);
  }, [open, pairAddress, fetchRecentTrades, fetchPoolWhales, fetchMiniSentimentGauge]);

  // Dynamic browser-tab visibility whale flow polling
  useEffect(() => {
    if (!open || !pairAddress || !visibilityPolling.whaleIntervalMs) return;
    const whaleInterval = window.setInterval(() => {
      void fetchPoolWhales(false);
    }, visibilityPolling.whaleIntervalMs);
    return () => window.clearInterval(whaleInterval);
  }, [open, pairAddress, visibilityPolling.whaleIntervalMs, fetchPoolWhales]);

  const handleCandlesLoaded = useCallback(
    (loaded: OhlcvCandle[], tf: OhlcvTimeframe) => {
      setCandles(loaded);
      setTimeframe((prev) => (prev === tf ? prev : tf));
    },
    []
  );

  const handleSaveCustomAlert = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAbove = aboveInput.trim() ? Number(aboveInput.trim()) : null;
    const parsedBelow = belowInput.trim() ? Number(belowInput.trim()) : null;

    if (
      (parsedAbove !== null && (!Number.isFinite(parsedAbove) || parsedAbove <= 0)) ||
      (parsedBelow !== null && (!Number.isFinite(parsedBelow) || parsedBelow <= 0))
    ) {
      setAlertFeedback('Masukkan nilai harga USD yang valid (> 0).');
      return;
    }

    if (parsedAbove === null && parsedBelow === null) {
      setAlertFeedback('Isi minimal satu target harga atas atau bawah.');
      return;
    }

    const nextEntry: CustomPriceAlertTarget = {
      mint,
      pairAddress,
      symbol,
      abovePrice: parsedAbove,
      belowPrice: parsedBelow,
      updatedAt: new Date().toISOString(),
    };

    const all = { ...(savedAlertsMap ?? readStoredAlerts()) };
    all[mint] = nextEntry;
    try {
      localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage quota issues
    }
    setSavedAlert(nextEntry);
    onPriceAlertChange?.(all);
    setAlertFeedback(
      activeWalletAddress
        ? `Target alert tersimpan ke profil wallet (${shortenAddress(activeWalletAddress, 4)}).`
        : 'Target alert tersimpan.'
    );
  };

  const handleClearCustomAlert = () => {
    const all = { ...(savedAlertsMap ?? readStoredAlerts()) };
    delete all[mint];
    try {
      localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(all));
    } catch {
      // Ignore
    }
    setSavedAlert(null);
    setAboveInput('');
    setBelowInput('');
    onPriceAlertChange?.(all);
    setAlertFeedback('Target alert dihapus.');
  };

  const handleSaveRetestAlert = async (
    supportPrice: number
  ): Promise<{ telegramSynced: boolean; telegramActive: boolean }> => {
    const all = { ...(savedAlertsMap ?? readStoredAlerts()) };
    const existing = all[mint];
    const nextEntry: CustomPriceAlertTarget = {
      mint,
      pairAddress,
      symbol,
      abovePrice: existing?.abovePrice ?? null,
      belowPrice: supportPrice,
      isRetestSupport: true,
      retestSupportPrice: supportPrice,
      retestBaselinePrice: supportPrice,
      updatedAt: new Date().toISOString(),
    };

    all[mint] = nextEntry;
    try {
      localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage quota issues
    }
    setSavedAlert(nextEntry);
    setBelowInput(Number(supportPrice.toPrecision(7)).toString());
    onPriceAlertChange?.(all);
    setAlertFeedback(
      `Re-test Support Alert aktif di ${formatPrice(supportPrice)} (tersimpan & disinkronkan ke Telegram).`
    );

    try {
      const res = await fetch('/api/telegram/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceTargets: all,
          notifyPriceTarget: true,
        }),
      });
      if (!res.ok) {
        return { telegramSynced: false, telegramActive: false };
      }
      const data = (await res.json()) as {
        subscription?: { enabled?: boolean; chatId?: string };
      };
      return {
        telegramSynced: true,
        telegramActive: Boolean(
          data.subscription?.enabled && data.subscription?.chatId?.trim()
        ),
      };
    } catch {
      return { telegramSynced: false, telegramActive: false };
    }
  };

  const handleToggleFollowWhale = async (walletAddress: string) => {
    if (onToggleFollowWhale) {
      setFollowBusyMap((prev) => ({ ...prev, [walletAddress]: true }));
      try {
        await onToggleFollowWhale(walletAddress);
      } finally {
        setFollowBusyMap((prev) => ({ ...prev, [walletAddress]: false }));
      }
      return;
    }

    setLocalFollowedWhales((prev) => {
      const next = prev.includes(walletAddress)
        ? prev.filter((w) => w !== walletAddress)
        : [...prev, walletAddress];
      try {
        localStorage.setItem(STORAGE_FOLLOWED_WHALES_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleRunFollowWhaleAnalysis = async () => {
    setAnalyzingFollow(true);
    setFollowError(null);
    try {
      const res = await fetch('/api/chart/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          name,
          mint,
          chainId: chainMeta.id,
          pairAddress,
          currentPrice: effectiveCurrentPrice,
          timeframe,
          candles: candles.slice(-24),
          whales,
          recentTrades: recentTrades.slice(0, 25),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal menjalankan analisa peluang follow whale.');
      }
      const raw = (await res.json()) as Partial<FollowWhaleChartAnalysis> & {
        summary?: string;
        riskNote?: string;
      };
      const safeSignal: FollowWhaleChartAnalysis['signal'] =
        raw.signal === 'Follow Whale (Peluang Naik)' ||
        raw.signal === 'Hindari / Distribusi'
          ? raw.signal
          : 'Tunggu Konfirmasi';
      const normalized: FollowWhaleChartAnalysis = {
        mint: raw.mint || mint,
        symbol: raw.symbol || symbol,
        signal: safeSignal,
        targetUpsideRange:
          raw.targetUpsideRange ||
          (effectiveCurrentPrice > 0
            ? `${formatPrice(effectiveCurrentPrice * 1.12)} – ${formatPrice(effectiveCurrentPrice * 1.28)}`
            : 'Menunggu harga spot live.'),
        chartRead:
          raw.chartRead ||
          raw.summary ||
          `Struktur chart ${symbol} timeframe ${timeframe} dipantau dari data OHLCV live.`,
        whaleFlowRead:
          raw.whaleFlowRead ||
          `${whaleBuyers.length} wallet whale pembeli terdeteksi di pool ${symbol}.`,
        followStrategy:
          raw.followStrategy ||
          'Gunakan entry bertahap saat konfirmasi candle dan batas stop-loss ketat.',
        riskNotes:
          Array.isArray(raw.riskNotes) && raw.riskNotes.length > 0
            ? raw.riskNotes.map((r) => String(r)).filter(Boolean)
            : raw.riskNote
            ? [raw.riskNote]
            : ['Selalu perhatikan likuiditas pool dan slippage DEX sebelum eksekusi.'],
        analyzedAt: raw.analyzedAt || new Date().toISOString(),
      };
      setFollowAnalysis(normalized);
    } catch (err) {
      setFollowError(
        err instanceof Error ? err.message : 'Gagal menganalisa peluang chart dan flow whale.'
      );
    } finally {
      setAnalyzingFollow(false);
    }
  };

  if (!open) return null;

  const whaleBuyers = whales.filter((w) => w.totalBuyUsd > 0);

  // Unified header scan tags & exact Entry / SL / TP prices (synced with SmartEntryAssistant & Market Scanner)
  const headerScanSummary = (() => {
    let candleRsi: number | null = null;
    if (candles.length >= 6) {
      const closes = [...candles]
        .sort((a, b) => a.timestamp - b.timestamp)
        .map((c) => c.close)
        .filter((v) => Number.isFinite(v) && v > 0);
      if (closes.length >= 6) {
        const eff = closes.length >= 16 ? 14 : Math.max(4, closes.length - 2);
        let gainSum = 0;
        let lossSum = 0;
        for (let i = 1; i <= eff; i++) {
          const d = closes[i] - closes[i - 1];
          if (d >= 0) gainSum += d;
          else lossSum += Math.abs(d);
        }
        let avgGain = gainSum / eff;
        let avgLoss = lossSum / eff;
        for (let i = eff + 1; i < closes.length; i++) {
          const d = closes[i] - closes[i - 1];
          avgGain = (avgGain * (eff - 1) + (d > 0 ? d : 0)) / eff;
          avgLoss = (avgLoss * (eff - 1) + (d < 0 ? Math.abs(d) : 0)) / eff;
        }
        candleRsi =
          avgLoss <= 1e-12
            ? avgGain > 1e-12
              ? 85
              : 50
            : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(1));
      }
    }

    const rsi14 = candleRsi ?? smartEntrySignal?.rsi14 ?? null;
    const isOversold = rsi14 !== null ? rsi14 < 30 : Boolean(smartEntrySignal?.isOversold);
    const isOverbought =
      !isOversold &&
      (rsi14 !== null ? rsi14 > 70 : Boolean(smartEntrySignal?.isOverbought));

    const supportRef =
      smartLevels?.keySupportPrice ?? smartEntrySignal?.supportPrice ?? effectiveCurrentPrice * 0.96;
    const distToSupportPct =
      supportRef > 0 && effectiveCurrentPrice > 0
        ? ((effectiveCurrentPrice - supportRef) / supportRef) * 100
        : smartEntrySignal?.distanceToSupportPct ?? 99;
    const atSupportDemand =
      !isOverbought &&
      (Math.abs(distToSupportPct) <= 2.0 ||
        Boolean(smartLevels?.isNearDemand) ||
        Boolean(smartEntrySignal?.atSupportDemand));

    const entryPrice =
      smartLevels?.entryRef ??
      smartEntrySignal?.recommendedEntryPrice ??
      (atSupportDemand ? effectiveCurrentPrice : effectiveCurrentPrice * 0.975);
    const tp1Pct = smartLevels?.tp1Pct ?? smartEntrySignal?.recommendedTp1Pct ?? 25;
    const tp2Pct = smartLevels?.tp2Pct ?? smartEntrySignal?.recommendedTp2Pct ?? 45;
    const tp1Price =
      smartLevels?.tp1 ??
      smartEntrySignal?.recommendedTp1Price ??
      entryPrice * (1 + tp1Pct / 100);
    const tp2Price =
      smartLevels?.tp2 ??
      smartEntrySignal?.recommendedTp2Price ??
      entryPrice * (1 + tp2Pct / 100);
    const stopLossPrice =
      smartLevels?.stopLoss ??
      smartEntrySignal?.recommendedSlPrice ??
      entryPrice * 0.9;

    const isHighProbabilityEntry = (isOversold || atSupportDemand) && !isOverbought;

    return {
      rsi14,
      isOversold,
      isOverbought,
      atSupportDemand,
      distToSupportPct,
      supportRef,
      entryPrice,
      stopLossPrice,
      tp1Price,
      tp2Price,
      tp1Pct,
      tp2Pct,
      isHighProbabilityEntry,
    };
  })();

  const handleActivateHighProbHeaderAlert = async () => {
    const entryTarget =
      headerScanSummary.entryPrice > 0 ? headerScanSummary.entryPrice : effectiveCurrentPrice;
    const tpTarget = headerScanSummary.tp1Price;
    const all = readStoredAlerts();
    const nextEntry: CustomPriceAlertTarget = {
      mint,
      pairAddress,
      symbol,
      abovePrice: tpTarget,
      belowPrice: entryTarget,
      isRetestSupport: true,
      retestSupportPrice: entryTarget,
      retestBaselinePrice: effectiveCurrentPrice,
      updatedAt: new Date().toISOString(),
    };
    all[mint] = nextEntry;
    try {
      localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage quota issues
    }
    setSavedAlert(nextEntry);
    setAboveInput(Number(tpTarget.toPrecision(7)).toString());
    setBelowInput(Number(entryTarget.toPrecision(7)).toString());
    onPriceAlertChange?.(all);
    setAlertFeedback(
      `Alert High-Probability aktif: Entry Support ${formatPrice(entryTarget)} & TP1 ${formatPrice(tpTarget)} disinkronkan ke Telegram.`
    );
    await fetch('/api/telegram/subscription', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        priceTargets: all,
        notifyPriceTarget: true,
      }),
    }).catch(() => {});
  };

  const headerSparklinePoints = (() => {
    if (candles.length >= 3) {
      const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp).slice(-24);
      const pts = sorted.map((c) => c.close).filter((v) => Number.isFinite(v) && v > 0);
      if (effectiveCurrentPrice > 0 && pts.length > 0) {
        pts[pts.length - 1] = effectiveCurrentPrice;
      }
      return pts;
    }
    const base = priceHistory.filter((v) => Number.isFinite(v) && v > 0);
    if (
      effectiveCurrentPrice > 0 &&
      (base.length === 0 || base[base.length - 1] !== effectiveCurrentPrice)
    ) {
      return [...base, effectiveCurrentPrice];
    }
    return base;
  })();

  // Real-Time 1-Minute Whale Presence (high-volume whale tx count on this mint within last 60s)
  const whalePresence1m = (() => {
    const cutoffMs = nowTickMs - 60_000;
    const activeWhaleTxs = recentTrades.filter((tr) => {
      const ts = new Date(tr.timestamp).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) return false;
      return Boolean(tr.isWhale) || tr.usdValue >= whaleThresholdUsd;
    });
    let buyCount = 0;
    let sellCount = 0;
    let totalUsd = 0;
    const wallets = new Set<string>();
    for (const tr of activeWhaleTxs) {
      if (tr.kind === 'buy') buyCount += 1;
      else sellCount += 1;
      totalUsd += tr.usdValue;
      if (tr.walletAddress) wallets.add(tr.walletAddress);
    }
    return {
      txCount: activeWhaleTxs.length,
      uniqueWallets: wallets.size,
      buyCount,
      sellCount,
      totalUsd,
    };
  })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Chart spesifik ${symbol}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="token-chart-modal my-auto w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-700 bg-[#0F1623] p-5 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header + Automated Scan Tags + Trend Sparkline & Arrow + Explicit Entry & TP Prices */}
        <div className="space-y-3 border-b border-slate-800 pb-3.5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="font-display text-base font-bold text-slate-50">
                  Live Chart &amp; Transaksi Real-Time · {name ? `${name} (${symbol})` : symbol}
                </h3>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
                >
                  {chainMeta.shortLabel} · {chainMeta.label}
                </span>
                <span className="font-mono text-sm font-bold text-slate-100 tabular-nums">
                  {formatPrice(effectiveCurrentPrice)}
                </span>

                {/* Header Smooth 60fps requestAnimationFrame Price History Sparkline relative to RSI Signal */}
                <HeaderSmoothPriceHistory
                  history={headerSparklinePoints}
                  targetPrice={effectiveCurrentPrice}
                  active={open}
                  isTabVisible={visibilityPolling.isTabVisible}
                  fallbackChangePct={priceChange1h}
                  isOverbought={headerScanSummary.isOverbought}
                  isOversold={headerScanSummary.isOversold}
                />

                {headerScanSummary.isOversold && (
                  <span className="border border-emerald-500/45 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                    Oversold (RSI {headerScanSummary.rsi14?.toFixed(1) ?? '<30'})
                  </span>
                )}
                {!headerScanSummary.isOverbought && headerScanSummary.atSupportDemand && (
                  <span className="border border-cyan-500/45 bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-200">
                    At Support/Demand ({headerScanSummary.distToSupportPct >= 0 ? '+' : ''}
                    {headerScanSummary.distToSupportPct.toFixed(1)}% &le;2%)
                  </span>
                )}
                {headerScanSummary.isOverbought && (
                  <span className="border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                    Overbought (RSI {headerScanSummary.rsi14?.toFixed(1) ?? '>70'})
                  </span>
                )}

                {/* Real-Time Whale Presence Badge (Last 1-Minute Window on this Mint) */}
                <button
                  type="button"
                  onClick={() => {
                    setSubTab('trades');
                    setWhaleOnlyFilter(whalePresence1m.txCount > 0);
                    tradesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  title={`Transaksi whale bervolume tinggi (>= ${formatCompactUsd(whaleThresholdUsd)}) pada ${symbol} dalam 1 menit terakhir`}
                  className={`inline-flex items-center gap-1.5 border px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                    whalePresence1m.txCount > 0
                      ? whalePresence1m.buyCount >= whalePresence1m.sellCount
                        ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                        : 'border-amber-400/55 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                      : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {whalePresence1m.txCount > 0 && (
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400" />
                    </span>
                  )}
                  <span>
                    Whale Presence (1m): <strong>{whalePresence1m.txCount} tx</strong>
                    {whalePresence1m.txCount > 0
                      ? ` · ${whalePresence1m.buyCount}B/${whalePresence1m.sellCount}J · ${formatCompactUsd(whalePresence1m.totalUsd)}`
                      : ''}
                  </span>
                </button>
              </div>
              <p className="text-xs text-slate-400">
                Basis Chart TradingView ({timeframe}) · 60fps Real-Time · Volume, EMA, BB, VWAP, RSI, MACD &amp; Live Tape Whale
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto max-w-full">
              <a
                href={
                  directRoute?.optimalSwapUrl ||
                  buildChainDexTradeUrl({
                    action: 'buy',
                    mint,
                    pairAddress,
                    chainId: chainMeta.id,
                    dexUrl,
                    amountSol: isSolanaChain && quickBuySol > 0 ? quickBuySol : null,
                  })
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors max-w-full min-w-0"
              >
                <Wallet className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Beli {isSolanaChain && quickBuySol > 0 ? `${quickBuySol} SOL ` : ''}via{' '}
                  {directRoute?.optimalDexLabel ?? dexLabel}
                </span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup modal chart"
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white shrink-0 ml-auto sm:ml-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Exact Entry, Stop-Loss & Take-Profit Readout + High-Probability Alert Trigger */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
              <span className="text-sky-300">
                Entry Ideal: <strong className="text-slate-50">{formatPrice(headerScanSummary.entryPrice)}</strong>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-emerald-300">
                TP1 (+{headerScanSummary.tp1Pct.toFixed(0)}%):{' '}
                <strong className="text-emerald-200">{formatPrice(headerScanSummary.tp1Price)}</strong>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-emerald-400">
                TP2 (+{headerScanSummary.tp2Pct.toFixed(0)}%):{' '}
                <strong className="text-emerald-200">{formatPrice(headerScanSummary.tp2Price)}</strong>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-red-300">
                SL (ATR): <strong className="text-red-200">{formatPrice(headerScanSummary.stopLossPrice)}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleActivateHighProbHeaderAlert()}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                headerScanSummary.isHighProbabilityEntry
                  ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                  : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              }`}
            >
              <Bell className="h-3 w-3" />
              <span>
                {headerScanSummary.isHighProbabilityEntry
                  ? 'Trigger Alert High-Prob (Entry & TP)'
                  : 'Pasang Alert Entry & TP'}
              </span>
            </button>
          </div>

          {/* Synchronized Live Fibonacci Retracement Strip for Active Modal Token */}
          {syncedFibLevels && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-lg border border-yellow-500/25 bg-[#090D16] px-3 py-2 font-mono text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-slate-400">Fib ({symbol})</span>
                <span className="text-slate-300 font-semibold">
                  Hi {formatPrice(syncedFibLevels.swingHigh)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-sky-300">0.382</span>
                <span className="text-slate-100 font-semibold">
                  {formatPrice(syncedFibLevels.fib382)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-cyan-300">0.500</span>
                <span className="text-slate-100 font-semibold">
                  {formatPrice(syncedFibLevels.fib500)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-yellow-300 font-semibold">0.618</span>
                <span className="text-yellow-200 font-bold">
                  {formatPrice(syncedFibLevels.fib618)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-orange-300 font-semibold">0.786</span>
                <span className="text-orange-200 font-bold">
                  {formatPrice(syncedFibLevels.fib786)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Dynamic Liquidity-Verified Direct Purchase Routing Bar (Manual Confirmation Only) */}
        <div className="rounded-xl border border-emerald-500/25 bg-[#090D16] px-4 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-300">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  Direct Purchase · Rute DEX Terverifikasi Likuiditas untuk {symbol}
                </span>
                {directRouteLoading ? (
                  <span className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] text-sky-300">
                    <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                    Memverifikasi Pool...
                  </span>
                ) : directRoute ? (
                  <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300 tabular-nums">
                    Pool Terverifikasi ✓ · {directRoute.optimalDexLabel} · Liq{' '}
                    {formatCompactUsd(directRoute.optimalLiquidityUsd)} ·{' '}
                    {directRoute.poolsVerifiedCount} Pool Aktif
                    {directRoute.estimatedPriceImpactPct !== null
                      ? ` · Impact ${directRoute.estimatedPriceImpactPct.toFixed(2)}%`
                      : ''}
                  </span>
                ) : directRouteError ? (
                  <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                    Fallback Jupiter Langsung ({directRouteError})
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                <span>Mint: {shortenAddress(mint)}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(mint);
                      setCopiedMint(true);
                      window.setTimeout(() => setCopiedMint(false), 1800);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white"
                >
                  {copiedMint ? (
                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-2.5 w-2.5" />
                  )}
                  <span>{copiedMint ? 'Mint Disalin' : 'Salin Mint'}</span>
                </button>
                <span aria-hidden="true">·</span>
                <span>
                  Pair Optimal: {shortenAddress(directRoute?.optimalPairAddress || pairAddress)}
                </span>
                {directRoute && directRoute.jupiterRouteLabels.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-300">
                      Hops: {directRoute.jupiterRouteLabels.join(' → ')}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void verifyDirectRoute()}
                disabled={directRouteLoading}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-sky-500/40 hover:text-sky-300 disabled:opacity-50 transition-colors"
              >
                <RefreshCw
                  className={`h-3 w-3 ${directRouteLoading ? 'animate-spin' : ''}`}
                />
                <span>Verifikasi Ulang Rute</span>
              </button>
              <a
                href={
                  directRoute?.optimalSwapUrl ||
                  buildChainDexTradeUrl({
                    action: 'buy',
                    mint,
                    pairAddress,
                    chainId: chainMeta.id,
                    dexUrl,
                    amountSol: isSolanaChain && quickBuySol > 0 ? quickBuySol : null,
                  })
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
              >
                <span>
                  Direct Purchase ({symbol} · {directRoute?.optimalDexLabel ?? dexLabel})
                </span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href={buildPumpFunTradeUrl(mint, chainId)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition-colors whitespace-nowrap"
              >
                <span>Trade Pump.fun</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href={buildChainDexTradeUrl({
                  action: 'sell',
                  mint,
                  pairAddress,
                  chainId: chainMeta.id,
                  dexUrl,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25 transition-colors whitespace-nowrap"
              >
                <span>Jual di {dexLabel}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {directRoute && directRoute.pools.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/70 pt-2">
              <span className="text-[11px] text-slate-400 mr-1">
                Rute Pool Likuiditas Aktif:
              </span>
              {directRoute.pools.slice(0, 4).map((pool) => (
                <a
                  key={pool.pairAddress}
                  href={pool.swapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                    pool.pairAddress === directRoute.optimalPairAddress
                      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <span>{pool.dexLabel}</span>
                  <span className="text-slate-400">/{pool.quoteSymbol}</span>
                  <span className="tabular-nums text-slate-200">
                    {formatCompactUsd(pool.liquidityUsd)}
                  </span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-75" />
                </a>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
            {isSolanaChain ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Nominal SOL Otomatis:</span>
                {[0.01, 0.05, 0.1, 0.5, 1, 0].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setQuickBuySol(amt)}
                    className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                      quickBuySol === amt
                        ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 font-semibold'
                        : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {amt > 0 ? `${amt} SOL` : 'Custom di Jupiter'}
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-cyan-200 font-mono">
                Jaringan {chainMeta.label} ({chainMeta.nativeSymbol}) · Swap melalui Pump.fun atau {dexLabel}
              </div>
            )}
            <span className="text-[11px] text-slate-400">
              Konfirmasi &amp; tanda tangan transaksi tetap manual di wallet Anda agar aman.
            </span>
          </div>
        </div>

        {/* TradingView Chart Basis Switcher & Main Chart Overlay Checkboxes */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 w-full sm:w-auto max-w-full">
            <button
              type="button"
              onClick={() => setChartEngine('tv_dex')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors text-left sm:text-center max-w-full ${
                chartEngine === 'tv_dex'
                  ? 'bg-[#2962FF]/25 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              TradingView DEX Live (EMA · BB · VWAP · RSI · MACD)
            </button>
            <button
              type="button"
              onClick={() => setChartEngine('tv_widget')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors max-w-full ${
                chartEngine === 'tv_widget'
                  ? 'bg-[#2962FF]/25 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              TradingView Terminal Widget (Alat Gambar)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {chartEngine === 'tv_dex' && (
              <>
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    showRsiOverlay
                      ? 'border-purple-400/55 bg-purple-500/20 text-purple-200'
                      : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={showRsiOverlay}
                    onChange={(e) => setShowRsiOverlay(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-purple-400"
                  />
                  <span>Overlay RSI (14) di Chart Harga</span>
                </label>
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    showTrendlines
                      ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={showTrendlines}
                    onChange={(e) => setShowTrendlines(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-emerald-400"
                  />
                  <span>Trendline Otomatis (High/Low)</span>
                </label>
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    showTrendStructure
                      ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={showTrendStructure}
                    onChange={(e) => setShowTrendStructure(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-cyan-400"
                  />
                  <span>Bukti Trend &amp; BOS/CHoCH</span>
                </label>
              </>
            )}
            {dexUrl && (
              <a
                href={dexUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-slate-200"
              >
                <span>DexScreener Pool</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        {/* Candlestick Chart (TradingView Engine Basis) */}
        {chartEngine === 'tv_dex' ? (
          <LightweightTokenChart
            key={`${pairAddress}-${symbol}`}
            pairAddress={pairAddress}
            chainId={chainMeta.id}
            symbol={symbol}
            name={name}
            currentPrice={effectiveCurrentPrice}
            target50Price={target50Price}
            target2xPrice={target2xPrice}
            customAbovePrice={savedAlert?.abovePrice}
            customBelowPrice={savedAlert?.belowPrice}
            pivotLevels={showPivotOnChart ? pivotLevels : null}
            smartLevels={showSmartOnChart ? smartLevels : null}
            fibonacciLevels={fibonacciLevels}
            defaultShowFibonacci={defaultShowFibonacci}
            showRsiOverlay={showRsiOverlay}
            onShowRsiOverlayChange={setShowRsiOverlay}
            showTrendlines={showTrendlines}
            onShowTrendlinesChange={setShowTrendlines}
            showTrendStructure={showTrendStructure}
            onShowTrendStructureChange={setShowTrendStructure}
            recentTrades={recentTrades}
            height={290}
            externalTimeframe={timeframe}
            onTimeframeChange={setTimeframe}
            externalCandles={streamCandles?.candles}
            externalCandlesTf={streamCandles?.timeframe}
            streamConnected={streamConnected}
            isTabVisible={visibilityPolling.isTabVisible}
            onCandlesLoaded={handleCandlesLoaded}
            onResolvedFibChange={setSyncedFibLevels}
          />
        ) : (
          <TradingViewWidgetEmbed
            symbol={symbol}
            timeframe={timeframe}
            height={470}
            onSwitchToDexChart={() => setChartEngine('tv_dex')}
          />
        )}

        {/* Real-Time Orderbook Depth (Recharts) + Buy/Sell Momentum Ratio Below Main Chart */}
        <OrderbookDepthChart
          symbol={symbol}
          currentPrice={effectiveCurrentPrice}
          recentTrades={recentTrades}
          loading={tradesLoading}
          tradesUpdatedAt={tradesUpdatedAt}
        />

        {/* Daily Pivot Point Calculator (Auto Support & Resistance Levels) */}
        <PivotPointCalculator
          pairAddress={pairAddress}
          chainId={chainMeta.id}
          symbol={symbol}
          currentPrice={effectiveCurrentPrice}
          fallbackCandles={candles}
          showOnChart={showPivotOnChart}
          onToggleShowOnChart={() => setShowPivotOnChart((prev) => !prev)}
          onPivotLevelsChange={setPivotLevels}
          onApplyAlertLevel={(kind, price, levelName) => {
            const formatted = Number(price.toPrecision(7)).toString();
            if (kind === 'above') {
              setAboveInput(formatted);
              setAlertFeedback(
                `Level ${levelName} (${formatPrice(price)}) diisikan ke Target Atas. Klik Simpan Target.`
              );
            } else {
              setBelowInput(formatted);
              setAlertFeedback(
                `Level ${levelName} (${formatPrice(price)}) diisikan ke Support Bawah. Klik Simpan Target.`
              );
            }
          }}
        />

        {/* AI Smart Entry Assistant (Auto Demand/Support, ATR Volatility Stop-Loss & 25%-50% TP) */}
        <SmartEntryAssistantCard
          mint={mint}
          pairAddress={pairAddress}
          chainId={chainId}
          symbol={symbol}
          name={name}
          currentPrice={effectiveCurrentPrice}
          timeframe={timeframe}
          candles={candles}
          pivotLevels={pivotLevels}
          recentTrades={recentTrades}
          entrySol={quickBuySol > 0 ? quickBuySol : 0.01}
          directRoute={directRoute}
          showOnChart={showSmartOnChart}
          onToggleShowOnChart={() => setShowSmartOnChart((prev) => !prev)}
          onSmartLevelsChange={setSmartLevels}
          savedAlert={savedAlert}
          onSaveRetestAlert={handleSaveRetestAlert}
          onApplySlTpAlerts={(stopLossPrice, takeProfitPrice, meta) => {
            setBelowInput(Number(stopLossPrice.toPrecision(7)).toString());
            setAboveInput(Number(takeProfitPrice.toPrecision(7)).toString());
            setAlertFeedback(
              meta?.isAutoPreset
                ? `Preset "${meta.presetLabel ?? 'Strategy'}" otomatis mengisi SL (${formatPrice(stopLossPrice)}) & TP (${formatPrice(takeProfitPrice)}) ke form target.`
                : `Stop-Loss ATR (${formatPrice(stopLossPrice)}) & TP2 (${formatPrice(takeProfitPrice)}) diisi ke form alert. Klik Simpan Target.`
            );
          }}
        />

        {/* Mini-Sentiment AI Short-Term Confidence Gauge */}
        <div className="rounded-xl border border-slate-800 bg-[#090D16] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Gauge className="h-4 w-4 text-emerald-400" />
              <span>Mini-Sentimen AI · Keyakinan Trade Jangka Pendek ({symbol})</span>
            </div>
            <button
              type="button"
              disabled={miniSentimentLoading}
              onClick={() => fetchMiniSentimentGauge(candles, recentTrades)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${miniSentimentLoading ? 'animate-spin' : ''}`} />
              <span>{miniSentimentLoading ? 'Menganalisa...' : 'Perbarui Gauge'}</span>
            </button>
          </div>

          {miniSentimentError ? (
            <div className="pt-3 flex items-center justify-between gap-3 text-xs text-red-300">
              <span>{miniSentimentError}</span>
              <button
                type="button"
                onClick={() => fetchMiniSentimentGauge(candles, recentTrades)}
                className="rounded border border-red-500/40 px-2.5 py-1 text-[11px] hover:bg-red-500/10 shrink-0"
              >
                Coba Lagi
              </button>
            </div>
          ) : miniSentimentLoading && !miniSentiment ? (
            <div className="pt-3 grid grid-cols-1 gap-4 sm:grid-cols-12 items-center">
              <div className="sm:col-span-4 h-20 rounded-lg bg-slate-800/40" />
              <div className="sm:col-span-8 space-y-2">
                <div className="h-4 w-48 rounded bg-slate-800/40" />
                <div className="h-3 w-full rounded bg-slate-800/30" />
                <div className="h-3 w-3/4 rounded bg-slate-800/30" />
              </div>
            </div>
          ) : miniSentiment ? (
            <div className="pt-3 grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
              {/* Semi-Circular SVG Gauge */}
              <div className="sm:col-span-4 flex flex-col items-center justify-center">
                {(() => {
                  const score = Math.min(100, Math.max(0, miniSentiment.confidenceScore));
                  const arcLen = Math.PI * 52; // radius = 52
                  const dashOffset = arcLen * (1 - score / 100);
                  const strokeColor =
                    score >= 65 ? '#10B981' : score >= 40 ? '#F59E0B' : '#EF4444';
                  const textColor =
                    score >= 65
                      ? 'text-emerald-400'
                      : score >= 40
                      ? 'text-amber-400'
                      : 'text-red-400';

                  return (
                    <>
                      <svg
                        viewBox="0 0 140 82"
                        className="w-36 h-20 overflow-visible"
                        aria-label={`Skor keyakinan ${score} dari 100`}
                      >
                        <path
                          d="M 18 70 A 52 52 0 0 1 122 70"
                          fill="none"
                          stroke="#1E293B"
                          strokeWidth="10"
                          strokeLinecap="round"
                        />
                        <path
                          d="M 18 70 A 52 52 0 0 1 122 70"
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={arcLen}
                          strokeDashoffset={dashOffset}
                        />
                        <text
                          x="70"
                          y="62"
                          textAnchor="middle"
                          fill="#F8FAFC"
                          fontSize="20"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {score}
                        </text>
                        <text
                          x="70"
                          y="76"
                          textAnchor="middle"
                          fill="#94A3B8"
                          fontSize="9"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          / 100 CONFIDENCE
                        </text>
                      </svg>
                      <span className={`text-xs font-semibold ${textColor}`}>
                        {miniSentiment.bias}
                      </span>
                    </>
                  );
                })()}
              </div>

              {/* AI Short-Term Trade Context */}
              <div className="sm:col-span-8 space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-400">
                  <span>
                    Tekanan Beli Pool:{' '}
                    <strong
                      className={
                        miniSentiment.buyPressurePct >= 52 ? 'text-emerald-400' : 'text-red-400'
                      }
                    >
                      {miniSentiment.buyPressurePct.toFixed(1)}%
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Diperbarui {new Date(miniSentiment.analyzedAt).toLocaleTimeString('id-ID')}
                  </span>
                </div>
                <p className="text-slate-200 leading-relaxed">{miniSentiment.shortTermOutlook}</p>
                <p className="text-[11px] text-emerald-300">
                  <strong>Fokus Jangka Pendek: </strong>
                  {miniSentiment.actionHint}
                </p>
              </div>
            </div>
          ) : null}
        </div>

        {/* Custom Price Alert Target Form (Persisted to localStorage) */}
        <form
          onSubmit={handleSaveCustomAlert}
          className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Bell className="h-4 w-4 text-amber-400" />
              <span>Atur Target Alert Harga Kustom ({symbol})</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500">Preset cepat:</span>
              <button
                type="button"
                onClick={() => setAboveInput((effectiveCurrentPrice * 1.25).toPrecision(6))}
                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-emerald-400 hover:border-emerald-500/50"
              >
                +25%
              </button>
              <button
                type="button"
                onClick={() => setAboveInput((effectiveCurrentPrice * 1.5).toPrecision(6))}
                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-emerald-400 hover:border-emerald-500/50"
              >
                +50%
              </button>
              <button
                type="button"
                onClick={() => setAboveInput((effectiveCurrentPrice * 2).toPrecision(6))}
                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-emerald-400 hover:border-emerald-500/50"
              >
                2x
              </button>
              <button
                type="button"
                onClick={() => setBelowInput((effectiveCurrentPrice * 0.85).toPrecision(6))}
                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-red-400 hover:border-red-500/50"
              >
                -15%
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-4 space-y-1">
              <label
                htmlFor="alert-above-price"
                className="block text-[11px] text-slate-400"
              >
                Alert Breakout / Target Atas (USD)
              </label>
              <input
                id="alert-above-price"
                type="number"
                step="any"
                min="0"
                value={aboveInput}
                onChange={(e) => setAboveInput(e.target.value)}
                placeholder={`Contoh: ${(effectiveCurrentPrice * 1.5).toPrecision(5)}`}
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4 space-y-1">
              <label
                htmlFor="alert-below-price"
                className="block text-[11px] text-slate-400"
              >
                Alert Support / Stop-Loss Bawah (USD)
              </label>
              <input
                id="alert-below-price"
                type="number"
                step="any"
                min="0"
                value={belowInput}
                onChange={(e) => setBelowInput(e.target.value)}
                placeholder={`Contoh: ${(effectiveCurrentPrice * 0.85).toPrecision(5)}`}
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4 flex items-center gap-2">
              <button
                type="submit"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                Simpan Target
              </button>
              {savedAlert && (
                <button
                  type="button"
                  onClick={handleClearCustomAlert}
                  aria-label="Hapus target alert"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-300 hover:text-red-300 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {(alertFeedback || savedAlert) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                {savedAlert ? (
                  <>
                    Target aktif:{' '}
                    {savedAlert.abovePrice && (
                      <strong className="font-mono text-purple-300">
                        Atas &ge; {formatPrice(savedAlert.abovePrice)}
                      </strong>
                    )}
                    {savedAlert.abovePrice && savedAlert.belowPrice && ' · '}
                    {savedAlert.belowPrice && (
                      <strong className="font-mono text-rose-300">
                        Bawah &le; {formatPrice(savedAlert.belowPrice)}
                      </strong>
                    )}
                  </>
                ) : (
                  'Belum ada target tersimpan.'
                )}
              </span>
              {alertFeedback && <span className="text-emerald-400">{alertFeedback}</span>}
            </div>
          )}
        </form>

        {/* Sub-Tabs: Real-Time Auto-Streaming Transactions + Whale Marks & Follow Whale Analysis */}
        <div ref={tradesSectionRef} className="rounded-xl border border-slate-800 bg-[#090D16]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#0F1623] p-1">
                <button
                  type="button"
                  onClick={() => setSubTab('trades')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'trades'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Live Transaksi Real-Time ({recentTrades.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('follow_whale')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'follow_whale'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Follow Whale &amp; Peluang Harga ({whaleBuyers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('news')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'news'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Newspaper className="h-3.5 w-3.5 text-sky-400" />
                  <span>Berita X &amp; Google</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('pnl')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'pnl'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Receipt className="h-3.5 w-3.5 text-emerald-400" />
                  <span>
                    Riwayat PnL Wallet{tokenPnl ? ` (${tokenPnl.matchedTxCount})` : ''}
                  </span>
                </button>
              </div>

              {subTab === 'trades' && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300 tabular-nums">
                  <span className="relative flex h-2 w-2">
                    <span
                      className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                        visibilityPolling.isTabVisible
                          ? 'animate-ping bg-emerald-400'
                          : 'bg-amber-400'
                      }`}
                    />
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        visibilityPolling.isTabVisible ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                  </span>
                  {streamConnected ? 'Real-Time SSE · Live Tape' : 'Auto-stream Live'} ·{' '}
                  {visibilityPolling.syncModeLabel}
                  {tradesUpdatedAt
                    ? ` · ${new Date(tradesUpdatedAt).toLocaleTimeString('id-ID')}`
                    : ''}
                </span>
              )}
            </div>

            {subTab === 'trades' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWhaleOnlyFilter((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                    whaleOnlyFilter
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                      : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:border-amber-500/40'
                  }`}
                >
                  <span>
                    {whaleOnlyFilter ? 'Menampilkan Whale Saja' : 'Filter Whale'} (
                    {recentTrades.filter((t) => t.isWhale).length})
                  </span>
                </button>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  Mark Whale &ge; {formatCompactUsd(whaleThresholdUsd)}
                </span>
              </div>
            ) : subTab === 'follow_whale' ? (
              <button
                type="button"
                disabled={analyzingFollow}
                onClick={handleRunFollowWhaleAnalysis}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {analyzingFollow ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {analyzingFollow
                    ? 'Menganalisa Chart & Whale...'
                    : 'Analisa Peluang Harga (Follow Whale)'}
                </span>
              </button>
            ) : subTab === 'news' ? null : (
              <div className="flex flex-wrap items-center gap-2">
                {activeWalletAddress ? (
                  <>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      Wallet: <strong className="text-slate-200">{shortenAddress(activeWalletAddress, 4)}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={tokenPnlLoading}
                      onClick={() => void fetchTokenPnlHistory(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${tokenPnlLoading ? 'animate-spin' : ''}`} />
                      <span>{tokenPnlLoading ? 'Memindai RPC...' : 'Segarkan PnL RPC'}</span>
                    </button>
                  </>
                ) : onConnectWallet ? (
                  <button
                    type="button"
                    onClick={onConnectWallet}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    <span>Hubungkan Wallet</span>
                  </button>
                ) : null}
              </div>
            )}
          </div>

          {subTab === 'trades' ? (() => {
            const buyTrades = recentTrades.filter((t) => t.kind === 'buy');
            const sellTrades = recentTrades.filter((t) => t.kind === 'sell');
            const whaleTradesCount = recentTrades.filter((t) => t.isWhale).length;
            const buyVolUsd = buyTrades.reduce((s, t) => s + t.usdValue, 0);
            const sellVolUsd = sellTrades.reduce((s, t) => s + t.usdValue, 0);
            const displayedTrades = whaleOnlyFilter
              ? recentTrades.filter((t) => t.isWhale)
              : recentTrades;

            return (
              <div className="space-y-2">
                {recentTrades.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0B111E] px-4 py-2 font-mono text-[11px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-emerald-400">
                        Beli: <strong>{buyTrades.length}x</strong> ({formatCompactUsd(buyVolUsd)})
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-red-400">
                        Jual: <strong>{sellTrades.length}x</strong> ({formatCompactUsd(sellVolUsd)})
                      </span>
                    </div>
                    <span className="text-amber-300 font-semibold">
                      Terduga Whale Terdeteksi: {whaleTradesCount} tx
                    </span>
                  </div>
                )}

                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  {tradesError ? (
                    <div className="p-4 text-xs text-red-300">{tradesError}</div>
                  ) : (
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                          <th className="py-2.5 pl-4 pr-2">Waktu</th>
                          <th className="px-2 py-2.5">Aksi &amp; Status</th>
                          <th className="px-2 py-2.5 text-right">Jumlah {symbol}</th>
                          <th className="px-2 py-2.5 text-right">Nilai USD</th>
                          <th className="px-2 py-2.5 text-right">Harga Eksekusi</th>
                          <th className="px-2 py-2.5">Wallet Trader</th>
                          <th className="py-2.5 pl-2 pr-4 text-right">Tx</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 text-xs font-mono tabular-nums">
                        {tradesLoading && recentTrades.length === 0 ? (
                          Array.from({ length: 5 }).map((_, i) => (
                            <tr key={i} className="h-10">
                              <td colSpan={7} className="px-4 py-2">
                                <div className="h-4 w-full rounded bg-slate-800/50" />
                              </td>
                            </tr>
                          ))
                        ) : displayedTrades.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center font-sans text-xs text-slate-400">
                              {whaleOnlyFilter
                                ? `Belum ada transaksi terduga whale (>= ${formatCompactUsd(whaleThresholdUsd)}) pada feed live saat ini.`
                                : 'Belum ada transaksi on-chain terbaru yang tercatat di pool ini.'}
                            </td>
                          </tr>
                        ) : (
                          displayedTrades.map((tr) => {
                            const txKey = tr.txHash || tr.id;
                            const isFresh = Boolean(txKey && newTradeIds[txKey]);
                            const isWhale = Boolean(tr.isWhale);
                            const rowBg = isWhale
                              ? tr.kind === 'buy'
                                ? 'bg-cyan-500/[0.08] hover:bg-cyan-500/[0.14]'
                                : 'bg-amber-500/[0.08] hover:bg-amber-500/[0.14]'
                              : isFresh
                              ? tr.kind === 'buy'
                                ? 'bg-emerald-500/10'
                                : 'bg-red-500/10'
                              : 'hover:bg-slate-800/30';

                            return (
                              <tr key={tr.id} className={`h-10 transition-colors ${rowBg}`}>
                                <td className="py-2 pl-4 pr-2 text-slate-400 whitespace-nowrap">
                                  {new Date(tr.timestamp).toLocaleTimeString('id-ID')}
                                </td>
                                <td className="px-2 py-2 whitespace-nowrap">
                                  <div className="inline-flex items-center gap-2">
                                    <span
                                      className={`inline-flex items-center gap-1 font-sans font-semibold ${
                                        tr.kind === 'buy' ? 'text-emerald-400' : 'text-red-400'
                                      }`}
                                    >
                                      {tr.kind === 'buy' ? (
                                        <ArrowUpRight className="h-3.5 w-3.5" />
                                      ) : (
                                        <ArrowDownRight className="h-3.5 w-3.5" />
                                      )}
                                      {tr.kind === 'buy' ? 'Beli' : 'Jual'}
                                    </span>
                                    {isWhale && (
                                      <span
                                        className={`border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                          tr.whaleTier === 'Mega Whale'
                                            ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                                            : 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                                        }`}
                                        title={
                                          tr.liquiditySharePct !== undefined
                                            ? `Transaksi besar terduga whale (${tr.liquiditySharePct}% dari likuiditas pool)`
                                            : 'Transaksi besar terduga whale'
                                        }
                                      >
                                        {tr.whaleTier === 'Mega Whale' ? 'MEGA WHALE' : 'WHALE'}
                                        {tr.liquiditySharePct && tr.liquiditySharePct >= 0.5
                                          ? ` · ${tr.liquiditySharePct.toFixed(1)}% Liq`
                                          : ''}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-2 py-2 text-right text-slate-200 whitespace-nowrap">
                                  {tr.tokenAmount >= 1000
                                    ? tr.tokenAmount.toLocaleString('en-US', { maximumFractionDigits: 1 })
                                    : tr.tokenAmount.toFixed(4)}
                                </td>
                                <td
                                  className={`px-2 py-2 text-right font-semibold whitespace-nowrap ${
                                    isWhale
                                      ? tr.kind === 'buy'
                                        ? 'text-cyan-200'
                                        : 'text-amber-200'
                                      : 'text-slate-100'
                                  }`}
                                >
                                  {formatCompactUsd(tr.usdValue)}
                                </td>
                                <td className="px-2 py-2 text-right text-slate-300 whitespace-nowrap">
                                  {tr.priceUsd > 0 ? formatPrice(tr.priceUsd) : '—'}
                                </td>
                                <td className="px-2 py-2 text-slate-400 whitespace-nowrap">
                                  <a
                                    href={buildChainExplorerAccountUrl(
                                      tr.walletAddress,
                                      chainMeta.id,
                                      dexUrl
                                    )}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="hover:text-emerald-300 hover:underline"
                                  >
                                    {shortenAddress(tr.walletAddress, 4)}
                                  </a>
                                </td>
                                <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                                  {tr.txHash ? (
                                    <a
                                      href={buildChainExplorerTxUrl(tr.txHash, chainMeta.id, dexUrl)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-sans text-[11px] text-slate-400 hover:text-white"
                                    >
                                      <span>{explorerLabel}</span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          })() : subTab === 'follow_whale' ? (
            <div className="p-4 space-y-4">
              {followError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                  {followError}
                </div>
              )}

              {followAnalysis && (
                <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <span className="font-semibold text-slate-300">
                      Analisa Peluang Harga (Chart {timeframe} + Arus Whale)
                    </span>
                    <span
                      className={`font-display text-sm font-bold ${
                        followAnalysis.signal === 'Follow Whale (Peluang Naik)'
                          ? 'text-emerald-400'
                          : followAnalysis.signal === 'Tunggu Konfirmasi'
                          ? 'text-amber-400'
                          : 'text-red-400'
                      }`}
                    >
                      {followAnalysis.signal}
                    </span>
                  </div>

                  <p className="font-mono text-emerald-300 font-medium">
                    Proyeksi Rentang Target: {followAnalysis.targetUpsideRange}
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-slate-300">
                    <div className="rounded border border-slate-800 bg-[#090D16] p-3 space-y-1">
                      <p className="font-semibold text-slate-200">Struktur Chart</p>
                      <p className="text-slate-400 leading-relaxed">{followAnalysis.chartRead}</p>
                    </div>
                    <div className="rounded border border-slate-800 bg-[#090D16] p-3 space-y-1">
                      <p className="font-semibold text-slate-200">Arus Wallet Whale Pembeli</p>
                      <p className="text-slate-400 leading-relaxed">{followAnalysis.whaleFlowRead}</p>
                    </div>
                  </div>

                  <p className="rounded border border-emerald-500/20 bg-emerald-500/5 p-3 text-slate-200 leading-relaxed">
                    <strong className="text-emerald-300">Strategi Follow Whale: </strong>
                    {followAnalysis.followStrategy}
                  </p>

                  <ul className="space-y-1 text-[11px] text-slate-400">
                    {(Array.isArray(followAnalysis.riskNotes) ? followAnalysis.riskNotes : []).map((note, idx) => (
                      <li key={idx}>· {note}</li>
                    ))}
                  </ul>
                </div>
              )}

              {whalesError ? (
                <div className="text-xs text-red-300">{whalesError}</div>
              ) : whalesLoading && whales.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  Memetakan wallet whale yang membeli {symbol}...
                </div>
              ) : whaleBuyers.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  Belum ada transaksi pembelian besar (&ge;$200) yang terdeteksi pada pool {symbol} di jendela waktu terbaru.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {whaleBuyers.map((w) => {
                    const isFollowed = effectiveFollowedWhales.includes(w.walletAddress);
                    const isBusy = Boolean(followBusyMap[w.walletAddress]);
                    return (
                      <div
                        key={w.walletAddress}
                        className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Wallet className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <a
                              href={buildChainExplorerAccountUrl(
                                w.walletAddress,
                                chainMeta.id,
                                dexUrl
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono text-xs font-semibold text-slate-100 hover:text-emerald-300 truncate"
                            >
                              {shortenAddress(w.walletAddress, 5)}
                            </a>
                            {w.isRoutineAccumulator && (
                              <span className="text-[11px] font-medium text-emerald-400 whitespace-nowrap">
                                · Rutin
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleFollowWhale(w.walletAddress)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                              isFollowed
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                            }`}
                          >
                            <Bookmark
                              className="h-3 w-3"
                              fill={isFollowed ? 'currentColor' : 'none'}
                            />
                            {isBusy ? 'Menyimpan...' : isFollowed ? 'Diikuti' : 'Follow Whale'}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-slate-300">
                          <span>
                            {w.buyCount}x Beli ({formatCompactUsd(w.totalBuyUsd)}) · {w.sellCount}x Jual
                          </span>
                          <span className={w.netBuyUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                            Net {w.netBuyUsd >= 0 ? '+' : '-'}
                            {formatCompactUsd(Math.abs(w.netBuyUsd))}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : subTab === 'news' ? (
            <div className="p-4">
              <CoinAndLayer1NewsPanel
                symbol={symbol}
                name={name}
                mint={mint}
                chainId={chainId}
                compact
              />
            </div>
          ) : (() => {
            if (!activeWalletAddress) {
              return (
                <div className="p-8 text-center space-y-3">
                  <Wallet className="mx-auto h-6 w-6 text-slate-400" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-100">
                      Hubungkan Wallet untuk Melacak Riwayat PnL {symbol}
                    </p>
                    <p className="mx-auto max-w-md text-xs text-slate-400">
                      Tab ini menarik riwayat transaksi wallet Solana Anda secara langsung untuk menghitung harga rata-rata beli, Realized PnL, Unrealized PnL, dan profit/loss per transaksi khusus untuk token {symbol}.
                    </p>
                  </div>
                  {onConnectWallet && (
                    <button
                      type="button"
                      onClick={onConnectWallet}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      <span>Hubungkan Wallet Solana</span>
                    </button>
                  )}
                </div>
              );
            }

            if (tokenPnlLoading && !tokenPnl) {
              return (
                <div className="p-6 space-y-3">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-20 rounded-lg border border-slate-800 bg-[#0F1623] animate-pulse"
                      />
                    ))}
                  </div>
                  <p className="text-center text-xs text-slate-400">
                    Memindai riwayat transaksi wallet ({shortenAddress(activeWalletAddress, 4)}) untuk token {symbol} via Solana Mainnet RPC...
                  </p>
                </div>
              );
            }

            if (tokenPnlError && !tokenPnl) {
              return (
                <div className="p-6 text-center space-y-3">
                  <p className="text-xs text-red-300">{tokenPnlError}</p>
                  <button
                    type="button"
                    onClick={() => void fetchTokenPnlHistory(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${tokenPnlLoading ? 'animate-spin' : ''}`} />
                    <span>{tokenPnlLoading ? 'Memuat Ulang...' : 'Coba Muat Ulang'}</span>
                  </button>
                </div>
              );
            }

            if (!tokenPnl) {
              return null;
            }

            const livePx = effectiveCurrentPrice > 0 ? effectiveCurrentPrice : tokenPnl.currentPriceUsd;
            const holdingQty = walletHoldingForMint?.amount ?? tokenPnl.currentHoldingTokens;
            const holdingValueUsd = holdingQty * livePx;
            const remainingCost = tokenPnl.remainingCostBasisUsd;
            const liveUnrealizedUsd =
              holdingQty > 0 && remainingCost > 0
                ? holdingValueUsd - remainingCost
                : tokenPnl.unrealizedPnlUsd;
            const liveUnrealizedPct =
              remainingCost > 0
                ? (liveUnrealizedUsd / remainingCost) * 100
                : tokenPnl.unrealizedPnlPct;
            const liveTotalPnlUsd = tokenPnl.realizedPnlUsd + liveUnrealizedUsd;
            const deployedBase = tokenPnl.totalBoughtUsd > 0 ? tokenPnl.totalBoughtUsd : remainingCost;
            const liveTotalPnlPct =
              deployedBase > 0 ? (liveTotalPnlUsd / deployedBase) * 100 : tokenPnl.totalPnlPct;
            const effectiveSolPx = walletSolPriceUsd > 0 ? walletSolPriceUsd : tokenPnl.solPriceUsd;

            return (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-1">
                    <span className="text-[11px] font-medium text-slate-400">
                      Total PnL ({symbol})
                    </span>
                    <div
                      className={`font-mono text-base font-bold tabular-nums ${
                        liveTotalPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedUsdValue(liveTotalPnlUsd)}
                      {liveTotalPnlPct !== null && (
                        <span className="ml-1.5 text-xs font-semibold">
                          ({liveTotalPnlPct >= 0 ? '+' : ''}
                          {liveTotalPnlPct.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                      Total Fee: {tokenPnl.totalFeesSol.toFixed(5)} SOL
                      {effectiveSolPx > 0
                        ? ` (~$${(tokenPnl.totalFeesSol * effectiveSolPx).toFixed(2)})`
                        : ''}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-1">
                    <span className="text-[11px] font-medium text-slate-400">Realized PnL</span>
                    <div
                      className={`font-mono text-base font-bold tabular-nums ${
                        tokenPnl.realizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedUsdValue(tokenPnl.realizedPnlUsd)}
                      {tokenPnl.realizedPnlPct !== null && (
                        <span className="ml-1.5 text-xs font-semibold">
                          ({tokenPnl.realizedPnlPct >= 0 ? '+' : ''}
                          {tokenPnl.realizedPnlPct.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {tokenPnl.winTrades}W / {tokenPnl.lossTrades}L · Terjual $
                      {tokenPnl.totalSoldUsd.toFixed(2)}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-1">
                    <span className="text-[11px] font-medium text-slate-400">
                      Unrealized PnL &amp; Holding
                    </span>
                    <div
                      className={`font-mono text-base font-bold tabular-nums ${
                        liveUnrealizedUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedUsdValue(liveUnrealizedUsd)}
                      {liveUnrealizedPct !== null && (
                        <span className="ml-1.5 text-xs font-semibold">
                          ({liveUnrealizedPct >= 0 ? '+' : ''}
                          {liveUnrealizedPct.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                      Saldo: {formatTokenQty(holdingQty)} {symbol} ($
                      {holdingValueUsd.toFixed(2)})
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-1">
                    <span className="text-[11px] font-medium text-slate-400">
                      Avg Entry vs Harga Sekarang
                    </span>
                    <div className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                      {tokenPnl.avgBuyPriceUsd ? formatPrice(tokenPnl.avgBuyPriceUsd) : '—'}
                      <span className="mx-1.5 text-slate-500">/</span>
                      <span className="text-emerald-300">{formatPrice(livePx)}</span>
                    </div>
                    <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                      Total Beli: {formatTokenQty(tokenPnl.totalBoughtTokens)} {symbol} ($
                      {tokenPnl.totalBoughtUsd.toFixed(2)})
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0B111E] px-3 py-2 text-[11px] text-slate-400">
                  <span>
                    Memindai <strong className="font-mono text-slate-200">{tokenPnl.scannedTxCount}</strong> transaksi sukses terbaru wallet &middot; Ditemukan{' '}
                    <strong className="font-mono text-emerald-300">{tokenPnl.matchedTxCount}</strong> transaksi token {symbol}
                    {walletTransactions.length > 0
                      ? ` (Total ${walletTransactions.length} tx wallet tersinkron)`
                      : ''}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    Metode: Weighted-Avg Cost Basis · {new Date(tokenPnl.fetchedAt).toLocaleTimeString('id-ID')}
                  </span>
                </div>

                <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-lg border border-slate-800">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-800 bg-[#0F1623] text-[11px] font-medium text-slate-400">
                        <th className="py-2.5 pl-4 pr-2">Waktu</th>
                        <th className="px-2 py-2.5">Aksi</th>
                        <th className="px-2 py-2.5 text-right">Jumlah {symbol}</th>
                        <th className="px-2 py-2.5 text-right">Harga Eksekusi</th>
                        <th className="px-2 py-2.5 text-right">Nilai USD</th>
                        <th className="px-2 py-2.5 text-right">Realized PnL</th>
                        <th className="px-2 py-2.5 text-right">Fee</th>
                        <th className="py-2.5 pl-2 pr-4 text-right">Tx</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 font-mono text-xs tabular-nums">
                      {tokenPnl.trades.length === 0 ? (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-4 py-8 text-center font-sans text-xs text-slate-400"
                          >
                            {holdingQty > 0
                              ? `Wallet memegang ${formatTokenQty(holdingQty)} ${symbol} (~$${holdingValueUsd.toFixed(
                                  2
                                )}), namun transaksinya berada di luar ${tokenPnl.scannedTxCount} transaksi wallet terbaru.`
                              : `Belum ditemukan transaksi swap atau transfer untuk ${symbol} pada ${tokenPnl.scannedTxCount} riwayat transaksi terbaru wallet Anda.`}
                          </td>
                        </tr>
                      ) : (
                        tokenPnl.trades.map((tr) => {
                          const isBuySide = tr.side === 'buy' || tr.side === 'transfer_in';
                          const sideLabel =
                            tr.side === 'buy'
                              ? 'Beli'
                              : tr.side === 'sell'
                              ? 'Jual'
                              : tr.side === 'transfer_in'
                              ? 'Masuk'
                              : 'Keluar';
                          return (
                            <tr key={tr.signature} className="h-10 hover:bg-slate-800/30">
                              <td className="py-2 pl-4 pr-2 text-slate-400 whitespace-nowrap">
                                {new Date(tr.timestamp).toLocaleString('id-ID', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </td>
                              <td className="px-2 py-2 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 font-sans font-semibold ${
                                    isBuySide ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  {isBuySide ? (
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  ) : (
                                    <ArrowDownRight className="h-3.5 w-3.5" />
                                  )}
                                  {sideLabel}
                                </span>
                              </td>
                              <td
                                className={`px-2 py-2 text-right whitespace-nowrap ${
                                  isBuySide ? 'text-emerald-300' : 'text-red-300'
                                }`}
                              >
                                {isBuySide ? '+' : '-'}
                                {formatTokenQty(tr.absTokenAmount)}
                              </td>
                              <td className="px-2 py-2 text-right text-slate-200 whitespace-nowrap">
                                {tr.executionPriceUsd ? formatPrice(tr.executionPriceUsd) : '—'}
                              </td>
                              <td className="px-2 py-2 text-right text-slate-100 whitespace-nowrap">
                                ${tr.estimatedUsd >= 1 ? tr.estimatedUsd.toFixed(2) : tr.estimatedUsd.toFixed(4)}
                              </td>
                              <td className="px-2 py-2 text-right whitespace-nowrap">
                                {tr.realizedPnlUsd !== null ? (
                                  <span
                                    className={
                                      tr.realizedPnlUsd >= 0
                                        ? 'font-semibold text-emerald-400'
                                        : 'font-semibold text-red-400'
                                    }
                                  >
                                    {formatSignedUsdValue(tr.realizedPnlUsd)}
                                    {tr.realizedPnlPct !== null && (
                                      <span className="ml-1 text-[10px]">
                                        ({tr.realizedPnlPct >= 0 ? '+' : ''}
                                        {tr.realizedPnlPct.toFixed(1)}%)
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                              <td className="px-2 py-2 text-right text-slate-400 whitespace-nowrap">
                                {tr.feeSol.toFixed(5)}
                              </td>
                              <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                                <a
                                  href={tr.explorerUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-sans text-[11px] text-slate-400 hover:text-white"
                                >
                                  <span>Solscan</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};

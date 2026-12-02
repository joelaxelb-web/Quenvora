import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Bell,
  BellOff,
  Check,
  ExternalLink,
  EyeOff,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import type {
  DismissedEntryCoin,
  EarlyWhaleEntryCoin,
  EarlyWhaleEntryResponse,
  FollowedWhaleProfile,
  PumpFunChainId,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerTxUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  isPumpFunToken,
  shortenAddress,
} from '../utils/solanaWallet';
import {
  calculateWhaleTrustScore,
  evaluateCoinExpectancyProfile,
} from '../utils/expectancy';
import { DismissedCoinsManager } from './DismissedCoinsManager';

interface EarlyWhaleEntryDashboardProps {
  selectedChain?: PumpFunChainId;
  followedWhales: FollowedWhaleProfile[];
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onOpenChart: (token: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name: string;
    priceUsd: number;
    url: string;
    chainId?: string;
  }) => void;
  onAddWatchlist: (mint: string) => void;
  onOpenWhaleRadar: () => void;
  pushNotifyEnabled?: boolean;
  onTogglePushNotify?: () => void;
  browserPermission?: NotificationPermission | 'unsupported';
  onRequestBrowserPermission?: () => Promise<void> | void;
  recentPushCount?: number;
  onEarlyWhaleDetected?: (
    entries: EarlyWhaleEntryCoin[],
    options?: { isTest?: boolean }
  ) => void;
  dismissedCoins?: DismissedEntryCoin[];
  onDismissCoin?: (coin: {
    mint: string;
    symbol?: string;
    name?: string;
    reason?: string;
  }) => void;
  onRestoreCoin?: (mint: string) => void;
  onClearDismissedCoins?: () => void;
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
}

const FALLBACK_SUB50K_TEST_COIN: EarlyWhaleEntryCoin = {
  mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  pairAddress: '8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj',
  dexId: 'raydium',
  symbol: 'EARLYSOL',
  name: 'Early Whale Test Microcap',
  priceUsd: 0.00042,
  priceChange5m: 14.6,
  priceChange1h: 32.8,
  priceChange24h: 48.2,
  volume5m: 18400,
  volume1h: 41200,
  volume24h: 89500,
  liquidityUsd: 28400,
  marketCap: 112000,
  pairAgeHours: 2.5,
  pairAgeLabel: '2j',
  url: 'https://dexscreener.com/solana',
  riskLevel: 'Rendah',
  rugSafetyScore: 88,
  mintAuthorityRenounced: true,
  freezeAuthorityDisabled: true,
  top10HoldersPct: 16.4,
  devDumpDetected: false,
  safetyNotes: ['Mint Nonaktif', 'Freeze Nonaktif', 'Bebas Dev Dump', 'Likuiditas <$50K'],
  source: 'followed_whale',
  target25PriceUsd: 0.00042 * 1.25,
  target50PriceUsd: 0.00042 * 1.5,
  stopLossPriceUsd: 0.00042 * 0.905,
  strictFilterPassed: true,
  strictFilterReasons: [
    'Whale Win-Rate 76% (>=70%) · Akumulasi $3,450 (>=$1K)',
    'Lolos Seleksi Ketat EV+ · TP 25%-50%',
  ],
  minWinRateRequired: 70,
  minAccumulationUsdRequired: 1000,
  expectancy: evaluateCoinExpectancyProfile({
    priceUsd: 0.00042,
    liquidityUsd: 28400,
    marketCap: 112000,
    buyPressurePct: 68,
    rugSafetyScore: 88,
    mintAuthorityRenounced: true,
    freezeAuthorityDisabled: true,
    devDumpDetected: false,
    top10HoldersPct: 16.4,
    priceChange1h: 32.8,
    priceChange24h: 48.2,
    whaleWinRatePct: 76,
    whaleTrackScore: 82,
    repeatWhaleCount: 2,
  }),
  whaleTrustScore: 84,
  whaleTrustTier: 'A-Tier (Trust 75–84)',
  whaleTrustBreakdown: {
    winRateContribution: 38.6,
    profitFactorContribution: 32.1,
    safetyAccumContribution: 12.1,
  },
  accumulatedByWhale: {
    walletAddress: '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1',
    walletLabel: 'Smart Money Followed #1',
    actionLabel: 'Akumulasi Awal (<$50K Liq)',
    accumulatedUsd: 3450,
    totalAccumulatedUsd: 3450,
    winRatePct: 76,
    tokenAmount: 8214285,
    accumulatedAt: new Date().toISOString(),
    isFollowed: true,
  },
};

const DEFAULT_AUTO_REFRESH_INTERVAL_SEC = 10;
type EarlyFilterMode = 'strict_ev' | 'low_risk' | 'all';
type EarlySortMode = 'trust_score' | 'profit_factor' | 'expectancy' | 'newest';

const AutoRefreshChip: React.FC<{
  autoRefreshEnabled: boolean;
  isAutoRefreshPaused: boolean;
  intervalSec: number;
  resetNonce: number;
  onToggle: () => void;
  onTickDue: () => void;
}> = React.memo(({ autoRefreshEnabled, isAutoRefreshPaused, intervalSec, resetNonce, onToggle, onTickDue }) => {
  const [countdownSec, setCountdownSec] = useState(intervalSec);
  const onTickDueRef = useRef(onTickDue);
  onTickDueRef.current = onTickDue;

  useEffect(() => {
    setCountdownSec(intervalSec);
  }, [intervalSec, resetNonce]);

  useEffect(() => {
    if (!autoRefreshEnabled || isAutoRefreshPaused) return;
    setCountdownSec(intervalSec);
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setCountdownSec((prev) => {
        if (prev <= 1) {
          onTickDueRef.current();
          return intervalSec;
        }
        return prev - 1;
      });
    }, 1000);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        onTickDueRef.current();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [autoRefreshEnabled, isAutoRefreshPaused, intervalSec]);

  return (
    <button
      type="button"
      onClick={onToggle}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
        autoRefreshEnabled && !isAutoRefreshPaused
          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
          : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-slate-200'
      }`}
    >
      <RefreshCw
        className={`h-3 w-3 ${autoRefreshEnabled && !isAutoRefreshPaused ? 'animate-spin' : ''}`}
      />
      <span>
        Auto-Refresh:{' '}
        {isAutoRefreshPaused ? 'JEDA' : autoRefreshEnabled ? `${countdownSec}d` : 'OFF'}
      </span>
    </button>
  );
});

export const EarlyWhaleEntryDashboard: React.FC<EarlyWhaleEntryDashboardProps> = React.memo(({
  selectedChain = 'all',
  followedWhales,
  onFollowWhale,
  onOpenChart,
  onAddWatchlist,
  onOpenWhaleRadar,
  pushNotifyEnabled = true,
  onTogglePushNotify,
  browserPermission = 'default',
  onRequestBrowserPermission,
  recentPushCount = 0,
  onEarlyWhaleDetected,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
}) => {
  const effectiveRefreshIntervalSec = useMemo(
    () =>
      Number.isFinite(refreshRateSec)
        ? Math.max(8, Math.min(20, Math.round(refreshRateSec * 2)))
        : DEFAULT_AUTO_REFRESH_INTERVAL_SEC,
    [refreshRateSec]
  );
  const [data, setData] = useState<EarlyWhaleEntryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<EarlyFilterMode>('strict_ev');
  const [sortBy, setSortBy] = useState<EarlySortMode>('trust_score');
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [timerResetNonce, setTimerResetNonce] = useState(0);
  const [showAllFollowedCards, setShowAllFollowedCards] = useState(false);
  const [showDismissedManager, setShowDismissedManager] = useState(false);
  const [followingAddr, setFollowingAddr] = useState<string | null>(null);
  const [addedWatchlist, setAddedWatchlist] = useState<Set<string>>(new Set());

  const dismissedMintSet = useMemo(
    () => new Set(dismissedCoins.map((c) => c.mint)),
    [dismissedCoins]
  );
  const dismissedMintSetRef = useRef(dismissedMintSet);
  dismissedMintSetRef.current = dismissedMintSet;

  const inFlightRef = useRef(false);
  const lastPayloadSigRef = useRef<string>('');
  const seenFollowedKeysRef = useRef<Set<string>>(new Set());
  const hasInitializedSeenRef = useRef(false);
  const onEarlyWhaleDetectedRef = useRef(onEarlyWhaleDetected);
  const pushNotifyEnabledRef = useRef(pushNotifyEnabled);

  useEffect(() => {
    onEarlyWhaleDetectedRef.current = onEarlyWhaleDetected;
  }, [onEarlyWhaleDetected]);

  useEffect(() => {
    pushNotifyEnabledRef.current = pushNotifyEnabled;
  }, [pushNotifyEnabled]);

  const fetchEntries = useCallback(
    async (forceRefresh = false, options?: { silent?: boolean }) => {
      if (inFlightRef.current && !forceRefresh) return;
      inFlightRef.current = true;
      const showSpinner = forceRefresh && !options?.silent;
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const params = new URLSearchParams();
        params.set('chain', selectedChain);
        if (forceRefresh) params.set('refresh', '1');
        const url = `/api/whales/followed-early-entries?${params.toString()}`;
        const res = await fetch(url, { headers: getSessionAuthHeaders() });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Gagal memuat daftar Early Whale Entry.');
        }
        const json = (await res.json()) as EarlyWhaleEntryResponse;

        const sig = `${json.updatedAt}|${(json.followedEntries ?? [])
          .map((e) => `${e.mint}:${e.priceUsd}:${e.expectancy?.expectedPct ?? 0}`)
          .join(',')}|${(json.suggestedEntries ?? [])
          .map((e) => `${e.mint}:${e.priceUsd}:${e.expectancy?.expectedPct ?? 0}`)
          .join(',')}|${(json.newlyReleasedEntries ?? [])
          .map((e) => `${e.mint}:${e.priceUsd}:${e.expectancy?.expectedPct ?? 0}`)
          .join(',')}`;

        if (sig !== lastPayloadSigRef.current) {
          lastPayloadSigRef.current = sig;
          setData(json);
        }
        setError(null);
        setTimerResetNonce((n) => n + 1);

        // Detect newly accumulated low-liquidity (< $50K USD) tokens by followed whales
        const sub50kFollowed = (json.followedEntries ?? []).filter(
          (item) =>
            item.liquidityUsd > 0 &&
            item.liquidityUsd < 50_000 &&
            !dismissedMintSetRef.current.has(item.mint)
        );
        const nowMs = Date.now();
        const freshEntries: EarlyWhaleEntryCoin[] = [];

        for (const item of sub50kFollowed) {
          const key = `${item.mint}:${item.accumulatedByWhale.walletAddress}:${
            item.accumulatedByWhale.txSignature || item.accumulatedByWhale.accumulatedAt
          }`;
          const alreadySeen = seenFollowedKeysRef.current.has(key);
          if (!alreadySeen) {
            seenFollowedKeysRef.current.add(key);
            const accTs = new Date(item.accumulatedByWhale.accumulatedAt).getTime();
            const isRecentFirstLoad =
              Number.isFinite(accTs) && nowMs - accTs <= 5 * 60 * 1000;

            if (hasInitializedSeenRef.current || isRecentFirstLoad) {
              freshEntries.push(item);
            }
          }
        }

        hasInitializedSeenRef.current = true;
        if (
          freshEntries.length > 0 &&
          pushNotifyEnabledRef.current &&
          onEarlyWhaleDetectedRef.current
        ) {
          onEarlyWhaleDetectedRef.current(freshEntries, { isTest: false });
        }
      } catch (err) {
        if (showSpinner) {
          setError(
            err instanceof Error
              ? err.message
              : 'Gagal mengambil koin likuiditas < $50K whale follow.'
          );
        }
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [selectedChain, effectiveRefreshIntervalSec]
  );

  useEffect(() => {
    void fetchEntries(false);
  }, [fetchEntries, followedWhales.length, selectedChain]);

  const handleToggleAutoRefresh = useCallback(() => {
    setAutoRefreshEnabled((prev) => !prev);
    setTimerResetNonce((n) => n + 1);
  }, []);

  const handleAutoRefreshTickDue = useCallback(() => {
    void fetchEntries(true, { silent: true });
  }, [fetchEntries]);

  const getCoinMetrics = useCallback((item: EarlyWhaleEntryCoin) => {
    const whaleWinRate = item.accumulatedByWhale.winRatePct ?? 0;
    const whaleTotalAccumUsd =
      item.accumulatedByWhale.totalAccumulatedUsd ?? item.accumulatedByWhale.accumulatedUsd ?? 0;
    const ev =
      item.expectancy ??
      evaluateCoinExpectancyProfile({
        priceUsd: item.priceUsd,
        liquidityUsd: item.liquidityUsd,
        marketCap: item.marketCap,
        rugSafetyScore: item.rugSafetyScore,
        mintAuthorityRenounced: item.mintAuthorityRenounced,
        freezeAuthorityDisabled: item.freezeAuthorityDisabled,
        devDumpDetected: item.devDumpDetected,
        top10HoldersPct: item.top10HoldersPct,
        priceChange1h: item.priceChange1h,
        priceChange24h: item.priceChange24h,
        whaleWinRatePct: whaleWinRate,
      });
    const computedTrust = calculateWhaleTrustScore({
      winRatePct: whaleWinRate,
      profitFactor: ev.profitFactor,
      expectedPct: ev.expectedPct,
      rugSafetyScore: item.rugSafetyScore,
      totalAccumulatedUsd: whaleTotalAccumUsd,
    });
    const trustScore =
      typeof item.whaleTrustScore === 'number' ? item.whaleTrustScore : computedTrust.score;
    const trustTier = item.whaleTrustTier ?? computedTrust.tier;
    const trustBreakdown = item.whaleTrustBreakdown ?? {
      winRateContribution: computedTrust.winRateContribution,
      profitFactorContribution: computedTrust.profitFactorContribution,
      safetyAccumContribution: computedTrust.safetyAccumContribution,
    };
    return {
      whaleWinRate,
      whaleTotalAccumUsd,
      ev,
      trustScore,
      trustTier,
      trustBreakdown,
    };
  }, []);

  const passesStrictFilter = useCallback(
    (item: EarlyWhaleEntryCoin) => {
      if (typeof item.strictFilterPassed === 'boolean') return item.strictFilterPassed;
      const { whaleWinRate, whaleTotalAccumUsd, ev, trustScore } = getCoinMetrics(item);
      const minWr = item.minWinRateRequired ?? 70;
      const minAccum = item.minAccumulationUsdRequired ?? 1000;
      return (
        whaleWinRate >= minWr &&
        whaleTotalAccumUsd >= minAccum &&
        item.riskLevel === 'Rendah' &&
        item.mintAuthorityRenounced &&
        item.freezeAuthorityDisabled &&
        !item.devDumpDetected &&
        item.rugSafetyScore >= 72 &&
        ev.expectedPct >= 10 &&
        ev.profitFactor >= 1.5 &&
        trustScore >= 70
      );
    },
    [getCoinMetrics]
  );

  const sortCoins = useCallback(
    (list: EarlyWhaleEntryCoin[]) => {
      return [...list].sort((a, b) => {
        const aStrict = passesStrictFilter(a) ? 1 : 0;
        const bStrict = passesStrictFilter(b) ? 1 : 0;
        if (aStrict !== bStrict) return bStrict - aStrict;

        const ma = getCoinMetrics(a);
        const mb = getCoinMetrics(b);

        if (sortBy === 'profit_factor') {
          if (mb.ev.profitFactor !== ma.ev.profitFactor) {
            return mb.ev.profitFactor - ma.ev.profitFactor;
          }
          return mb.trustScore - ma.trustScore;
        }
        if (sortBy === 'expectancy') {
          if (mb.ev.expectedPct !== ma.ev.expectedPct) {
            return mb.ev.expectedPct - ma.ev.expectedPct;
          }
          return mb.trustScore - ma.trustScore;
        }
        if (sortBy === 'newest') {
          const ta = new Date(a.accumulatedByWhale.accumulatedAt).getTime() || 0;
          const tb = new Date(b.accumulatedByWhale.accumulatedAt).getTime() || 0;
          if (tb !== ta) return tb - ta;
          return mb.trustScore - ma.trustScore;
        }
        // Default: Whale Trust Score (Win-Rate >=70% + Profit Factor)
        if (mb.trustScore !== ma.trustScore) return mb.trustScore - ma.trustScore;
        if (mb.ev.profitFactor !== ma.ev.profitFactor) return mb.ev.profitFactor - ma.ev.profitFactor;
        return mb.ev.expectedPct - ma.ev.expectedPct;
      });
    },
    [getCoinMetrics, passesStrictFilter, sortBy]
  );

  const visibleFollowedEntries = useMemo(() => {
    const raw = (data?.followedEntries ?? []).filter((item) => !dismissedMintSet.has(item.mint));
    const filtered =
      filterMode === 'strict_ev'
        ? raw.filter(passesStrictFilter)
        : filterMode === 'low_risk'
        ? raw.filter((item) => item.riskLevel === 'Rendah')
        : raw;
    return sortCoins(filtered);
  }, [data?.followedEntries, filterMode, dismissedMintSet, passesStrictFilter, sortCoins]);

  const suggestedEntries = useMemo(() => {
    const raw = (data?.suggestedEntries ?? []).filter((item) => !dismissedMintSet.has(item.mint));
    const filtered =
      filterMode === 'strict_ev'
        ? raw.filter(passesStrictFilter)
        : filterMode === 'low_risk'
        ? raw.filter((item) => item.riskLevel === 'Rendah')
        : raw;
    return sortCoins(filtered);
  }, [data?.suggestedEntries, filterMode, dismissedMintSet, passesStrictFilter, sortCoins]);

  const visibleNewlyReleasedEntries = useMemo(() => {
    const raw = (data?.newlyReleasedEntries ?? []).filter((item) => !dismissedMintSet.has(item.mint));
    const filtered =
      filterMode === 'strict_ev'
        ? raw.filter(passesStrictFilter)
        : filterMode === 'low_risk'
        ? raw.filter((item) => item.riskLevel === 'Rendah')
        : raw;
    return sortCoins(filtered);
  }, [data?.newlyReleasedEntries, filterMode, dismissedMintSet, passesStrictFilter, sortCoins]);

  const additionalSuggestedEntries = useMemo(() => {
    const newMintSet = new Set(visibleNewlyReleasedEntries.map((c) => c.mint));
    return suggestedEntries.filter((c) => !newMintSet.has(c.mint));
  }, [suggestedEntries, visibleNewlyReleasedEntries]);

  const handleFollowAndRefresh = async (coin: EarlyWhaleEntryCoin) => {
    setFollowingAddr(coin.accumulatedByWhale.walletAddress);
    try {
      await onFollowWhale({
        walletAddress: coin.accumulatedByWhale.walletAddress,
        label: `Early ${coin.symbol}`,
        chainId: coin.chainId,
        autoTelegramNotify: true,
      });
      await fetchEntries(true);
    } finally {
      setFollowingAddr(null);
    }
  };

  const renderEntryCard = (coin: EarlyWhaleEntryCoin, isSuggestion: boolean) => {
    const isFollowed = followedWhales.some(
      (fw) => fw.walletAddress === coin.accumulatedByWhale.walletAddress
    );
    const isWatchAdded = addedWatchlist.has(coin.mint);

    const { ev, trustScore, trustTier, trustBreakdown } = getCoinMetrics(coin);
    const isStrictQualified = passesStrictFilter(coin);
    const isPumpCoin = isPumpFunToken({
      mint: coin.mint,
      dexId: coin.dexId,
      url: coin.url,
      chainId: coin.chainId,
    });
    const chainMeta = getPumpFunChainMeta(coin.chainId, coin.mint);
    const dexLabel = getChainDexLabel(coin.chainId, coin.mint);
    const explorerLabel = getChainExplorerLabel(coin.chainId, coin.mint);
    const tp25Price = coin.target25PriceUsd ?? ev.target25PriceUsd;
    const tp50Price = coin.target50PriceUsd ?? ev.target50PriceUsd;
    const slPrice = coin.stopLossPriceUsd ?? ev.stopLossPriceUsd;

    const trustColorClass =
      trustScore >= 85
        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
        : trustScore >= 75
        ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
        : trustScore >= 65
        ? 'border-amber-500/45 bg-amber-500/10 text-amber-300'
        : 'border-red-500/45 bg-red-500/10 text-red-300';

    const riskTextColor =
      coin.riskLevel === 'Rendah'
        ? 'text-emerald-400'
        : coin.riskLevel === 'Sedang'
        ? 'text-amber-400'
        : 'text-red-400';

    return (
      <article
        key={`${coin.source}-${coin.mint}-${coin.accumulatedByWhale.walletAddress}`}
        className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3"
      >
        {/* Token Identity + Risk Level Indicator */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {coin.logoUri ? (
              <img
                src={coin.logoUri}
                alt={coin.symbol}
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-full bg-slate-800 object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-xs font-bold text-slate-200">
                {coin.symbol.slice(0, 2)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-sm font-bold text-slate-50 truncate">
                  {coin.symbol}
                </h3>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
                >
                  {chainMeta.shortLabel}
                </span>
                {coin.source === 'newly_released_strict' && (
                  <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                    Baru Rilis · Potensi +25%–50%
                  </span>
                )}
                <span className="text-xs text-slate-400 truncate">{coin.name}</span>
              </div>
              <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                Usia {coin.pairAgeLabel} · Liq{' '}
                <strong className="text-cyan-300">{formatCompactUsd(coin.liquidityUsd)}</strong> (
                {coin.liquidityUsd < 50_000 ? '<$50K' : 'Baru Rilis'}) · Cap{' '}
                {coin.marketCap > 0 ? formatCompactUsd(coin.marketCap) : 'N/A'}
              </p>
            </div>
          </div>

          <div className="flex items-start justify-between sm:justify-end gap-2 shrink-0">
            <div className="text-left sm:text-right space-y-1">
              <div className="flex items-center justify-end gap-1.5">
                <span
                  title={`Komponen Whale Trust Score: Win-Rate ${trustBreakdown.winRateContribution}/50 · Profit Factor & EV ${trustBreakdown.profitFactorContribution}/35 · Safety & Akumulasi ${trustBreakdown.safetyAccumContribution}/15`}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${trustColorClass}`}
                >
                  Trust {trustScore}/100
                </span>
              </div>
              <div className={`inline-flex items-center gap-1 text-xs font-semibold ${riskTextColor}`}>
                {coin.riskLevel === 'Rendah' ? (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                ) : coin.riskLevel === 'Sedang' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>Risk: {coin.riskLevel}</span>
              </div>
              <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                {trustTier} · Anti-Rug {coin.rugSafetyScore}/100
              </p>
            </div>
            {onDismissCoin && (
              <button
                type="button"
                onClick={() =>
                  onDismissCoin({
                    mint: coin.mint,
                    symbol: coin.symbol,
                    name: coin.name,
                    reason: 'Dihapus dari Early Whale Entry',
                  })
                }
                aria-label={`Dismiss ${coin.symbol}`}
                title={`Dismiss ${coin.symbol}`}
                className="inline-flex items-center justify-center rounded-md border border-slate-700/80 bg-slate-800/70 p-1 text-slate-400 hover:border-amber-500/45 hover:text-amber-200 transition-colors shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Price + Volume + Anti-Rug Verification Metadata */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 border-t border-slate-800/80 pt-2.5 font-mono text-xs tabular-nums">
          <div>
            <p className="font-sans text-[11px] text-slate-400">Harga</p>
            <p className="font-semibold text-slate-100">{formatPrice(coin.priceUsd)}</p>
          </div>
          <div>
            <p className="font-sans text-[11px] text-slate-400">Perubahan 1j / 24j</p>
            <p className="font-semibold">
              <span className={coin.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatSignedPct(coin.priceChange1h)}
              </span>{' '}
              <span className="text-slate-500">/</span>{' '}
              <span className={coin.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatSignedPct(coin.priceChange24h)}
              </span>
            </p>
          </div>
          <div>
            <p className="font-sans text-[11px] text-slate-400">Vol 1j / DEX</p>
            <p className="font-semibold text-slate-200">
              {formatCompactUsd(coin.volume1h)} · {coin.dexId}
            </p>
          </div>
        </div>

        <p className="font-mono text-[11px] text-slate-300 tabular-nums">
          Audit Keamanan: {coin.safetyNotes.join(' · ')}
        </p>

        {/* Strict Expectancy E = (Pw × W) − (Pl × L) − C & Target 25%-50% */}
        <div className="border-t border-slate-800/80 pt-2.5 space-y-1.5 font-mono text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-300">
              E = ({(ev.pw * 100).toFixed(0)}% × +{ev.wPct}%) − ({(ev.pl * 100).toFixed(0)}% × {ev.lPct}%) − {ev.cPct}%
            </span>
            <span
              className={`font-semibold ${
                ev.expectedPct >= 10
                  ? 'text-emerald-400'
                  : ev.expectedPct > 0
                  ? 'text-amber-300'
                  : 'text-red-400'
              }`}
            >
              E = {ev.expectedPct >= 0 ? '+' : ''}
              {ev.expectedPct.toFixed(2)}% / tx · {isStrictQualified ? 'LOLOS SELEKSI KETAT ✓' : 'BELUM LOLOS'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
            <div>
              <span className="text-[10px] text-slate-400 block">TP1 Min (+25%)</span>
              <strong className="text-emerald-400">{formatPrice(tp25Price)}</strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">TP2 Max (+50%)</span>
              <strong className="text-emerald-300">{formatPrice(tp50Price)}</strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Stop-Loss (-{ev.lPct}%)</span>
              <strong className="text-red-400">{formatPrice(slPrice)}</strong>
            </div>
          </div>
          <p className="font-sans text-[10px] text-cyan-300">
            {ev.tradesForDaily25
              ? `Target Harian ≥+25%: butuh ~${ev.tradesForDaily25} setup EV+ · PF ${ev.profitFactor.toFixed(2)}x · Whale Trust ${trustScore}/100 (WR ${trustBreakdown.winRateContribution} + PF/EV ${trustBreakdown.profitFactorContribution})`
              : 'Expectancy negatif — tidak disarankan entry'}
            {coin.strictFilterReasons && coin.strictFilterReasons.length > 0 && !isStrictQualified
              ? ` · Gagal: ${coin.strictFilterReasons.slice(0, 2).join(', ')}`
              : ''}
          </p>
        </div>

        {/* Whale Accumulation Attribution + Win-Rate >=70% & Volume Verification */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-xs">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
              <span className="font-semibold text-slate-100">
                {coin.accumulatedByWhale.walletLabel}
              </span>
              <span className="text-slate-500 font-mono text-[11px]">
                ({shortenAddress(coin.accumulatedByWhale.walletAddress, 4)})
              </span>
              {typeof coin.accumulatedByWhale.winRatePct === 'number' && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      coin.accumulatedByWhale.winRatePct >= 70
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  >
                    WR {coin.accumulatedByWhale.winRatePct}%{' '}
                    {coin.accumulatedByWhale.winRatePct >= 70 ? '(≥70% ✓)' : '(<70%)'}
                  </span>
                </>
              )}
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-emerald-400 font-medium">
                {coin.accumulatedByWhale.actionLabel}
              </span>
            </div>
            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
              Total Akumulasi:{' '}
              <strong
                className={
                  (coin.accumulatedByWhale.totalAccumulatedUsd ??
                    coin.accumulatedByWhale.accumulatedUsd) >= 1000
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }
              >
                {formatCompactUsd(
                  coin.accumulatedByWhale.totalAccumulatedUsd ??
                    coin.accumulatedByWhale.accumulatedUsd
                )}
              </strong>{' '}
              ({(coin.accumulatedByWhale.totalAccumulatedUsd ?? coin.accumulatedByWhale.accumulatedUsd) >= 1000 ? '≥$1K ✓' : '<$1K'}) · Terpantau{' '}
              {new Date(coin.accumulatedByWhale.accumulatedAt).toLocaleTimeString('id-ID')}
            </p>
          </div>

          {isSuggestion && !isFollowed ? (
            <button
              type="button"
              disabled={followingAddr === coin.accumulatedByWhale.walletAddress}
              onClick={() => void handleFollowAndRefresh(coin)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>
                {followingAddr === coin.accumulatedByWhale.walletAddress
                  ? 'Mengaktifkan...'
                  : 'Follow Whale'}
              </span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 shrink-0">
              <Check className="h-3.5 w-3.5" />
              <span>Whale Difollow</span>
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenChart({
                  mint: coin.mint,
                  pairAddress: coin.pairAddress,
                  symbol: coin.symbol,
                  name: coin.name,
                  priceUsd: coin.priceUsd,
                  url: coin.url,
                  chainId: coin.chainId,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors"
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span>Buka Chart</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onAddWatchlist(coin.mint);
                setAddedWatchlist((prev) => new Set(prev).add(coin.mint));
              }}
              className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap"
            >
              {isWatchAdded ? 'Di Watchlist ✓' : '+ Watchlist'}
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            {coin.accumulatedByWhale.explorerUrl && (
              <a
                href={
                  chainMeta.id === 'solana'
                    ? coin.accumulatedByWhale.explorerUrl
                    : buildChainExplorerTxUrl(
                        coin.accumulatedByWhale.txSignature || coin.mint,
                        coin.chainId,
                        coin.url
                      )
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-slate-100"
              >
                <span>Tx {explorerLabel}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <a
              href={buildPumpFunTradeUrl(coin.mint, coin.chainId)}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                isPumpCoin
                  ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                  : 'border border-slate-700 bg-slate-800/80 text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300'
              }`}
            >
              <span>Pump.fun</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={buildChainDexTradeUrl({
                action: 'buy',
                mint: coin.mint,
                pairAddress: coin.pairAddress,
                chainId: coin.chainId,
                dexUrl: coin.url,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-emerald-400 hover:text-emerald-300"
            >
              <span>{dexLabel}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </article>
    );
  };

  return (
    <section
      aria-label="Early Whale Entry Koin Baru Likuiditas Rendah Aman"
      className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden"
    >
      {/* Header (2-tier flexible layout so laptop & narrow viewports never squish the title block) */}
      <div className="flex flex-col gap-3.5 border-b border-slate-800 px-4 sm:px-5 py-4">
        {/* Tier 1: Title, Live Status & Primary Scan Controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-emerald-400">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Proteksi Anti-Rugpull · Likuiditas &lt; $50K USD</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-400 font-mono tabular-nums">
                {followedWhales.filter((w) => w.active).length} whale aktif difollow
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span
                className={`font-mono tabular-nums ${
                  pushNotifyEnabled ? 'text-cyan-300' : 'text-slate-500'
                }`}
              >
                Push Real-Time: {pushNotifyEnabled ? 'AKTIF' : 'NONAKTIF'}
                {recentPushCount > 0 ? ` (${recentPushCount})` : ''}
              </span>
            </div>
            <h2 className="mt-1.5 font-display text-base font-semibold text-slate-100 leading-snug text-balance">
              Early Whale Entry · Peringkat Whale Trust Score (WR ≥70% + Profit Factor EV+)
            </h2>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed max-w-4xl">
              Auto-refresh {effectiveRefreshIntervalSec}d · Diurutkan otomatis berdasarkan{' '}
              <strong className="text-emerald-300">Whale Trust Score</strong> (gabungan{' '}
              <strong className="text-emerald-300">Win-Rate ≥ 70%</strong> &amp;{' '}
              <strong className="text-cyan-300">Profit Factor ≥ 1.5x</strong> dari{' '}
              <span className="font-mono text-cyan-300">E = (Pw × W) − (Pl × L) − C</span>) · Target profit{' '}
              <strong className="text-emerald-300">+25% min / +50% max</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <AutoRefreshChip
              autoRefreshEnabled={autoRefreshEnabled}
              isAutoRefreshPaused={isAutoRefreshPaused}
              intervalSec={effectiveRefreshIntervalSec}
              resetNonce={timerResetNonce}
              onToggle={handleToggleAutoRefresh}
              onTickDue={handleAutoRefreshTickDue}
            />

            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchEntries(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Pindai</span>
            </button>
          </div>
        </div>

        {/* Tier 2: Flexible Filter, Sort & Push Alert Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-800/70 pt-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 max-w-full">
              <button
                type="button"
                onClick={() => setFilterMode('strict_ev')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === 'strict_ev'
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Seleksi Ketat EV+ (
                {(data?.strictQualifiedCount ?? 0) +
                  (data?.newlyReleasedStrictCount ?? visibleNewlyReleasedEntries.length)}
                )
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('low_risk')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === 'low_risk'
                    ? 'bg-slate-800 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Risk Rendah
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === 'all'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Semua ({data?.followedEntries.length ?? 0})
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-300 max-w-full min-w-0">
              <span className="text-[11px] text-slate-400 whitespace-nowrap">Urutkan:</span>
              <select
                aria-label="Urutkan sinyal Early Whale Entry"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as EarlySortMode)}
                className="bg-transparent font-medium text-emerald-300 focus:outline-none max-w-full min-w-0 truncate"
              >
                <option value="trust_score" className="bg-[#0F1623] text-slate-100">
                  Whale Trust Score
                </option>
                <option value="profit_factor" className="bg-[#0F1623] text-slate-100">
                  Profit Factor Tertinggi
                </option>
                <option value="expectancy" className="bg-[#0F1623] text-slate-100">
                  Expectancy (E%)
                </option>
                <option value="newest" className="bg-[#0F1623] text-slate-100">
                  Terbaru On-Chain
                </option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {onTogglePushNotify && (
              <button
                type="button"
                onClick={onTogglePushNotify}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  pushNotifyEnabled
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/20'
                    : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {pushNotifyEnabled ? (
                  <Bell className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <BellOff className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>Push &lt;$50K: {pushNotifyEnabled ? 'ON' : 'OFF'}</span>
              </button>
            )}

            {onRequestBrowserPermission &&
              browserPermission !== 'granted' &&
              browserPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void onRequestBrowserPermission()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
                >
                  <Bell className="h-3.5 w-3.5 shrink-0" />
                  <span>Aktifkan Browser Push</span>
                </button>
              )}

            {onEarlyWhaleDetected && (
              <button
                type="button"
                onClick={() => {
                  const candidate =
                    visibleFollowedEntries[0] ||
                    visibleNewlyReleasedEntries[0] ||
                    suggestedEntries[0] ||
                    FALLBACK_SUB50K_TEST_COIN;
                  const testCoin: EarlyWhaleEntryCoin =
                    candidate.liquidityUsd > 0 && candidate.liquidityUsd < 50_000
                      ? candidate
                      : {
                          ...candidate,
                          liquidityUsd: 34_200,
                        };
                  onEarlyWhaleDetected([testCoin], { isTest: true });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Bell className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                <span>Tes Push</span>
              </button>
            )}

            {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
              <button
                type="button"
                onClick={() => setShowDismissedManager((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showDismissedManager || dismissedCoins.length > 0
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                    : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white'
                }`}
              >
                <EyeOff className="h-3.5 w-3.5 shrink-0" />
                <span>Disembunyikan ({dismissedCoins.length})</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-5 space-y-5">
        {showDismissedManager && onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
          <DismissedCoinsManager
            dismissedCoins={dismissedCoins}
            onDismissCoin={onDismissCoin}
            onRestoreCoin={onRestoreCoin}
            onClearDismissedCoins={onClearDismissedCoins}
            onClose={() => setShowDismissedManager(false)}
            knownCoins={[
              ...(data?.followedEntries ?? []),
              ...(data?.newlyReleasedEntries ?? []),
              ...(data?.suggestedEntries ?? []),
            ].map((c) => ({ mint: c.mint, symbol: c.symbol, name: c.name }))}
          />
        )}
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
          >
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <div
                key={i}
                className="h-44 rounded-xl border border-slate-800 bg-[#090D16] animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="space-y-5">
            {visibleFollowedEntries.length > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {(showAllFollowedCards
                    ? visibleFollowedEntries
                    : visibleFollowedEntries.slice(0, 4)
                  ).map((coin) => renderEntryCard(coin, false))}
                </div>
                {visibleFollowedEntries.length > 4 && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setShowAllFollowedCards((prev) => !prev)}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      {showAllFollowedCards
                        ? 'Ringkas Tampilan (4 Koin)'
                        : `Tampilkan Semua (${visibleFollowedEntries.length} Koin)`}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-800 bg-[#090D16] px-5 py-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-200">
                      {followedWhales.length === 0
                        ? 'Anda belum mem-follow wallet whale'
                        : 'Belum ada koin baru (< $50K likuiditas, Risk Level Rendah) dari whale follow Anda saat ini'}
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
                      {followedWhales.length === 0
                        ? 'Follow salah satu whale di bawah atau melalui Whale Radar agar setiap koin awal berlikuiditas < $50K yang dibeli whale tersebut langsung muncul di sini.'
                        : 'Sistem terus memeriksa transaksi dan holding wallet yang Anda follow secara otomatis. Anda juga dapat memantau koin baru rilis seleksi ketat (+25%–50%) di bawah.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenWhaleRadar}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0"
                  >
                    Kelola Whale Follow
                  </button>
                </div>

                {additionalSuggestedEntries.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-300">
                      Temuan Live Koin Baru &lt; $50K (Risk Level Rendah) oleh Whale On-Chain · Klik Follow untuk Pantau:
                    </p>
                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                      {additionalSuggestedEntries.slice(0, 4).map((coin) => renderEntryCard(coin, true))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Dedicated Newly Released Coins Section (Strict Selection + 25%–50% Upside) */}
            <div className="space-y-3 border-t border-slate-800/80 pt-4">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="w-full min-w-0 sm:flex-1">
                  <h3 className="font-display text-sm font-semibold text-slate-100">
                    Koin Baru Rilis · Potensial Naik +25%–50% (Seleksi Ketat)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Pemindaian pool Pump.fun multi-chain baru (Solana, Elysium, Base, ETH, BSC, Arc, Ink) (&le;72 jam, Cap &le;$5M) yang lulus audit Anti-Rug ≥72, WR Whale ≥70%, Profit Factor ≥1.5x, &amp; EV ≥+10%
                  </p>
                </div>
                <span className="font-mono text-xs text-emerald-300 tabular-nums shrink-0">
                  {visibleNewlyReleasedEntries.length} lolos seleksi ketat
                </span>
              </div>

              {visibleNewlyReleasedEntries.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {visibleNewlyReleasedEntries.slice(0, 6).map((coin) => renderEntryCard(coin, true))}
                </div>
              ) : (
                <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3 text-xs text-slate-400">
                  Belum ada koin baru rilis (&le;72 jam) yang memenuhi seluruh syarat seleksi ketat saat ini (WR Whale ≥70%, Akumulasi ≥$1K, PF ≥1.5x, EV ≥+10%, Anti-Rug ≥72). Pemindaian otomatis berjalan tiap {effectiveRefreshIntervalSec} detik.
                </div>
              )}
            </div>
          </div>
        )}

        {data?.updatedAt && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Kriteria Keamanan: Authority/Pool Terverifikasi · Bebas Dev Dump · Top-10 Holder Terukur
            </span>
            <span className="font-mono tabular-nums">
              Pembaruan: {new Date(data.updatedAt).toLocaleTimeString('id-ID')}
            </span>
          </div>
        )}
      </div>
    </section>
  );
});

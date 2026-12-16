import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Check,
  ExternalLink,
  Flame,
  RefreshCw,
  Search,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import type {
  FollowedWhaleProfile,
  PumpFunChainId,
  WhaleHeatmapCluster,
  WhaleHeatmapResponse,
  WhaleHeatmapWindow,
} from '../types/solana';
import {
  PUMPFUN_CHAIN_LIST,
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';

interface WhaleActivityHeatmapViewProps {
  selectedChain?: PumpFunChainId;
  onSelectChain?: (chain: PumpFunChainId) => void;
  followedWhales: FollowedWhaleProfile[];
  ownerWalletAddress?: string | null;
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    tags?: string[];
    notes?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onInspectMint?: (mint: string) => void;
  onOpenChart: (token: {
    chainId?: string;
    mint: string;
    pairAddress: string;
    symbol: string;
    name?: string;
    priceUsd: number;
    url?: string;
  }) => void;
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
}

type BiasFilter = 'all' | 'buy' | 'sell' | 'high_freq';

function normalizeWalletAddr(addr: string): string {
  const trimmed = addr.trim();
  return trimmed.startsWith('0x') ? trimmed.toLowerCase() : trimmed;
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Just now';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

function getHeatTileStyle(cluster: WhaleHeatmapCluster, isSelected: boolean): string {
  const score = cluster.clusterHeatScore;
  if (cluster.dominantBias === 'buy') {
    if (score >= 75) {
      return isSelected
        ? 'border-[#2DE2B1] bg-emerald-950/55 ring-1 ring-[#2DE2B1]/40'
        : 'border-emerald-500/55 bg-emerald-950/40 hover:border-[#2DE2B1]/80';
    }
    if (score >= 50) {
      return isSelected
        ? 'border-[#2DE2B1] bg-emerald-950/40 ring-1 ring-[#2DE2B1]/35'
        : 'border-emerald-500/35 bg-emerald-950/25 hover:border-emerald-400/60';
    }
    return isSelected
      ? 'border-[#2DE2B1] bg-[#102226] ring-1 ring-[#2DE2B1]/30'
      : 'border-emerald-500/20 bg-[#0F1B24] hover:border-emerald-500/45';
  }

  if (cluster.dominantBias === 'sell') {
    if (score >= 75) {
      return isSelected
        ? 'border-rose-400 bg-rose-950/55 ring-1 ring-rose-400/40'
        : 'border-rose-500/55 bg-rose-950/40 hover:border-rose-400/80';
    }
    if (score >= 50) {
      return isSelected
        ? 'border-rose-400 bg-rose-950/40 ring-1 ring-rose-400/35'
        : 'border-rose-500/35 bg-rose-950/25 hover:border-rose-400/60';
    }
    return isSelected
      ? 'border-rose-400 bg-[#22121D] ring-1 ring-rose-400/30'
      : 'border-rose-500/20 bg-[#1B1320] hover:border-rose-500/45';
  }

  return isSelected
    ? 'border-sky-400 bg-[#132038] ring-1 ring-sky-400/35'
    : 'border-slate-700/80 bg-[#10192B] hover:border-sky-500/50';
}

export const WhaleActivityHeatmapView: React.FC<WhaleActivityHeatmapViewProps> = React.memo(
  ({
    selectedChain = 'all',
    onSelectChain,
    followedWhales,
    ownerWalletAddress,
    onFollowWhale,
    onInspectMint,
    onOpenChart,
    refreshRateSec = 5,
    isAutoRefreshPaused = false,
  }) => {
    const [windowTf, setWindowTf] = useState<WhaleHeatmapWindow>('15m');
    const [localChain, setLocalChain] = useState<PumpFunChainId>(selectedChain);
    const activeChain: PumpFunChainId = selectedChain ?? localChain;

    const handleChainChange = useCallback(
      (chain: PumpFunChainId) => {
        setLocalChain(chain);
        onSelectChain?.(chain);
      },
      [onSelectChain]
    );

    const [biasFilter, setBiasFilter] = useState<BiasFilter>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [data, setData] = useState<WhaleHeatmapResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
    const [followingAddr, setFollowingAddr] = useState<string | null>(null);
    const [followError, setFollowError] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    const followedAddrSet = useMemo(() => {
      const set = new Set<string>();
      for (const w of followedWhales) {
        if (w.walletAddress) set.add(normalizeWalletAddr(w.walletAddress));
      }
      return set;
    }, [followedWhales]);

    const fetchHeatmap = useCallback(
      async (forceRefresh = false) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setLoading((prev) => (data === null ? true : prev));
        setError(null);
        try {
          const params = new URLSearchParams({
            chain: String(activeChain || 'all'),
            window: windowTf,
          });
          if (forceRefresh) params.set('refresh', '1');
          const res = await fetch(`/api/whales/heatmap?${params.toString()}`, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          });
          if (!res.ok) {
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(body.error || `Failed to load whale heatmap (HTTP ${res.status})`);
          }
          const payload = (await res.json()) as WhaleHeatmapResponse;
          if (controller.signal.aborted) return;
          setData(payload);
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError') return;
          setError(
            err instanceof Error ? err.message : 'Failed to fetch whale activity heatmap data.'
          );
        } finally {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        }
      },
      [activeChain, windowTf, data]
    );

    useEffect(() => {
      void fetchHeatmap(false);
      return () => abortRef.current?.abort();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeChain, windowTf]);

    useEffect(() => {
      if (isAutoRefreshPaused) return;
      const intervalMs = Math.max(12, refreshRateSec * 3) * 1000;
      const timer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        void fetchHeatmap(true);
      }, intervalMs);
      return () => window.clearInterval(timer);
    }, [fetchHeatmap, refreshRateSec, isAutoRefreshPaused]);

    const filteredClusters = useMemo(() => {
      const clusters = data?.clusters ?? [];
      const q = searchQuery.trim().toLowerCase();
      return clusters.filter((c) => {
        if (biasFilter === 'buy' && c.dominantBias !== 'buy') return false;
        if (biasFilter === 'sell' && c.dominantBias !== 'sell') return false;
        if (
          biasFilter === 'high_freq' &&
          c.frequencyTier !== 'Extreme' &&
          c.frequencyTier !== 'High'
        ) {
          return false;
        }
        if (!q) return true;
        if (
          c.symbol.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.mint.toLowerCase().includes(q) ||
          c.chainId.toLowerCase().includes(q)
        ) {
          return true;
        }
        return c.topWallets.some((w) => w.walletAddress.toLowerCase().includes(q));
      });
    }, [data, biasFilter, searchQuery]);

    const activeCluster = useMemo(() => {
      if (filteredClusters.length === 0) return null;
      return (
        filteredClusters.find((c) => c.id === selectedClusterId) ?? filteredClusters[0] ?? null
      );
    }, [filteredClusters, selectedClusterId]);

    const handleQuickFollow = useCallback(
      async (walletAddress: string, cluster: WhaleHeatmapCluster, dominantSide: 'buy' | 'sell' | 'mixed') => {
        setFollowError(null);
        setFollowingAddr(walletAddress);
        try {
          const chainMeta = getPumpFunChainMeta(cluster.chainId, walletAddress);
          const sideLabel =
            dominantSide === 'buy' ? 'Buyer' : dominantSide === 'sell' ? 'Seller' : 'Active';
          await onFollowWhale({
            walletAddress,
            label: `${cluster.symbol} ${sideLabel} (${chainMeta.shortLabel})`,
            chainId: chainMeta.id,
            tags: ['heatmap-cluster', cluster.symbol, chainMeta.shortLabel],
            notes: `Detected in ${cluster.symbol} heatmap cluster (${cluster.frequencyTier}, ${cluster.txPerMinute.toFixed(
              2
            )} tx/m)`,
            autoTelegramNotify: true,
          });
        } catch (err) {
          setFollowError(err instanceof Error ? err.message : 'Failed to save whale follow.');
        } finally {
          setFollowingAddr(null);
        }
      },
      [onFollowWhale]
    );

    const chainSummaries = data?.chainSummaries ?? [];
    const hotFeed = useMemo(() => {
      const raw = data?.hotFeed ?? [];
      if (!activeChain || activeChain === 'all') return raw.slice(0, 12);
      return raw.filter((item) => item.chainId === activeChain).slice(0, 12);
    }, [data, activeChain]);

    return (
      <div className="space-y-5">
        {/* Top Filter & Control Bar */}
        <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-semibold text-slate-100 text-sm">
                  Cross-Chain Whale Activity Heatmap
                </span>
                <span aria-hidden="true">·</span>
                <span>Real-time high-frequency buy &amp; sell clusters</span>
                {ownerWalletAddress && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] text-[#2DE2B1]">
                      Follows saved privately to {shortenAddress(ownerWalletAddress, 4)}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Timeframe Segmented Control */}
              <div
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1220] p-1"
                role="group"
                aria-label="Heatmap timeframe window"
              >
                {(['5m', '15m', '1h'] as WhaleHeatmapWindow[]).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setWindowTf(tf)}
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      windowTf === tf
                        ? 'bg-[#2DE2B1]/15 text-[#2DE2B1]'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => void fetchHeatmap(true)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Search, Chain Filter, & Bias Filter */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {/* Bias Tabs */}
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1220] p-1">
                {(
                  [
                    { id: 'all', label: 'All Clusters' },
                    { id: 'buy', label: 'Buy Clusters' },
                    { id: 'sell', label: 'Sell Clusters' },
                    { id: 'high_freq', label: 'High Frequency' },
                  ] as Array<{ id: BiasFilter; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setBiasFilter(item.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      biasFilter === item.id
                        ? 'bg-[#1A2640] text-[#F2F6FC]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Chain Dropdown */}
              <label className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0B1220] px-2.5 py-1.5 text-xs text-slate-300">
                <span className="text-slate-500">Network:</span>
                <select
                  value={String(activeChain)}
                  onChange={(e) => handleChainChange(e.target.value as PumpFunChainId)}
                  aria-label="Filter blockchain network"
                  className="bg-transparent font-medium text-slate-100 focus:outline-none"
                >
                  {PUMPFUN_CHAIN_LIST.slice(0, 14).map((chain) => (
                    <option key={chain.id} value={chain.id} className="bg-[#0F1623] text-slate-100">
                      {chain.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search symbol, mint, or whale wallet..."
                className="w-full rounded-lg border border-slate-800 bg-[#0B1220] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#2DE2B1]/60 focus:outline-none"
              />
            </div>
          </div>

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-3 sm:grid-cols-4 font-mono tabular-nums">
            <div>
              <span className="block text-[11px] text-slate-400">Detected Clusters</span>
              <strong className="text-base text-slate-100">
                {data ? filteredClusters.length : '—'}
              </strong>
              <span className="ml-1.5 text-[11px] text-slate-500">
                of {data?.totalClusters ?? 0} pools
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-400">Whale Events ({windowTf})</span>
              <strong className="text-base text-[#2DE2B1]">
                {data ? data.totalEvents.toLocaleString('en-US') : '—'}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-slate-400">Active Whale Volume</span>
              <strong className="text-base text-slate-100">
                {data ? formatCompactUsd(data.totalWhaleVolumeUsd) : '—'}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-slate-400">Updated</span>
              <strong className="text-sm text-slate-200">
                {data?.updatedAt ? formatRelativeTime(data.updatedAt) : 'Scanning...'}
              </strong>
            </div>
          </div>
        </section>

        {/* Cross-Chain Summary Strip */}
        {chainSummaries.length > 0 && (
          <section
            aria-label="Whale activity summary by chain"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
          >
            {chainSummaries.map((cs) => {
              const cm = getPumpFunChainMeta(cs.chainId);
              const isActive = activeChain === cs.chainId;
              const netPositive = cs.netFlowUsd >= 0;
              return (
                <button
                  key={cs.chainId}
                  type="button"
                  onClick={() =>
                    handleChainChange(isActive ? 'all' : (cs.chainId as PumpFunChainId))
                  }
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    isActive
                      ? 'border-[#2DE2B1] bg-[#132135]'
                      : 'border-slate-800 bg-[#0F1623] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-xs font-semibold text-slate-100 truncate">
                      {cm.label}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                      {cs.clusterCount} clusters
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-1 font-mono text-[11px] tabular-nums">
                    <span className="text-[#2DE2B1]">{cs.totalBuyCount}B</span>
                    <span className="text-slate-600">/</span>
                    <span className="text-rose-400">{cs.totalSellCount}S</span>
                    <span
                      className={`ml-auto font-semibold ${
                        netPositive ? 'text-[#2DE2B1]' : 'text-rose-400'
                      }`}
                    >
                      {netPositive ? '+' : ''}
                      {formatCompactUsd(cs.netFlowUsd)}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-mono text-[10px] text-slate-400 tabular-nums">
                    Vol {formatCompactUsd(cs.totalVolumeUsd)}
                    {cs.hottestSymbol ? ` · Hot ${cs.hottestSymbol}` : ''}
                  </p>
                </button>
              );
            })}
          </section>
        )}

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchHeatmap(true)}
              className="rounded-md border border-rose-400/40 bg-rose-500/20 px-3 py-1 font-medium text-rose-100 hover:bg-rose-500/30"
            >
              Retry
            </button>
          </div>
        )}

        {/* Main Workspace: Cluster Heatmap Grid (8 cols) + Selected Cluster & Hot Feed (4 cols) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          {/* Left: Cluster Heatmap Grid */}
          <div className="lg:col-span-8 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <Flame className="h-4 w-4 text-amber-400 shrink-0" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Token Cluster Heatmap ({filteredClusters.length})
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/70" />
                  Buy Dominant
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-500/70" />
                  Sell Dominant
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-sky-500/70" />
                  Balanced
                </span>
              </div>
            </div>

            {loading && !data ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 9 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-36 animate-pulse rounded-xl border border-slate-800 bg-[#0B1220]"
                  />
                ))}
              </div>
            ) : filteredClusters.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0B1220] px-4 py-12 text-center space-y-3">
                <p className="text-sm text-slate-300">
                  No whale activity clusters match the current filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setBiasFilter('all');
                    setSearchQuery('');
                    handleChainChange('all');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
                >
                  Reset All Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {filteredClusters.map((cluster) => {
                  const cm = getPumpFunChainMeta(cluster.chainId, cluster.mint);
                  const isSelected = activeCluster?.id === cluster.id;
                  const buyPct = Math.max(0, Math.min(100, Math.round(cluster.buyDominancePct)));
                  const netPositive = cluster.netFlowUsd >= 0;

                  return (
                    <button
                      key={cluster.id}
                      type="button"
                      onClick={() => setSelectedClusterId(cluster.id)}
                      className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3.5 text-left transition-all ${getHeatTileStyle(
                        cluster,
                        isSelected
                      )}`}
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              translate="no"
                              className="notranslate font-display text-sm font-bold text-slate-50 truncate"
                            >
                              {cluster.symbol}
                            </span>
                            <span
                              translate="no"
                              className="notranslate font-mono text-[10px] font-semibold text-slate-300"
                            >
                              · {cm.shortLabel}
                            </span>
                          </div>
                          <p
                            translate="no"
                            className="notranslate font-mono text-[11px] text-slate-400 tabular-nums truncate"
                          >
                            {formatPrice(cluster.priceUsd)} ·{' '}
                            <span
                              className={
                                cluster.priceChange5m >= 0 ? 'text-[#2DE2B1]' : 'text-rose-400'
                              }
                            >
                              {formatSignedPct(cluster.priceChange5m)} 5m
                            </span>
                          </p>
                        </div>

                        <div translate="no" className="notranslate text-right shrink-0 font-mono tabular-nums">
                          <span
                            className={`text-sm font-bold ${
                              cluster.dominantBias === 'buy'
                                ? 'text-[#2DE2B1]'
                                : cluster.dominantBias === 'sell'
                                ? 'text-rose-400'
                                : 'text-sky-300'
                            }`}
                          >
                            {cluster.clusterHeatScore}
                          </span>
                          <span className="block text-[10px] text-slate-400">
                            {cluster.frequencyTier}
                          </span>
                        </div>
                      </div>

                      {/* Buy vs Sell Ratio Bar */}
                      <div className="w-full space-y-1">
                        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-900/90">
                          <div
                            className="bg-[#2DE2B1] transition-all"
                            style={{ width: `${buyPct}%` }}
                          />
                          <div
                            className="bg-rose-500 transition-all"
                            style={{ width: `${100 - buyPct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                          <span className="text-[#2DE2B1]">
                            {cluster.whaleBuyCount} Buys ({buyPct}%)
                          </span>
                          <span className="text-rose-400">{cluster.whaleSellCount} Sells</span>
                        </div>
                      </div>

                      {/* Footer Telemetry */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2 w-full font-mono text-[10px] tabular-nums">
                        <span className="text-slate-300">
                          <span translate="no" className="notranslate">
                            {cluster.txPerMinute.toFixed(2)} tx/m
                          </span>{' '}
                          · {cluster.uniqueWhalesCount} whales
                        </span>
                        <span
                          translate="no"
                          className={`notranslate font-semibold ${
                            netPositive ? 'text-[#2DE2B1]' : 'text-rose-400'
                          }`}
                        >
                          {netPositive ? '+' : ''}
                          {formatCompactUsd(cluster.netFlowUsd)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Cluster Drilldown & Live Feed */}
          <div className="lg:col-span-4 min-w-0 space-y-4">
            <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-4 space-y-4">
              {activeCluster ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3
                          translate="no"
                          className="notranslate font-display text-base font-bold text-slate-50 truncate"
                        >
                          {activeCluster.symbol}
                        </h3>
                        <span
                          translate="no"
                          className="notranslate font-mono text-xs text-slate-400"
                        >
                          {getPumpFunChainMeta(activeCluster.chainId, activeCluster.mint).label}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                        <span translate="no" className="notranslate">
                          {activeCluster.dexId}
                        </span>{' '}
                        · Heat Score {activeCluster.clusterHeatScore}/100 ·{' '}
                        <span translate="no" className="notranslate">
                          {activeCluster.frequencyTier}
                        </span>
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums shrink-0 ${
                        activeCluster.dominantBias === 'buy'
                          ? 'text-[#2DE2B1]'
                          : activeCluster.dominantBias === 'sell'
                          ? 'text-rose-400'
                          : 'text-sky-300'
                      }`}
                    >
                      {activeCluster.dominantBias === 'buy' ? (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      ) : activeCluster.dominantBias === 'sell' ? (
                        <ArrowDownRight className="h-3.5 w-3.5" />
                      ) : (
                        <Activity className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {activeCluster.dominantBias === 'buy'
                          ? 'Accumulation'
                          : activeCluster.dominantBias === 'sell'
                          ? 'Distribution'
                          : 'Balanced'}
                      </span>
                    </span>
                  </div>

                  {/* Quick Cluster Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg border border-slate-800 bg-[#0B1220] p-2.5 font-mono text-[11px] tabular-nums">
                    <div>
                      <span className="block text-[10px] text-slate-500">Total Vol</span>
                      <strong translate="no" className="notranslate text-slate-100">
                        {formatCompactUsd(activeCluster.totalVolumeUsd)}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-500">Net Flow</span>
                      <strong
                        translate="no"
                        className={`notranslate ${
                          activeCluster.netFlowUsd >= 0 ? 'text-[#2DE2B1]' : 'text-rose-400'
                        }`}
                      >
                        {activeCluster.netFlowUsd >= 0 ? '+' : ''}
                        {formatCompactUsd(activeCluster.netFlowUsd)}
                      </strong>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="block text-[10px] text-slate-500">Frequency</span>
                      <strong translate="no" className="notranslate text-slate-100">
                        {activeCluster.txPerMinute.toFixed(2)} /m
                      </strong>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenChart({
                          chainId: activeCluster.chainId,
                          mint: activeCluster.mint,
                          pairAddress: activeCluster.pairAddress,
                          symbol: activeCluster.symbol,
                          name: activeCluster.name,
                          priceUsd: activeCluster.priceUsd,
                          url: activeCluster.dexUrl,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 shrink-0"
                    >
                      <BarChart2 className="h-3.5 w-3.5" />
                      <span>Chart</span>
                    </button>
                    <a
                      href={buildChainDexTradeUrl({
                        action: 'buy',
                        mint: activeCluster.mint,
                        pairAddress: activeCluster.pairAddress,
                        chainId: activeCluster.chainId,
                        dexUrl: activeCluster.dexUrl,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2DE2B1]/45 bg-[#2DE2B1]/15 px-3 py-1.5 text-xs font-semibold text-[#2DE2B1] hover:bg-[#2DE2B1]/25 whitespace-nowrap shrink-0"
                    >
                      <span>Buy ({getChainDexLabel(activeCluster.chainId, activeCluster.mint)})</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    {onInspectMint && (
                      <button
                        type="button"
                        onClick={() => onInspectMint(activeCluster.mint)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Scanner</span>
                      </button>
                    )}
                  </div>

                  {followError && (
                    <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                      {followError}
                    </div>
                  )}

                  {/* Top Whales inside Selected Cluster */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">
                        Active Whales in This Cluster ({activeCluster.topWallets.length})
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        1-Tap Private Follow
                      </span>
                    </div>
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                      {activeCluster.topWallets.map((w) => {
                        const isFollowed = followedAddrSet.has(
                          normalizeWalletAddr(w.walletAddress)
                        );
                        const isBusy = followingAddr === w.walletAddress;
                        return (
                          <div
                            key={w.walletAddress}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B1220] px-3 py-2"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={buildChainExplorerAccountUrl(
                                    w.walletAddress,
                                    activeCluster.chainId as PumpFunChainId
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-mono text-xs font-medium text-sky-300 hover:text-sky-200 truncate"
                                >
                                  {shortenAddress(w.walletAddress, 5)}
                                </a>
                                <span
                                  className={`font-mono text-[10px] ${
                                    w.dominantSide === 'buy'
                                      ? 'text-[#2DE2B1]'
                                      : w.dominantSide === 'sell'
                                      ? 'text-rose-400'
                                      : 'text-amber-300'
                                  }`}
                                >
                                  · {w.buyCount}B/{w.sellCount}S
                                </span>
                              </div>
                              <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                                Net{' '}
                                <span
                                  className={
                                    w.netFlowUsd >= 0 ? 'text-[#2DE2B1]' : 'text-rose-400'
                                  }
                                >
                                  {w.netFlowUsd >= 0 ? '+' : ''}
                                  {formatCompactUsd(w.netFlowUsd)}
                                </span>{' '}
                                · {formatRelativeTime(w.lastTradeAt)}
                              </p>
                            </div>

                            <button
                              type="button"
                              disabled={isFollowed || isBusy}
                              onClick={() =>
                                void handleQuickFollow(
                                  w.walletAddress,
                                  activeCluster,
                                  w.dominantSide
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                                isFollowed
                                  ? 'border-[#2DE2B1]/35 bg-[#2DE2B1]/10 text-[#2DE2B1] cursor-default'
                                  : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-[#2DE2B1]/50 hover:text-[#2DE2B1] disabled:opacity-50'
                              }`}
                            >
                              {isFollowed ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  <span>Following</span>
                                </>
                              ) : (
                                <>
                                  <UserPlus className="h-3 w-3" />
                                  <span>{isBusy ? 'Saving...' : 'Follow'}</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Cluster Recent High-Frequency Events */}
                  {activeCluster.recentEvents.length > 0 && (
                    <div className="space-y-2 border-t border-slate-800 pt-3">
                      <span className="text-xs font-semibold text-slate-200 block">
                        Latest Cluster Transactions
                      </span>
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5 font-mono text-[11px] tabular-nums">
                        {activeCluster.recentEvents.slice(0, 8).map((ev) => (
                          <div
                            key={`${ev.txHash}-${ev.timestamp}`}
                            className="flex items-center justify-between gap-2 rounded border border-slate-800/70 bg-[#0B1220] px-2.5 py-1.5"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`font-semibold shrink-0 ${
                                  ev.kind === 'buy' ? 'text-[#2DE2B1]' : 'text-rose-400'
                                }`}
                              >
                                {ev.kind === 'buy' ? 'BUY' : 'SELL'}
                              </span>
                              <span className="text-slate-300 truncate">
                                {shortenAddress(ev.walletAddress, 4)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-slate-100">{formatCompactUsd(ev.usdValue)}</span>
                              <a
                                href={buildChainExplorerTxUrl(ev.txHash, activeCluster.chainId)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="View transaction on Explorer"
                                className="text-slate-400 hover:text-sky-300"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Select any token cluster on the heatmap to inspect whale wallet details and recent transactions.
                </p>
              )}
            </section>

            {/* Cross-Chain Real-Time Hot Feed */}
            <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h3 className="text-xs font-semibold text-slate-100">
                  Cross-Chain High-Frequency Event Stream
                </h3>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {hotFeed.length} latest
                </span>
              </div>

              {hotFeed.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  Waiting for next whale transaction...
                </p>
              ) : (
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5 font-mono text-[11px] tabular-nums">
                  {hotFeed.map((ev) => {
                    const cm = getPumpFunChainMeta(ev.chainId, ev.mint);
                    return (
                      <div
                        key={`${ev.txHash}-${ev.mint}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0B1220] px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-semibold ${
                                ev.kind === 'buy' ? 'text-[#2DE2B1]' : 'text-rose-400'
                              }`}
                            >
                              {ev.kind === 'buy' ? 'BUY' : 'SELL'}
                            </span>
                            <span className="font-semibold text-slate-100 truncate">
                              {ev.symbol}
                            </span>
                            <span className="text-[10px] text-slate-400">· {cm.shortLabel}</span>
                          </div>
                          <p className="text-[10px] text-slate-500 truncate">
                            {shortenAddress(ev.walletAddress, 4)} · {formatRelativeTime(ev.timestamp)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-semibold text-slate-100">
                            {formatCompactUsd(ev.usdValue)}
                          </span>
                          <a
                            href={ev.explorerUrl || buildChainExplorerTxUrl(ev.txHash, ev.chainId)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-sky-300"
                            aria-label={`Open ${ev.symbol} transaction`}
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    );
  }
);

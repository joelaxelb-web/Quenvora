import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  RefreshCw,
  Users,
} from 'lucide-react';
import type {
  FollowedWhaleLiveActivityItem,
  FollowedWhaleProfile,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerTxUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  getChainDexLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  isValidEvmAddress,
  shortenAddress,
} from '../utils/solanaWallet';

interface WhaleActivityLogCardProps {
  followedWhales: FollowedWhaleProfile[];
  onOpenWhaleRadar: () => void;
  onInspectMint?: (mint: string) => void;
}

type ActivitySideFilter = 'all' | 'buy' | 'sell';

function normalizeActionSide(
  item: Pick<FollowedWhaleLiveActivityItem, 'tradeSide' | 'actionLabel'>
): 'buy' | 'sell' | 'transfer' {
  if (item.tradeSide === 'buy' || item.tradeSide === 'sell') {
    return item.tradeSide;
  }
  const lower = (item.actionLabel || '').toLowerCase();
  if (lower.includes('beli') || lower.includes('buy') || lower.includes('akumulasi')) {
    return 'buy';
  }
  if (lower.includes('jual') || lower.includes('sell') || lower.includes('distribusi')) {
    return 'sell';
  }
  return 'transfer';
}

export const WhaleActivityLogCard: React.FC<WhaleActivityLogCardProps> = React.memo(({
  followedWhales,
  onOpenWhaleRadar,
  onInspectMint,
}) => {
  const [liveActivities, setLiveActivities] = useState<FollowedWhaleLiveActivityItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [sideFilter, setSideFilter] = useState<ActivitySideFilter>('all');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const fetchActivities = useCallback(async (forceRefresh = false) => {
    if (inFlightRef.current && !forceRefresh) return;
    inFlightRef.current = true;
    if (forceRefresh) setLoading(true);
    try {
      const url = `/api/whales/follow/activity${forceRefresh ? '?refresh=1' : ''}`;
      const res = await fetch(url, { headers: getSessionAuthHeaders() });
      if (!res.ok) return;
      const json = (await res.json()) as {
        activities?: FollowedWhaleLiveActivityItem[];
        updatedAt?: string;
      };
      if (Array.isArray(json.activities)) {
        setLiveActivities(json.activities);
      }
      if (json.updatedAt) {
        setLastSyncedAt(json.updatedAt);
      }
    } catch {
      // Keep derived state from followedWhales if polling hiccups
    } finally {
      inFlightRef.current = false;
      if (forceRefresh) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (followedWhales.length === 0) {
      setLiveActivities([]);
      return;
    }
    void fetchActivities(false);
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchActivities(false);
    }, 6000);
    return () => window.clearInterval(interval);
  }, [fetchActivities, followedWhales.length]);

  // Combine inline followedWhales.recentActivities with live RPC activities, deduplicate by signature, newest first
  const mergedActivities = useMemo<FollowedWhaleLiveActivityItem[]>(() => {
    const map = new Map<string, FollowedWhaleLiveActivityItem>();

    for (const whale of followedWhales) {
      for (const tx of whale.recentActivities ?? []) {
        const key = `${whale.walletAddress}:${tx.signature}`;
        map.set(key, {
          ...tx,
          id: key,
          walletId: whale.id,
          walletAddress: whale.walletAddress,
          walletLabel: whale.label,
          chainId: tx.chainId ?? whale.chainId,
        });
      }
    }

    for (const item of liveActivities) {
      const key = `${item.walletAddress}:${item.signature}`;
      map.set(key, item);
    }

    return Array.from(map.values()).sort(
      (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
    );
  }, [followedWhales, liveActivities]);

  // Last 10 transactions (optionally filtered by Buy / Sell)
  const visibleTransactions = useMemo(() => {
    const filtered = mergedActivities.filter((item) => {
      if (sideFilter === 'all') return true;
      return normalizeActionSide(item) === sideFilter;
    });
    return filtered.slice(0, 10);
  }, [mergedActivities, sideFilter]);

  const counts = useMemo(() => {
    const lastTen = mergedActivities.slice(0, 10);
    let buy = 0;
    let sell = 0;
    for (const item of lastTen) {
      const side = normalizeActionSide(item);
      if (side === 'buy') buy += 1;
      else if (side === 'sell') sell += 1;
    }
    return { total: lastTen.length, buy, sell };
  }, [mergedActivities]);

  return (
    <section
      aria-label="Whale Activity Log"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400 shrink-0" />
            <h2 className="font-display text-base font-bold text-slate-50">
              Whale Activity Log
            </h2>
            <span className="rounded border border-slate-700 bg-[#090D16] px-2 py-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
              {followedWhales.length} Whale Diikuti
            </span>
          </div>
          <p className="text-xs text-slate-400">
            10 transaksi on-chain terbaru dari daftar <code className="font-mono text-slate-300">followedWhales</code> dengan status aksi Beli (Buy) &amp; Jual (Sell).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Side Filter Tabs */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-0.5">
            <button
              type="button"
              onClick={() => setSideFilter('all')}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                sideFilter === 'all'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Semua ({counts.total})
            </button>
            <button
              type="button"
              onClick={() => setSideFilter('buy')}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                sideFilter === 'buy'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-emerald-300'
              }`}
            >
              Buy ({counts.buy})
            </button>
            <button
              type="button"
              onClick={() => setSideFilter('sell')}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                sideFilter === 'sell'
                  ? 'bg-red-500/20 text-red-300'
                  : 'text-slate-400 hover:text-red-300'
              }`}
            >
              Sell ({counts.sell})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchActivities(true)}
            disabled={loading || followedWhales.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenWhaleRadar}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
          >
            <Users className="h-3.5 w-3.5 text-cyan-400" />
            <span>Kelola Whale</span>
          </button>
        </div>
      </div>

      {/* Body */}
      {followedWhales.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-800 bg-[#090D16] px-6 py-8 text-center">
          <Users className="h-6 w-6 text-slate-500" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-200">
              Belum ada whale yang diikuti
            </p>
            <p className="text-xs text-slate-400 max-w-md">
              Klik tombol Follow pada wallet whale di Whale Radar untuk memantau 10 transaksi Buy/Sell terakhirnya secara langsung di dashboard.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenWhaleRadar}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
          >
            Buka Whale Radar
          </button>
        </div>
      ) : visibleTransactions.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#090D16] px-5 py-6 text-center text-xs text-slate-400">
          {sideFilter === 'all'
            ? 'Menunggu transaksi on-chain terbaru dari whale yang diikuti...'
            : `Belum ada transaksi bertipe ${sideFilter.toUpperCase()} di antara log terbaru.`}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#090D16]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                <th className="px-4 py-2.5">Aksi</th>
                <th className="px-4 py-2.5">Whale</th>
                <th className="px-4 py-2.5">Token / Koin</th>
                <th className="px-4 py-2.5 text-right">Estimasi Nilai</th>
                <th className="px-4 py-2.5 text-right">Native Delta</th>
                <th className="px-4 py-2.5 text-right">Waktu</th>
                <th className="px-4 py-2.5 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {visibleTransactions.map((tx) => {
                const side = normalizeActionSide(tx);
                const isBuy = side === 'buy';
                const isSell = side === 'sell';
                const txChain = getPumpFunChainMeta(tx.chainId, tx.coinMint || tx.walletAddress);
                const dexLabel = tx.coinMint ? getChainDexLabel(tx.chainId, tx.coinMint) : 'DEX';
                const timeStr = tx.timestamp
                  ? new Date(tx.timestamp).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : '--:--';

                return (
                  <tr
                    key={`${tx.walletAddress}-${tx.signature}`}
                    className="hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {isBuy ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                          <ArrowUpRight className="h-3 w-3" />
                          <span>Buy</span>
                        </span>
                      ) : isSell ? (
                        <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-300">
                          <ArrowDownRight className="h-3 w-3" />
                          <span>Sell</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/70 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300">
                          <span>Transfer</span>
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="font-medium text-slate-100">
                        {tx.walletLabel || 'Tracked Whale'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {shortenAddress(tx.walletAddress)}
                      </div>
                    </td>

                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-100">
                          {tx.coinSymbol || txChain.nativeSymbol}
                        </span>
                        <span
                          className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold ${txChain.badgeClass}`}
                        >
                          {txChain.shortLabel}
                        </span>
                        {tx.coinMint && onInspectMint && (
                          <button
                            type="button"
                            onClick={() => onInspectMint(tx.coinMint as string)}
                            className="rounded border border-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 hover:border-cyan-500/50"
                          >
                            Scan
                          </button>
                        )}
                      </div>
                      {tx.coinMint && (
                        <div className="font-mono text-[10px] text-slate-500">
                          {shortenAddress(tx.coinMint)}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {tx.estimatedUsd && tx.estimatedUsd > 0
                        ? formatCompactUsd(tx.estimatedUsd)
                        : tx.tokenAmount
                        ? `${tx.tokenAmount.toLocaleString('en-US', {
                            maximumFractionDigits: 2,
                          })} ${tx.coinSymbol || ''}`
                        : '--'}
                    </td>

                    <td
                      className={`px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        tx.solDelta >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {isValidEvmAddress(tx.walletAddress) && tx.solDelta === 0
                        ? '--'
                        : `${tx.solDelta >= 0 ? '+' : ''}${tx.solDelta.toFixed(3)} ${txChain.nativeSymbol}`}
                    </td>

                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {timeStr}
                    </td>

                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {tx.coinMint && (
                          <>
                            <a
                              href={buildChainDexTradeUrl({
                                action: 'buy',
                                mint: tx.coinMint,
                                chainId: tx.chainId,
                              })}
                              target="_blank"
                              rel="noreferrer"
                              title={`Trade ${tx.coinSymbol || 'token'} di ${dexLabel}`}
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 font-mono text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <span>Beli ({dexLabel})</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <a
                              href={buildPumpFunTradeUrl(tx.coinMint, tx.chainId)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-mono text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20"
                            >
                              <span>Pump</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </>
                        )}
                        <a
                          href={
                            tx.explorerUrl ||
                            buildChainExplorerTxUrl(tx.signature, tx.chainId)
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 font-mono text-[11px] text-slate-300 hover:text-white"
                        >
                          <span>Tx</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {lastSyncedAt && followedWhales.length > 0 && (
        <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
          <span>Menampilkan {visibleTransactions.length} dari maks. 10 transaksi terakhir</span>
          <span>
            Sinkronisasi: {new Date(lastSyncedAt).toLocaleTimeString('id-ID')}
          </span>
        </div>
      )}
    </section>
  );
});

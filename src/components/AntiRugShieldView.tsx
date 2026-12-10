import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AntiRugAuditCandidate,
  AntiRugExecutiveSummary,
  DismissedEntryCoin,
} from '../types/solana';
import {
  STORAGE_FOLLOWED_WHALES_KEY,
  buildChainDexTradeUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  shortenAddress,
} from '../utils/solanaWallet';
import { evaluateCoinExpectancyProfile } from '../utils/expectancy';
import { DismissedCoinsManager } from './DismissedCoinsManager';

interface AntiRugShieldViewProps {
  candidates: AntiRugAuditCandidate[];
  loading: boolean;
  error: string | null;
  updatedAt: string | null;
  walletSolBalance: number;
  solPriceUsd: number;
  watchlistMints: string[];
  dismissedCoins?: DismissedEntryCoin[];
  onDismissCoin?: (coin: {
    mint: string;
    symbol?: string;
    name?: string;
    reason?: string;
  }) => void;
  onRestoreCoin?: (mint: string) => void;
  onClearDismissedCoins?: () => void;
  onRefresh: () => void;
  onAddWatchlist: (mint: string) => void;
  onOpenChart: (candidate: AntiRugAuditCandidate) => void;
  onInspectedCandidate: (candidate: AntiRugAuditCandidate) => void;
}

type ShieldFilter = 'all' | 'safe' | 'whale_repeat' | 'danger';

export const AntiRugShieldView: React.FC<AntiRugShieldViewProps> = ({
  candidates,
  loading,
  error,
  updatedAt,
  walletSolBalance,
  solPriceUsd,
  watchlistMints,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  onRefresh,
  onAddWatchlist,
  onOpenChart,
  onInspectedCandidate,
}) => {
  const [filter, setFilter] = useState<ShieldFilter>('all');
  const [showDismissedManager, setShowDismissedManager] = useState(false);
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [mintQuery, setMintQuery] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [tradeSolAmount, setTradeSolAmount] = useState<string>('0.5');
  const [executiveSummaries, setExecutiveSummaries] = useState<Record<string, AntiRugExecutiveSummary>>({});
  const [aiLoadingMint, setAiLoadingMint] = useState<string | null>(null);
  const [aiErrorByMint, setAiErrorByMint] = useState<Record<string, string>>({});
  const inFlightAiMintRef = useRef<string | null>(null);
  const [followedWhales, setFollowedWhales] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_FOLLOWED_WHALES_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!selectedMint && candidates.length > 0) {
      setSelectedMint(candidates[0].mint);
    }
  }, [candidates, selectedMint]);

  const dismissedMintSet = useMemo(
    () => new Set(dismissedCoins.map((c) => c.mint)),
    [dismissedCoins]
  );

  const filteredCandidates = useMemo(() => {
    return candidates.filter((c) => {
      if (dismissedMintSet.has(c.mint)) return false;
      if (filter === 'safe') return c.rugRiskLevel === 'Aman / Rendah' && !c.devDumpDetected;
      if (filter === 'whale_repeat') return c.repeatProfitWhaleCount >= 1 && !c.devDumpDetected;
      if (filter === 'danger') return c.rugRiskLevel === 'Risiko Tinggi / Dump' || c.devDumpDetected;
      return true;
    });
  }, [candidates, dismissedMintSet, filter]);

  const activeCandidate = useMemo(() => {
    const fromFiltered = filteredCandidates.find((c) => c.mint === selectedMint);
    if (fromFiltered) return fromFiltered;
    if (dismissedMintSet.size > 0) return filteredCandidates[0] ?? null;
    return (
      candidates.find((c) => c.mint === selectedMint) ??
      filteredCandidates[0] ??
      candidates[0] ??
      null
    );
  }, [candidates, filteredCandidates, selectedMint, dismissedMintSet.size]);

  const summary = useMemo(() => {
    const safeCount = candidates.filter(
      (c) => c.rugRiskLevel === 'Aman / Rendah' && !c.devDumpDetected
    ).length;
    const dumpBlockedCount = candidates.filter(
      (c) => c.devDumpDetected || c.rugRiskLevel === 'Risiko Tinggi / Dump'
    ).length;
    const repeatWhaleSignals = candidates.filter(
      (c) => c.repeatProfitWhaleCount >= 1 && !c.devDumpDetected
    ).length;
    const avgBuyPressure =
      candidates.length > 0
        ? candidates.reduce((s, c) => s + c.buyPressurePct, 0) / candidates.length
        : 0;
    return {
      safeCount,
      dumpBlockedCount,
      repeatWhaleSignals,
      avgBuyPressure,
    };
  }, [candidates]);

  const handleInspectMintSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = mintQuery.trim();
    if (!trimmed) return;
    setInspecting(true);
    setInspectError(null);
    try {
      const res = await fetch(`/api/solana/antirug-inspect/${encodeURIComponent(trimmed)}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal mengaudit alamat mint token.');
      }
      const data = (await res.json()) as { candidate: AntiRugAuditCandidate };
      onInspectedCandidate(data.candidate);
      setSelectedMint(data.candidate.mint);
      setFilter('all');
      setMintQuery('');
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Gagal memeriksa keamanan mint token.');
    } finally {
      setInspecting(false);
    }
  };

  const handleToggleFollowWhale = (walletAddress: string) => {
    setFollowedWhales((prev) => {
      const next = prev.includes(walletAddress)
        ? prev.filter((w) => w !== walletAddress)
        : [...prev, walletAddress];
      try {
        localStorage.setItem(STORAGE_FOLLOWED_WHALES_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const activeExpectancy = useMemo(() => {
    if (!activeCandidate) return null;
    if (activeCandidate.expectancy) return activeCandidate.expectancy;
    const topWhaleWin =
      activeCandidate.qualifiedWhales.length > 0
        ? Math.max(...activeCandidate.qualifiedWhales.map((w) => w.winRatePct ?? 60))
        : undefined;
    const topWhaleTrack =
      activeCandidate.qualifiedWhales.length > 0
        ? Math.max(...activeCandidate.qualifiedWhales.map((w) => w.trackRecordScore))
        : 0;
    return evaluateCoinExpectancyProfile({
      priceUsd: activeCandidate.priceUsd,
      liquidityUsd: activeCandidate.liquidityUsd,
      marketCap: activeCandidate.marketCap,
      buyPressurePct: activeCandidate.buyPressurePct,
      rugSafetyScore: activeCandidate.rugSafetyScore,
      mintAuthorityRenounced: activeCandidate.mintAuthorityRenounced,
      freezeAuthorityDisabled: activeCandidate.freezeAuthorityDisabled,
      devDumpDetected: activeCandidate.devDumpDetected,
      top10HoldersPct: activeCandidate.top10HoldersPct,
      priceChange1h: activeCandidate.priceChange1h,
      priceChange24h: activeCandidate.priceChange24h,
      whaleWinRatePct: topWhaleWin,
      whaleTrackScore: topWhaleTrack,
      repeatWhaleCount: activeCandidate.repeatProfitWhaleCount,
    });
  }, [activeCandidate]);

  const fetchAiExecutiveSummary = useCallback(
    async (cand: AntiRugAuditCandidate, forceRefresh = false) => {
      const ev =
        cand.expectancy ??
        evaluateCoinExpectancyProfile({
          priceUsd: cand.priceUsd,
          liquidityUsd: cand.liquidityUsd,
          marketCap: cand.marketCap,
          buyPressurePct: cand.buyPressurePct,
          rugSafetyScore: cand.rugSafetyScore,
          mintAuthorityRenounced: cand.mintAuthorityRenounced,
          freezeAuthorityDisabled: cand.freezeAuthorityDisabled,
          devDumpDetected: cand.devDumpDetected,
          top10HoldersPct: cand.top10HoldersPct,
          priceChange1h: cand.priceChange1h,
          priceChange24h: cand.priceChange24h,
          repeatWhaleCount: cand.repeatProfitWhaleCount,
        });

      const cacheKey = `${cand.mint}:${cand.rugSafetyScore}:${cand.devDumpDetected ? 1 : 0}`;
      if (!forceRefresh && inFlightAiMintRef.current === cacheKey) return;
      inFlightAiMintRef.current = cacheKey;
      setAiLoadingMint(cand.mint);
      setAiErrorByMint((prev) => {
        if (!prev[cand.mint]) return prev;
        const copy = { ...prev };
        delete copy[cand.mint];
        return copy;
      });

      try {
        const res = await fetch('/api/solana/antirug-executive-summary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            forceRefresh,
            candidate: {
              mint: cand.mint,
              symbol: cand.symbol,
              name: cand.name,
              priceUsd: cand.priceUsd,
              liquidityUsd: cand.liquidityUsd,
              marketCap: cand.marketCap,
              mintAuthorityRenounced: cand.mintAuthorityRenounced,
              freezeAuthorityDisabled: cand.freezeAuthorityDisabled,
              top10HoldersPct: cand.top10HoldersPct,
              rugSafetyScore: cand.rugSafetyScore,
              rugRiskLevel: cand.rugRiskLevel,
              devDumpDetected: cand.devDumpDetected,
              dumpWarningReason: cand.dumpWarningReason,
              buyPressurePct: cand.buyPressurePct,
              sellPressurePct: cand.sellPressurePct,
              netFlowRecentUsd: cand.netFlowRecentUsd,
              repeatProfitWhaleCount: cand.repeatProfitWhaleCount,
              safetyChecks: cand.safetyChecks,
              expectancy: ev,
            },
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Gagal memuat ringkasan eksekutif AI.');
        }
        const data = (await res.json()) as AntiRugExecutiveSummary;
        setExecutiveSummaries((prev) => ({
          ...prev,
          [cand.mint]: data,
        }));
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Gagal menghasilkan ringkasan eksekutif AI.';
        setAiErrorByMint((prev) => ({
          ...prev,
          [cand.mint]: message,
        }));
      } finally {
        if (inFlightAiMintRef.current === cacheKey) {
          inFlightAiMintRef.current = null;
        }
        setAiLoadingMint((prev) => (prev === cand.mint ? null : prev));
      }
    },
    []
  );

  useEffect(() => {
    if (!activeCandidate) return;
    if (
      executiveSummaries[activeCandidate.mint] ||
      aiErrorByMint[activeCandidate.mint] ||
      aiLoadingMint === activeCandidate.mint
    ) {
      return;
    }
    void fetchAiExecutiveSummary(activeCandidate, false);
  }, [
    activeCandidate,
    executiveSummaries,
    aiErrorByMint,
    aiLoadingMint,
    fetchAiExecutiveSummary,
  ]);

  const solAmountNum = Number(tradeSolAmount) > 0 ? Number(tradeSolAmount) : 0;
  const entryUsd = solAmountNum * (solPriceUsd || 0);
  const evExpectedPct = activeExpectancy?.expectedPct ?? 0;
  const expectedProfitSol = solAmountNum * (evExpectedPct / 100);
  const expectedProfitUsd = entryUsd * (evExpectedPct / 100);
  const profit25Usd = entryUsd * 0.25;
  const profit50Usd = entryUsd * 0.5;
  const slPct = activeExpectancy?.lPct ?? 9;
  const maxRiskUsd = entryUsd * (slPct / 100);
  const tp25Price =
    activeCandidate && (activeCandidate.target25PriceUsd ?? activeCandidate.priceUsd * 1.25);
  const tp50Price =
    activeCandidate && (activeCandidate.target50PriceUsd ?? activeCandidate.priceUsd * 1.5);
  const slDynamicPrice =
    activeCandidate &&
    (activeCandidate.stopLossPriceUsd ?? activeCandidate.priceUsd * (1 - slPct / 100));

  const activeAiSummary = activeCandidate ? executiveSummaries[activeCandidate.mint] : undefined;
  const activeAiError = activeCandidate ? aiErrorByMint[activeCandidate.mint] : undefined;
  const isAiLoading = activeCandidate ? aiLoadingMint === activeCandidate.mint : false;

  return (
    <div className="space-y-6">
      {/* 4-Column Anti-Rug & +12% Safe Trade KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Koin Lolos Filter Aman</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {summary.safeCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Mint &amp; Freeze nonaktif · Bebas dump
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Sinyal Whale Beli Berulang</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
            {summary.repeatWhaleSignals}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Track record bagus · Auto-notif aktif
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Rata-rata Tekanan Beli</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-50 tabular-nums">
            {summary.avgBuyPressure.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Gabungan order flow &amp; transaksi 1j
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Risiko Rug / Dump Tercegah</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-red-400 tabular-nums">
            {summary.dumpBlockedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Expectancy EV+ · TP +25% s/d +50% (Min +25%/hari)
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {/* Main Workspace Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Mint Audit Input & Candidate List (5 cols) */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0F1623] min-w-0 overflow-hidden">
          <div className="border-b border-slate-800 p-4 space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Periksa Tekanan Beli/Jual &amp; Anti-Rug
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Saring koin aman &amp; ber-EV positif untuk target profit +25% s/d +50%
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:shrink-0">
                {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
                  <button
                    type="button"
                    aria-expanded={showDismissedManager}
                    onClick={() => setShowDismissedManager((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      showDismissedManager || dismissedCoins.length > 0
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-amber-500/40'
                    }`}
                  >
                    <EyeOff className="h-3.5 w-3.5 shrink-0" />
                    <span>Disembunyikan ({dismissedCoins.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRefresh}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Pindai
                </button>
              </div>
            </div>

            {/* Direct Mint Address Anti-Rug Checker */}
            <form onSubmit={handleInspectMintSubmit} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={mintQuery}
                  onChange={(e) => setMintQuery(e.target.value)}
                  placeholder="Tempel mint token Solana untuk cek anti-rug..."
                  className="w-full rounded-lg border border-slate-700 bg-[#090D16] py-2 pl-8 pr-3 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={inspecting || !mintQuery.trim()}
                className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {inspecting ? 'Cek...' : 'Audit Mint'}
              </button>
            </form>

            {inspectError && (
              <p className="text-xs text-red-300">{inspectError}</p>
            )}

            {/* Filter Tabs */}
            <div className="inline-flex w-full items-center gap-1 rounded-lg border border-slate-800/80 bg-[#090D16] p-1 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'safe', label: 'Aman' },
                  { id: 'whale_repeat', label: 'Whale Repeat' },
                  { id: 'danger', label: 'Waspada Dump' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className={`flex-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filter === t.id
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {showDismissedManager && onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
              <DismissedCoinsManager
                dismissedCoins={dismissedCoins}
                onDismissCoin={onDismissCoin}
                onRestoreCoin={onRestoreCoin}
                onClearDismissedCoins={onClearDismissedCoins}
                onClose={() => setShowDismissedManager(false)}
                knownCoins={candidates.map((c) => ({
                  mint: c.mint,
                  symbol: c.symbol,
                  name: c.name,
                }))}
              />
            )}
          </div>

          <div className="divide-y divide-slate-800/70">
            {loading && candidates.length === 0 ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="p-4">
                  <div className="h-14 w-full rounded bg-slate-800/40" />
                </div>
              ))
            ) : filteredCandidates.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-slate-400">
                Belum ada koin yang sesuai filter ini. Pilih tab &ldquo;Semua&rdquo; atau tempel alamat mint token di atas untuk audit langsung.
              </div>
            ) : (
              filteredCandidates.map((item, idx) => {
                const isSelected = activeCandidate?.mint === item.mint;
                return (
                  <div
                    key={`${item.chainId || 'chain'}-${item.mint.toLowerCase()}-${item.pairAddress || idx}`}
                    onClick={() => setSelectedMint(item.mint)}
                    className={`cursor-pointer p-4 transition-colors space-y-2 ${
                      isSelected ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.logoUri ? (
                          <img
                            src={item.logoUri}
                            alt={item.symbol}
                            referrerPolicy="no-referrer"
                            className="h-7 w-7 shrink-0 rounded-full bg-slate-800 object-cover"
                          />
                        ) : (
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-[10px] font-semibold text-slate-300">
                            {item.symbol.slice(0, 2)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-slate-100 truncate">
                              {item.symbol}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                item.rugRiskLevel === 'Aman / Rendah'
                                  ? 'text-emerald-400'
                                  : item.rugRiskLevel === 'Waspada'
                                  ? 'text-amber-400'
                                  : 'text-red-400'
                              }`}
                            >
                              {item.rugRiskLevel === 'Aman / Rendah' ? (
                                <ShieldCheck className="h-3 w-3" />
                              ) : (
                                <ShieldAlert className="h-3 w-3" />
                              )}
                              {item.rugRiskLevel}
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                            Skor Aman {item.rugSafetyScore}/100 · Liq {formatCompactUsd(item.liquidityUsd)}
                          </p>
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p className="text-xs font-semibold text-slate-100">
                          {formatPrice(item.priceUsd)}
                        </p>
                        <p className="text-[11px] text-emerald-400">
                          TP +25%..+50% ·{' '}
                          <span
                            className={
                              (item.expectancy?.expectedPct ?? 0) >= 10
                                ? 'text-cyan-300'
                                : (item.expectancy?.expectedPct ?? 0) > 0
                                ? 'text-amber-300'
                                : 'text-red-300'
                            }
                          >
                            E={(item.expectancy?.expectedPct ?? 0) >= 0 ? '+' : ''}
                            {(item.expectancy?.expectedPct ?? 0).toFixed(1)}%
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Compact Buy vs Sell Pressure Bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span className="text-emerald-400">
                          Tekanan Beli {item.buyPressurePct.toFixed(0)}%
                        </span>
                        <span className="text-slate-400">
                          {item.repeatProfitWhaleCount > 0 ? (
                            <strong className="text-amber-300">
                              {item.repeatProfitWhaleCount} Whale Beli Berulang
                            </strong>
                          ) : (
                            `${item.activeTradersCount} trader aktif`
                          )}
                        </span>
                        <span className="text-red-400">
                          Jual {item.sellPressurePct.toFixed(0)}%
                        </span>
                      </div>
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-red-500/30">
                        <div
                          className="h-full bg-emerald-400 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, item.buyPressurePct))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {updatedAt && (
            <div className="border-t border-slate-800/80 px-4 py-2.5 text-[11px] text-slate-500 flex items-center justify-between">
              <span>Audit on-chain via Solana RPC &amp; GeckoTerminal</span>
              <span className="font-mono tabular-nums">
                {new Date(updatedAt).toLocaleTimeString('id-ID')}
              </span>
            </div>
          )}
        </div>

        {/* Right: Detailed Anti-Rug Security Audit, Order Pressure, Whale Track Records & +12% Planner (7 cols) */}
        <div className="lg:col-span-7 space-y-5">
          {activeCandidate ? (
            <>
              {/* Top Token Security & Pressure Overview */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-bold text-slate-50">
                        {activeCandidate.symbol} · {activeCandidate.name}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          activeCandidate.rugRiskLevel === 'Aman / Rendah'
                            ? 'text-emerald-400'
                            : activeCandidate.rugRiskLevel === 'Waspada'
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }`}
                      >
                        {activeCandidate.rugRiskLevel === 'Aman / Rendah' ? (
                          <ShieldCheck className="h-4 w-4" />
                        ) : (
                          <ShieldAlert className="h-4 w-4" />
                        )}
                        {activeCandidate.rugRiskLevel} ({activeCandidate.rugSafetyScore}/100)
                      </span>
                    </div>
                    <p className="font-mono text-xs text-slate-400 tabular-nums mt-0.5">
                      Harga {formatPrice(activeCandidate.priceUsd)} (
                      <span
                        className={
                          activeCandidate.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }
                      >
                        {formatSignedPct(activeCandidate.priceChange1h)} 1j
                      </span>
                      ) · MCap {formatCompactUsd(activeCandidate.marketCap)} · Liq{' '}
                      {formatCompactUsd(activeCandidate.liquidityUsd)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenChart(activeCandidate)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
                    >
                      <BarChart2 className="h-3.5 w-3.5" />
                      Buka Chart &amp; Sentimen
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddWatchlist(activeCandidate.mint)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      {watchlistMints.includes(activeCandidate.mint) ? 'Di Watchlist' : '+ Watchlist'}
                    </button>
                    {onDismissCoin && (
                      <button
                        type="button"
                        onClick={() =>
                          onDismissCoin({
                            mint: activeCandidate.mint,
                            symbol: activeCandidate.symbol,
                            name: activeCandidate.name,
                            reason: 'Disembunyikan dari Anti-Rug Shield',
                          })
                        }
                        title={`Jangan munculkan lagi ${activeCandidate.symbol} di saran entry`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-amber-500/45 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
                      >
                        <EyeOff className="h-3.5 w-3.5 shrink-0" />
                        <span>Jangan Munculkan</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Dev Dump Alert Banner (if detected) */}
                {activeCandidate.devDumpDetected && activeCandidate.dumpWarningReason && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <div>
                      <p className="font-semibold text-red-300">
                        Peringatan Penjualan Masif / Indikasi Dump Terdeteksi
                      </p>
                      <p className="mt-0.5">{activeCandidate.dumpWarningReason}</p>
                    </div>
                  </div>
                )}

                {/* Panel Ringkasan Eksekutif AI (Anti-RugShield) */}
                <section
                  aria-label="Ringkasan Eksekutif Keamanan Token AI"
                  className="rounded-lg border border-cyan-500/30 bg-[#090D16] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-cyan-400 shrink-0" />
                      <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-100">
                        Ringkasan Eksekutif Keamanan AI · {activeCandidate.symbol}
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeAiSummary && (
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            activeAiSummary.verdictBadge === 'LAYAK ENTRY (EV POSITIF)'
                              ? 'text-emerald-400'
                              : activeAiSummary.verdictBadge === 'PANTAU KETAT'
                              ? 'text-amber-300'
                              : 'text-red-400'
                          }`}
                        >
                          {activeAiSummary.verdictBadge}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={isAiLoading}
                        onClick={() => void fetchAiExecutiveSummary(activeCandidate, true)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <RefreshCw className={`h-3 w-3 ${isAiLoading ? 'animate-spin' : ''}`} />
                        <span>{isAiLoading ? 'Menganalisis...' : 'Analisis Ulang AI'}</span>
                      </button>
                    </div>
                  </div>

                  {isAiLoading && !activeAiSummary ? (
                    <div className="space-y-2 py-1" aria-live="polite">
                      <div className="h-4 w-5/6 rounded bg-slate-800/70 animate-pulse" />
                      <div className="h-4 w-2/3 rounded bg-slate-800/50 animate-pulse" />
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                        <div className="h-12 rounded bg-slate-800/40 animate-pulse" />
                        <div className="h-12 rounded bg-slate-800/40 animate-pulse" />
                      </div>
                    </div>
                  ) : activeAiError ? (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs text-red-200"
                    >
                      <span>{activeAiError}</span>
                      <button
                        type="button"
                        onClick={() => void fetchAiExecutiveSummary(activeCandidate, true)}
                        className="rounded border border-red-400/40 bg-red-500/20 px-2.5 py-1 text-[11px] font-semibold text-red-100 hover:bg-red-500/30 whitespace-nowrap"
                      >
                        Coba Lagi AI
                      </button>
                    </div>
                  ) : activeAiSummary ? (
                    <div className="space-y-3">
                      <p className="text-xs leading-relaxed font-medium text-slate-100">
                        {activeAiSummary.executiveSummary}
                      </p>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-[11px]">
                        <div className="rounded-md border border-slate-800/90 bg-[#0F1623] p-2.5 space-y-0.5">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                            Kepemilikan &amp; Otoritas
                          </p>
                          <p className="text-slate-200 leading-relaxed">
                            {activeAiSummary.authorityVerdict}
                          </p>
                        </div>

                        <div className="rounded-md border border-slate-800/90 bg-[#0F1623] p-2.5 space-y-0.5">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                            Likuiditas &amp; Dompet Pengembang
                          </p>
                          <p className="text-slate-200 leading-relaxed">
                            {activeAiSummary.liquidityAndDevRisk}
                          </p>
                        </div>

                        <div className="rounded-md border border-slate-800/90 bg-[#0F1623] p-2.5 space-y-0.5">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                            Arus Whale &amp; Tekanan Order
                          </p>
                          <p className="text-slate-200 leading-relaxed">
                            {activeAiSummary.whaleAndFlowVerdict}
                          </p>
                        </div>

                        <div className="rounded-md border border-slate-800/90 bg-[#0F1623] p-2.5 space-y-0.5">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
                            Rekomendasi Eksekusi &amp; EV
                          </p>
                          <p className="text-emerald-200 leading-relaxed">
                            {activeAiSummary.actionableAdvice}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-500">
                        <span>Model: {activeAiSummary.model}</span>
                        <span>
                          Dianalisis:{' '}
                          {new Date(activeAiSummary.analyzedAt).toLocaleTimeString('id-ID')}
                          {activeAiSummary.cached ? ' · Cache' : ''}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </section>

                {/* Buy vs Sell Pressure Meter */}
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-200">
                      Meteran Tekanan Beli vs Tekanan Jual (Real-Time)
                    </span>
                    <span className="font-mono tabular-nums text-slate-300">
                      Net Flow Terbaru:{' '}
                      <strong
                        className={
                          activeCandidate.netFlowRecentUsd >= 0
                            ? 'text-emerald-400'
                            : 'text-red-400'
                        }
                      >
                        {activeCandidate.netFlowRecentUsd >= 0 ? '+' : '-'}
                        {formatCompactUsd(Math.abs(activeCandidate.netFlowRecentUsd))}
                      </strong>
                    </span>
                  </div>

                  <div className="flex h-3 w-full overflow-hidden rounded-md bg-red-500/40">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, activeCandidate.buyPressurePct))}%`,
                      }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
                    <span className="text-emerald-400">
                      Beli: {activeCandidate.buyPressurePct.toFixed(1)}% ({activeCandidate.txns1hBuys} tx 1j)
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      {activeCandidate.uniqueBuyersCount} pembeli aktif · {activeCandidate.activeTradersCount} total trader
                    </span>
                    <span className="text-red-400">
                      Jual: {activeCandidate.sellPressurePct.toFixed(1)}% ({activeCandidate.txns1hSells} tx 1j)
                    </span>
                  </div>
                </div>

                {/* On-Chain Security Checklist Grid */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <p className="text-slate-400">Mint Authority</p>
                    <p
                      className={`mt-1 inline-flex items-center gap-1 font-semibold ${
                        activeCandidate.mintAuthorityRenounced ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {activeCandidate.mintAuthorityRenounced ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      {activeCandidate.mintAuthorityRenounced ? 'Nonaktif (Aman)' : 'Masih Aktif'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <p className="text-slate-400">Freeze Authority</p>
                    <p
                      className={`mt-1 inline-flex items-center gap-1 font-semibold ${
                        activeCandidate.freezeAuthorityDisabled ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {activeCandidate.freezeAuthorityDisabled ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      {activeCandidate.freezeAuthorityDisabled ? 'Nonaktif (Aman)' : 'Masih Aktif'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <p className="text-slate-400">Top 10 Holder</p>
                    <p className="mt-1 font-mono font-semibold text-slate-100 tabular-nums">
                      {activeCandidate.top10HoldersPct !== null
                        ? `${activeCandidate.top10HoldersPct}% suplai`
                        : 'Terdistribusi'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <p className="text-slate-400">Status Dump Dev</p>
                    <p
                      className={`mt-1 font-semibold ${
                        activeCandidate.devDumpDetected ? 'text-red-400' : 'text-emerald-400'
                      }`}
                    >
                      {activeCandidate.devDumpDetected ? 'Terdeteksi Dump' : 'Bersih / Normal'}
                    </p>
                  </div>
                </div>

                {/* Expectancy E = (Pw × W) − (Pl × L) − C & +25%..+50% Profit Planner */}
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                      <TrendingUp className="h-4 w-4 text-emerald-400" />
                      <span>
                        Kalkulator Expectancy{' '}
                        <span className="font-mono text-cyan-300">
                          E = (Pw × W) − (Pl × L) − C
                        </span>{' '}
                        · Target Profit +25% s/d +50%
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      Saldo Wallet: {walletSolBalance.toFixed(3)} SOL
                    </span>
                  </div>

                  {activeExpectancy && (
                    <div className="rounded-md border border-slate-800/90 bg-[#0F1623] px-3 py-2.5 space-y-1.5 font-mono text-[11px] tabular-nums">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-slate-300">
                          E = ({(activeExpectancy.pw * 100).toFixed(1)}% × +{activeExpectancy.wPct}%) − (
                          {(activeExpectancy.pl * 100).toFixed(1)}% × {activeExpectancy.lPct}%) −{' '}
                          {activeExpectancy.cPct}%
                        </span>
                        <span
                          className={`font-semibold ${
                            activeExpectancy.expectedPct >= 10
                              ? 'text-emerald-400'
                              : activeExpectancy.expectedPct > 0
                              ? 'text-amber-300'
                              : 'text-red-400'
                          }`}
                        >
                          E = {activeExpectancy.expectedPct >= 0 ? '+' : ''}
                          {activeExpectancy.expectedPct.toFixed(2)}% / tx · {activeExpectancy.evGrade}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                        <span>
                          PF {activeExpectancy.profitFactor.toFixed(2)}x · Biaya+Slippage{' '}
                          {activeExpectancy.cPct.toFixed(2)}%
                        </span>
                        <span className="text-cyan-300">
                          {activeExpectancy.tradesForDaily25
                            ? `Target ≥+25%/hari: ~${activeExpectancy.tradesForDaily25} setup EV+ (${
                                activeExpectancy.projectedDaily2TradesPct >= 0 ? '+' : ''
                              }${activeExpectancy.projectedDaily2TradesPct.toFixed(1)}% per 2 trade)`
                            : 'Expectancy negatif — tunda entry'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-5 font-mono tabular-nums text-xs">
                    <div>
                      <label
                        htmlFor="antirug-sol-size"
                        className="block font-sans text-[11px] text-slate-400 mb-1"
                      >
                        Modal (SOL)
                      </label>
                      <input
                        id="antirug-sol-size"
                        type="number"
                        step="0.1"
                        min="0"
                        value={tradeSolAmount}
                        onChange={(e) => setTradeSolAmount(e.target.value)}
                        className="w-full rounded-md border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div className="rounded-md border border-slate-800 bg-[#0F1623] px-3 py-2">
                      <p className="font-sans text-[11px] text-slate-400">TP1 Min (+25%)</p>
                      <p className="font-semibold text-emerald-400">
                        {formatPrice(tp25Price || activeCandidate.priceUsd * 1.25)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {entryUsd > 0 ? `+${formatCompactUsd(profit25Usd)}` : 'Target dasar'}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-800 bg-[#0F1623] px-3 py-2">
                      <p className="font-sans text-[11px] text-slate-400">TP2 Max (+50%)</p>
                      <p className="font-semibold text-emerald-300">
                        {formatPrice(tp50Price || activeCandidate.priceUsd * 1.5)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {entryUsd > 0 ? `+${formatCompactUsd(profit50Usd)}` : 'Batas atas'}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-800 bg-[#0F1623] px-3 py-2">
                      <p className="font-sans text-[11px] text-slate-400">Stop-Loss (-{slPct}%)</p>
                      <p className="font-semibold text-red-400">
                        {formatPrice(slDynamicPrice || activeCandidate.stopLoss6PriceUsd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {entryUsd > 0 ? `-${formatCompactUsd(maxRiskUsd)}` : 'Jaga EV+'}
                      </p>
                    </div>
                    <div className="flex flex-col justify-center gap-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <a
                          href={buildChainDexTradeUrl({
                            action: 'buy',
                            mint: activeCandidate.mint,
                            pairAddress: activeCandidate.pairAddress,
                            chainId: activeCandidate.chainId,
                            dexUrl: activeCandidate.url,
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1.5 font-sans text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                        >
                          <span>{getChainDexLabel(activeCandidate.chainId, activeCandidate.mint)}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <a
                          href={buildPumpFunTradeUrl(activeCandidate.mint, activeCandidate.chainId)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1.5 font-sans text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                        >
                          <span>Pump.fun</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      <div className="text-center text-[10px] text-cyan-300">
                        EV: {expectedProfitSol >= 0 ? '+' : ''}
                        {expectedProfitSol.toFixed(3)} SOL (
                        {expectedProfitUsd >= 0 ? '+' : '-'}${Math.abs(expectedProfitUsd).toFixed(2)})
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Verified Profitable Repeat-Buying Whales Section */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
                  <div>
                    <h4 className="font-display text-sm font-semibold text-slate-100">
                      Whale Track Record Bagus di Pool {activeCandidate.symbol}
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Diverifikasi lewat saldo on-chain Solana RPC &amp; frekuensi pembelian berulang tanpa dump
                    </p>
                  </div>
                  <span className="font-mono text-xs text-amber-300 tabular-nums">
                    {activeCandidate.repeatProfitWhaleCount} whale beli berulang
                  </span>
                </div>

                <div className="divide-y divide-slate-800/70">
                  {activeCandidate.qualifiedWhales.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-400">
                      Belum ada wallet whale berulang yang terdeteksi di jendela transaksi terbaru pada koin ini.
                    </div>
                  ) : (
                    activeCandidate.qualifiedWhales.map((whale) => {
                      const isFollowed = followedWhales.includes(whale.walletAddress);
                      return (
                        <div key={whale.walletAddress} className="p-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <Wallet className="h-3.5 w-3.5 text-slate-400" />
                              <a
                                href={`https://solscan.io/account/${whale.walletAddress}`}
                                target="_blank"
                                rel="noreferrer"
                                className="font-mono font-semibold text-slate-100 hover:text-emerald-300"
                              >
                                {shortenAddress(whale.walletAddress, 6)}
                              </a>
                              <span className="text-slate-700" aria-hidden="true">·</span>
                              <span
                                className={`font-semibold ${
                                  whale.trackRecordLabel === 'Smart Money Terverifikasi'
                                    ? 'text-emerald-400'
                                    : whale.trackRecordLabel === 'Whale Aktif'
                                    ? 'text-amber-300'
                                    : 'text-slate-300'
                                }`}
                              >
                                {whale.trackRecordLabel} ({whale.trackRecordScore}/100)
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleToggleFollowWhale(whale.walletAddress)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                isFollowed
                                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                  : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                              }`}
                            >
                              <Bookmark
                                className="h-3 w-3"
                                fill={isFollowed ? 'currentColor' : 'none'}
                              />
                              {isFollowed ? 'Diikuti' : 'Ikuti Whale'}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs tabular-nums text-slate-300">
                            <span>
                              Aktivitas:{' '}
                              <strong className="text-emerald-400">{whale.buyCount}x Beli</strong> /{' '}
                              <strong className="text-red-400">{whale.sellCount}x Jual</strong>
                            </span>
                            <span>
                              Net Beli:{' '}
                              <strong className="text-emerald-400">
                                +{formatCompactUsd(Math.max(0, whale.netBuyUsd))}
                              </strong>
                            </span>
                            <span>
                              Portofolio On-Chain:{' '}
                              <strong className="text-slate-100">
                                {whale.portfolioValueUsd > 0
                                  ? formatCompactUsd(whale.portfolioValueUsd)
                                  : `${whale.solBalance} SOL`}
                              </strong>
                            </span>
                            {whale.topHoldings.length > 0 && (
                              <span className="font-sans text-slate-400">
                                Aset Utama: <strong className="text-slate-200">{whale.topHoldings.join(', ')}</strong>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-10 text-center text-xs text-slate-400">
              Pilih koin dari daftar di kiri atau tempel alamat mint token untuk memeriksa tekanan beli/jual, proteksi rugpull, serta jejak whale track record bagus.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

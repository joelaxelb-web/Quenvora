import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  Bell,
  Check,
  ExternalLink,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  DismissedEntryCoin,
  FollowedWhaleProfile,
  PumpFunChainId,
  WhaleEarlyEntryConfig,
  WhaleEarlySafeCandidate,
  WhaleEarlySafeScanResponse,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';
import { evaluateCoinExpectancyProfile } from '../utils/expectancy';
import { DismissedCoinsManager } from './DismissedCoinsManager';

interface WhaleEarlyEntryPanelProps {
  selectedChain?: PumpFunChainId;
  followedWhales: FollowedWhaleProfile[];
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onAddWatchlist: (mint: string) => void;
  onOpenFullChart: (token: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name: string;
    priceUsd: number;
    url: string;
    chainId?: string;
    target2xPriceUsd?: number;
  }) => void;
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

const DEFAULT_CONFIG: WhaleEarlyEntryConfig = {
  enabled: true,
  autoTelegramAlert: true,
  maxPairAgeHours: 72,
  maxMarketCapUsd: 20_000_000,
  minLiquidityUsd: 15_000,
  minWhaleNetBuyUsd: 1_000,
  minWhaleBuyCount: 1,
  minWhaleWinRatePct: 70,
  minRugSafetyScore: 65,
  maxTop10HoldersPct: 50,
  requireMintRenounced: true,
  requireFreezeDisabled: true,
  excludeDevDump: true,
  maxPriceChange24hPct: 250,
  minBuyPressurePct: 52,
  targetUpsideMultiplier: 3.0,
  updatedAt: '',
};

const PRESETS: Array<{
  id: string;
  label: string;
  patch: Partial<WhaleEarlyEntryConfig>;
}> = [
  {
    id: 'conservative',
    label: 'Konservatif Anti-Dump',
    patch: {
      maxPairAgeHours: 72,
      maxMarketCapUsd: 20_000_000,
      minLiquidityUsd: 35_000,
      minWhaleNetBuyUsd: 1_500,
      minWhaleBuyCount: 2,
      minWhaleWinRatePct: 75,
      minRugSafetyScore: 76,
      maxTop10HoldersPct: 45,
      requireMintRenounced: true,
      requireFreezeDisabled: true,
      excludeDevDump: true,
      maxPriceChange24hPct: 120,
      minBuyPressurePct: 55,
      targetUpsideMultiplier: 2.5,
    },
  },
  {
    id: 'early_hunter',
    label: 'Pemburu Early 3x–5x',
    patch: {
      maxPairAgeHours: 72,
      maxMarketCapUsd: 20_000_000,
      minLiquidityUsd: 15_000,
      minWhaleNetBuyUsd: 1_000,
      minWhaleBuyCount: 1,
      minWhaleWinRatePct: 70,
      minRugSafetyScore: 65,
      maxTop10HoldersPct: 50,
      requireMintRenounced: true,
      requireFreezeDisabled: true,
      excludeDevDump: true,
      maxPriceChange24hPct: 250,
      minBuyPressurePct: 52,
      targetUpsideMultiplier: 3.0,
    },
  },
  {
    id: 'ultra_fresh',
    label: 'Listing Baru (<24 Jam)',
    patch: {
      maxPairAgeHours: 24,
      maxMarketCapUsd: 10_000_000,
      minLiquidityUsd: 15_000,
      minWhaleNetBuyUsd: 500,
      minWhaleBuyCount: 1,
      minRugSafetyScore: 62,
      maxTop10HoldersPct: 55,
      requireMintRenounced: true,
      requireFreezeDisabled: true,
      excludeDevDump: true,
      maxPriceChange24hPct: 300,
      minBuyPressurePct: 50,
      targetUpsideMultiplier: 5.0,
    },
  },
];

export const WhaleEarlyEntryPanel: React.FC<WhaleEarlyEntryPanelProps> = ({
  selectedChain = 'all',
  followedWhales,
  onFollowWhale,
  onAddWatchlist,
  onOpenFullChart,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
}) => {
  const [config, setConfig] = useState<WhaleEarlyEntryConfig>(DEFAULT_CONFIG);
  const [draft, setDraft] = useState<WhaleEarlyEntryConfig>(DEFAULT_CONFIG);
  const [showSettings, setShowSettings] = useState(true);
  const [showDismissedManager, setShowDismissedManager] = useState(false);

  const [candidates, setCandidates] = useState<WhaleEarlySafeCandidate[]>([]);
  const [scannedPoolsCount, setScannedPoolsCount] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [followingAddr, setFollowingAddr] = useState<string | null>(null);
  const [addedWatchlist, setAddedWatchlist] = useState<Set<string>>(new Set());

  const dismissedMintSet = React.useMemo(
    () => new Set(dismissedCoins.map((c) => c.mint)),
    [dismissedCoins]
  );
  const visibleCandidates = React.useMemo(
    () => candidates.filter((c) => !dismissedMintSet.has(c.mint)),
    [candidates, dismissedMintSet]
  );

  const inFlightRef = useRef(false);

  const fetchScan = useCallback(async (forceRefresh = false, silent = false) => {
    if (inFlightRef.current && !forceRefresh) return;
    inFlightRef.current = true;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const params = new URLSearchParams();
      params.set('chain', selectedChain);
      if (forceRefresh) params.set('refresh', '1');
      const url = `/api/solana/whales/early-safe-entries?${params.toString()}`;
      const res = await fetch(url);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal memindai koin baru anti-dump.');
      }
      const data = (await res.json()) as WhaleEarlySafeScanResponse;
      setCandidates(data.candidates ?? []);
      setScannedPoolsCount(data.scannedPoolsCount ?? 0);
      setUpdatedAt(data.updatedAt);
      setError(null);
      if (data.config) {
        setConfig(data.config);
        setDraft((prev) => (prev.updatedAt ? prev : data.config));
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Gagal memuat radar koin baru whale.');
      }
    } finally {
      inFlightRef.current = false;
      if (!silent) setLoading(false);
    }
  }, [selectedChain]);

  useEffect(() => {
    const init = async () => {
      try {
        const cfgRes = await fetch('/api/whales/early-config');
        if (cfgRes.ok) {
          const cfgData = (await cfgRes.json()) as { config: WhaleEarlyEntryConfig };
          if (cfgData.config) {
            setConfig(cfgData.config);
            setDraft(cfgData.config);
          }
        }
      } catch {
        // Non-blocking fallback
      }
      await fetchScan(false, false);
    };
    void init();
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(8, refreshRateSec * 2) * 1000;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchScan(false, true);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchScan(true, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchScan, refreshRateSec, isAutoRefreshPaused]);

  const handleSaveAndScan = async (overrideConfig?: WhaleEarlyEntryConfig) => {
    const payload = overrideConfig ?? draft;
    setSaving(true);
    setError(null);
    setSaveNotice(null);
    try {
      const res = await fetch('/api/whales/early-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal menyimpan settingan filter.');
      }
      const data = (await res.json()) as { config: WhaleEarlyEntryConfig };
      setConfig(data.config);
      setDraft(data.config);
      setSaveNotice(
        'Settingan berhasil disimpan & disinkronkan ke monitor Telegram 24/7. Memindai koin terbaru...'
      );
      await fetchScan(true);
      window.setTimeout(() => setSaveNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui settingan.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyPreset = (presetPatch: Partial<WhaleEarlyEntryConfig>) => {
    const next = { ...draft, ...presetPatch };
    setDraft(next);
    void handleSaveAndScan(next);
  };

  const handleFollowEarlyWhale = async (
    walletAddress: string,
    symbol: string,
    coinChainId?: string
  ) => {
    setFollowingAddr(walletAddress);
    try {
      await onFollowWhale({
        walletAddress,
        label: `Early Whale ${symbol}`,
        chainId: coinChainId,
        autoTelegramNotify: true,
      });
    } finally {
      setFollowingAddr(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623]">
      {/* Header */}
      <div className="border-b border-slate-800 px-5 py-4 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400 font-medium">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Filter Kustom Early Entry Anti-Dump</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400">
              {config.enabled && config.autoTelegramAlert
                ? 'Sinkron Telegram 24/7 Aktif'
                : 'Mode Pantau Web Saja'}
            </span>
          </div>
          <h2 className="font-display text-base font-semibold text-slate-100">
            Radar Koin Baru Masuk Whale (Aman dari Dump &amp; Potensi Profit Besar)
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Atur sendiri batas umur koin baru, skor anti-rug, batas konsentrasi holder teratas, minimal akumulasi whale, dan target profit. Setiap koin yang lolos otomatis muncul di sini dan dikirim ke Telegram Anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              showSettings
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{showSettings ? 'Tutup Settingan' : 'Ubah Settingan'}</span>
          </button>

          {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
            <button
              type="button"
              onClick={() => setShowDismissedManager((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                showDismissedManager || dismissedCoins.length > 0
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                  : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5 shrink-0" />
              <span>Disembunyikan ({dismissedCoins.length})</span>
            </button>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => fetchScan(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Memindai...' : 'Pindai Live'}</span>
          </button>
        </div>
      </div>

      {/* Active Rules Summary Strip (Clean inline metadata) */}
      <div className="border-b border-slate-800/80 bg-[#090D16]/60 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono tabular-nums">
        <span>
          Aturan Aktif: WR Whale &ge; {config.minWhaleWinRatePct ?? 70}% · Akumulasi &ge;{' '}
          {formatCompactUsd(config.minWhaleNetBuyUsd)} · Pool &le; {config.maxPairAgeHours}j · MCap &le;{' '}
          {formatCompactUsd(config.maxMarketCapUsd)} · Liq &ge;{' '}
          {formatCompactUsd(config.minLiquidityUsd)} · Skor Aman &ge; {config.minRugSafetyScore}/100 ·
          Top-10 &le; {config.maxTop10HoldersPct}% · Target {config.targetUpsideMultiplier}x
        </span>
        <span>
          {scannedPoolsCount > 0
            ? `${visibleCandidates.length} lolos dari ${scannedPoolsCount} pool diaudit`
            : 'Menunggu hasil audit'}
        </span>
      </div>

      {/* Editable Specific Settings Drawer */}
      {showSettings && (
        <div className="border-b border-slate-800 bg-[#090D16] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-200">
                Settingan Spesifik (Dapat Diubah Kapan Saja)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pilih preset cepat atau sesuaikan angka batas keamanan anti-dump dan target profit Anda.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={saving}
                  onClick={() => handleApplyPreset(preset.patch)}
                  className="rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-50 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* 1. Kebaruan Pool & Harga */}
            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Usia Pool Maksimal (Jam)</span>
              <input
                type="number"
                min={1}
                max={720}
                value={draft.maxPairAgeHours}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maxPairAgeHours: Number(e.target.value) || 1 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Contoh: 24j (sangat baru), 72j (3 hari awal)
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Market Cap Maksimal (USD)</span>
              <input
                type="number"
                min={100000}
                step={500000}
                value={draft.maxMarketCapUsd}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maxMarketCapUsd: Number(e.target.value) || 1000000 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Cap kecil memberi ruang profit besar ({formatCompactUsd(draft.maxMarketCapUsd)})
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Likuiditas Pool Minimal (USD)</span>
              <input
                type="number"
                min={5000}
                step={5000}
                value={draft.minLiquidityUsd}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, minLiquidityUsd: Number(e.target.value) || 5000 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Cegah koin sepi &amp; slippage ekstrem ({formatCompactUsd(draft.minLiquidityUsd)})
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Maks Kenaikan 24j (%)</span>
              <input
                type="number"
                min={5}
                max={500}
                value={draft.maxPriceChange24hPct}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maxPriceChange24hPct: Number(e.target.value) || 50 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Hindari masuk telat setelah koin sudah pump tinggi
              </span>
            </label>

            {/* 2. Proteksi Anti-Dump */}
            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Skor Anti-Rug Minimal (0–100)</span>
              <input
                type="number"
                min={30}
                max={100}
                value={draft.minRugSafetyScore}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, minRugSafetyScore: Number(e.target.value) || 60 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Rekomendasi &ge; 72 untuk proteksi anti-dump kuat
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Batas Top-10 Holder (%)</span>
              <input
                type="number"
                min={10}
                max={95}
                value={draft.maxTop10HoldersPct}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maxTop10HoldersPct: Number(e.target.value) || 45 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Tolak koin jika suplai terkonsentrasi di segelintir wallet
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Net Beli Whale Minimal (USD)</span>
              <input
                type="number"
                min={250}
                step={250}
                value={draft.minWhaleNetBuyUsd}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, minWhaleNetBuyUsd: Number(e.target.value) || 500 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Minimal modal masuk bersih dari wallet besar
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Target Profit Kelipatan (x)</span>
              <div className="grid grid-cols-3 gap-1.5">
                {[2, 3, 5].map((mult) => (
                  <button
                    key={mult}
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, targetUpsideMultiplier: mult }))}
                    className={`rounded-lg border py-2 font-mono text-xs font-semibold tabular-nums transition-colors ${
                      draft.targetUpsideMultiplier === mult
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:text-white'
                    }`}
                  >
                    {mult}.0x
                  </button>
                ))}
              </div>
              <span className="block text-[11px] text-slate-500">
                Menghitung harga target &amp; skor potensi cuan
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-1">
            <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span>Wajib Mint Renounced</span>
              <input
                type="checkbox"
                checked={draft.requireMintRenounced}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, requireMintRenounced: e.target.checked }))
                }
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span>Wajib Freeze Disabled</span>
              <input
                type="checkbox"
                checked={draft.requireFreezeDisabled}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, requireFreezeDisabled: e.target.checked }))
                }
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span>Blokir Dev/Whale Dump</span>
              <input
                type="checkbox"
                checked={draft.excludeDevDump}
                onChange={(e) => setDraft((p) => ({ ...p, excludeDevDump: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <Bell className="h-3.5 w-3.5 text-cyan-400" />
                Push Telegram 24/7
              </span>
              <input
                type="checkbox"
                checked={draft.autoTelegramAlert}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, autoTelegramAlert: e.target.checked }))
                }
                className="h-4 w-4 accent-emerald-500"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
              <label className="inline-flex items-center gap-2">
                <span>Min. Win-Rate Whale (%):</span>
                <input
                  type="number"
                  min={40}
                  max={95}
                  value={draft.minWhaleWinRatePct ?? 70}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      minWhaleWinRatePct: Math.min(95, Math.max(40, Number(e.target.value) || 70)),
                    }))
                  }
                  className="w-16 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 font-mono text-emerald-300 tabular-nums"
                />
              </label>

              <label className="inline-flex flex-wrap items-center gap-2 max-w-full">
                <span>Min Order Beli Whale:</span>
                <select
                  value={draft.minWhaleBuyCount}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, minWhaleBuyCount: Number(e.target.value) }))
                  }
                  className="max-w-full min-w-0 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 font-mono text-slate-200"
                >
                  <option value={1}>1x Beli</option>
                  <option value={2}>2x Beli (Rutin)</option>
                  <option value={3}>3x+ Beli (Konfirmasi Kuat)</option>
                </select>
              </label>

              <label className="inline-flex flex-wrap items-center gap-2 max-w-full">
                <span>Tekanan Beli Min:</span>
                <select
                  value={draft.minBuyPressurePct}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, minBuyPressurePct: Number(e.target.value) }))
                  }
                  className="max-w-full min-w-0 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 font-mono text-slate-200"
                >
                  <option value={50}>50%</option>
                  <option value={55}>55%</option>
                  <option value={58}>58%</option>
                  <option value={65}>65%</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAndScan()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Settingan & Terapkan Filter'}</span>
            </button>
          </div>

          {saveNotice && (
            <p className="text-xs text-emerald-400">{saveNotice}</p>
          )}
        </div>
      )}

      {/* Results Area */}
      <div className="p-5 space-y-4">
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

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
          >
            {error}
          </div>
        )}

        {loading && visibleCandidates.length === 0 ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }).map((_, idx) => (
              <div
                key={idx}
                className="h-44 rounded-xl border border-slate-800 bg-[#090D16] p-4 animate-pulse"
              />
            ))}
          </div>
        ) : visibleCandidates.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#090D16] px-5 py-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-200">
              Belum ada koin baru yang lolos seluruh syarat anti-dump saat ini
            </p>
            <p className="text-xs text-slate-400 max-w-xl mx-auto leading-relaxed">
              Dari {scannedPoolsCount} pool terbaru yang diaudit on-chain, belum ada yang memenuhi seluruh ambang batas ketat Anda sekaligus. Anda bisa menunggu notifikasi otomatis di Telegram 24/7 atau memilih preset yang sedikit lebih longgar.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleApplyPreset(PRESETS[1].patch)}
                className="rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors"
              >
                Gunakan Preset Pemburu Early 3x–5x
              </button>
              {!showSettings && (
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                >
                  Buka Settingan Filter
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {visibleCandidates.map((coin) => {
              const isWatchAdded = addedWatchlist.has(coin.mint);
              const chainMeta = getPumpFunChainMeta(coin.chainId, coin.mint);
              const dexLabel = getChainDexLabel(coin.chainId, coin.mint);
              const explorerLabel = getChainExplorerLabel(coin.chainId, coin.mint);
              return (
                <article
                  key={`${coin.chainId || 'sol'}-${coin.mint}`}
                  className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3.5"
                >
                  {/* Top Row: Token Identity + Upside Score */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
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
                          <h3 className="font-display text-base font-bold text-slate-50 truncate">
                            {coin.symbol}
                          </h3>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
                          >
                            {chainMeta.shortLabel}
                          </span>
                          <span className="text-xs text-slate-400 truncate">{coin.name}</span>
                        </div>
                        <p className="font-mono text-xs text-slate-400 tabular-nums">
                          Usia {coin.pairAgeLabel} · {coin.dexId} · MCap{' '}
                          {formatCompactUsd(coin.marketCap)} · Liq{' '}
                          {formatCompactUsd(coin.liquidityUsd)}
                        </p>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums shrink-0">
                      <p className="text-xs font-semibold text-emerald-400">
                        Potensi {coin.potentialUpsideScore}/100
                      </p>
                      <p className="text-xs text-slate-300">
                        Skor Aman {coin.rugSafetyScore}/100
                      </p>
                    </div>
                  </div>

                  {/* Price & Target Profit Row */}
                  <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-2.5 font-mono text-xs tabular-nums">
                    <div>
                      <p className="text-[11px] font-sans text-slate-400">Harga Masuk</p>
                      <p className="font-semibold text-slate-100 mt-0.5">
                        {formatPrice(coin.priceUsd)}
                      </p>
                      <p
                        className={
                          coin.priceChange24h >= 0 ? 'text-[11px] text-emerald-400' : 'text-[11px] text-red-400'
                        }
                      >
                        {formatSignedPct(coin.priceChange24h)} (24j)
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-sans text-slate-400">
                        Target {coin.targetUpsideMultiplier}x
                      </p>
                      <p className="font-semibold text-emerald-400 mt-0.5">
                        {formatPrice(coin.targetUpsidePriceUsd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Beli {coin.buyPressurePct.toFixed(0)}%
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-sans text-slate-400">Akumulasi Whale</p>
                      <p className="font-semibold text-amber-300 mt-0.5">
                        +{formatCompactUsd(coin.totalWhaleNetBuyUsd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {coin.whaleBuyOrdersCount}x order beli
                      </p>
                    </div>
                  </div>

                  {/* Anti-Dump Verification Metadata & Expectancy EV */}
                  <div className="space-y-1.5 text-xs text-slate-300">
                    <p className="font-mono text-[11px] text-emerald-300 tabular-nums">
                      Audit Anti-Dump: {coin.mintAuthorityRenounced ? 'Mint Nonaktif ✓' : 'Mint Aktif'} ·{' '}
                      {coin.freezeAuthorityDisabled ? 'Freeze Nonaktif ✓' : 'Freeze Aktif'} · Top-10
                      Holder {coin.top10HoldersPct !== null ? `${coin.top10HoldersPct}%` : 'N/A'} ·{' '}
                      {coin.devDumpDetected ? 'Ada Dev Dump' : 'Bebas Dev Dump ✓'}
                    </p>
                    {(() => {
                      const ev =
                        coin.expectancy ??
                        evaluateCoinExpectancyProfile({
                          priceUsd: coin.priceUsd,
                          liquidityUsd: coin.liquidityUsd,
                          marketCap: coin.marketCap,
                          buyPressurePct: coin.buyPressurePct,
                          rugSafetyScore: coin.rugSafetyScore,
                          mintAuthorityRenounced: coin.mintAuthorityRenounced,
                          freezeAuthorityDisabled: coin.freezeAuthorityDisabled,
                          devDumpDetected: coin.devDumpDetected,
                          top10HoldersPct: coin.top10HoldersPct,
                          priceChange1h: coin.priceChange1h,
                          priceChange24h: coin.priceChange24h,
                          repeatWhaleCount: coin.earlyWhales.length,
                        });
                      return (
                        <p className="font-mono text-[11px] text-cyan-300 tabular-nums">
                          Expectancy E = ({(ev.pw * 100).toFixed(0)}% × +{ev.wPct}%) − ({(ev.pl * 100).toFixed(0)}% × {ev.lPct}%) − {ev.cPct}% ={' '}
                          <strong className={ev.expectedPct >= 10 ? 'text-emerald-400' : 'text-amber-300'}>
                            {ev.expectedPct >= 0 ? '+' : ''}{ev.expectedPct.toFixed(2)}%
                          </strong>{' '}
                          · TP1 +25% ({formatPrice(coin.target25PriceUsd ?? ev.target25PriceUsd)}) / TP2 +50% ({formatPrice(coin.target50PriceUsd ?? ev.target50PriceUsd)})
                        </p>
                      );
                    })()}
                  </div>

                  {/* Early-Entering Whale Wallets (Real Follow from Early Entry) */}
                  {coin.earlyWhales.length > 0 && (
                    <div className="border-t border-slate-800/80 pt-3 space-y-2">
                      <p className="text-xs font-medium text-slate-300">
                        Whale Masuk dari Awal (Klik Follow untuk Pantau Beli/Jual di Telegram):
                      </p>
                      <div className="space-y-2">
                        {coin.earlyWhales.slice(0, 2).map((wh) => {
                          const isFollowed = followedWhales.some(
                            (fw) => fw.walletAddress === wh.walletAddress
                          );
                          return (
                            <div
                              key={wh.walletAddress}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2 text-xs"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2 font-mono">
                                  <Wallet className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                  <span className="font-semibold text-slate-100">
                                    {shortenAddress(wh.walletAddress, 5)}
                                  </span>
                                  <span className="text-slate-600" aria-hidden="true">·</span>
                                  <span className="font-sans text-emerald-400 font-medium">
                                    {wh.trackRecordLabel}
                                  </span>
                                  {typeof wh.winRatePct === 'number' && (
                                    <>
                                      <span className="text-slate-600" aria-hidden="true">·</span>
                                      <span
                                        className={`font-semibold tabular-nums ${
                                          wh.winRatePct >= (config.minWhaleWinRatePct ?? 70)
                                            ? 'text-emerald-300'
                                            : 'text-amber-300'
                                        }`}
                                      >
                                        WR {wh.winRatePct}%
                                      </span>
                                    </>
                                  )}
                                </div>
                                <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                                  Net +{formatCompactUsd(wh.netBuyUsd)} ({wh.buyCount}x beli) · Porto{' '}
                                  {formatCompactUsd(wh.portfolioValueUsd)}
                                </p>
                              </div>

                              <button
                                type="button"
                                disabled={isFollowed || followingAddr === wh.walletAddress}
                                onClick={() =>
                                  handleFollowEarlyWhale(wh.walletAddress, coin.symbol, coin.chainId)
                                }
                                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors shrink-0 ${
                                  isFollowed
                                    ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                    : 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/30'
                                }`}
                              >
                                {isFollowed ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Diikuti (Tele)</span>
                                  </>
                                ) : (
                                  <>
                                    <UserPlus className="h-3.5 w-3.5" />
                                    <span>
                                      {followingAddr === wh.walletAddress
                                        ? 'Mengaktifkan...'
                                        : 'Follow Whale'}
                                    </span>
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Coin Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenFullChart({
                            mint: coin.mint,
                            pairAddress: coin.pairAddress,
                            symbol: coin.symbol,
                            name: coin.name,
                            priceUsd: coin.priceUsd,
                            url: coin.url,
                            chainId: coin.chainId,
                            target2xPriceUsd: coin.targetUpsidePriceUsd,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors"
                      >
                        <BarChart2 className="h-3.5 w-3.5" />
                        <span>Chart &amp; Target</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onAddWatchlist(coin.mint);
                          setAddedWatchlist((prev) => new Set(prev).add(coin.mint));
                        }}
                        className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap"
                      >
                        {isWatchAdded ? 'Di Watchlist ✓' : '+ Watchlist'}
                      </button>

                      {onDismissCoin && (
                        <button
                          type="button"
                          onClick={() =>
                            onDismissCoin({
                              mint: coin.mint,
                              symbol: coin.symbol,
                              name: coin.name,
                              reason: 'Dihapus dari Radar Early Entry Whale',
                            })
                          }
                          title={`Jangan munculkan ${coin.symbol} lagi sebagai saran entry`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/60 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:border-amber-500/40 hover:text-amber-200 transition-colors whitespace-nowrap"
                        >
                          <EyeOff className="h-3.5 w-3.5 shrink-0" />
                          <span>Jangan Munculkan</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-400">
                      <a
                        href={buildChainExplorerAccountUrl(coin.mint, coin.chainId, coin.url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 hover:text-slate-100"
                      >
                        <span>{explorerLabel}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <a
                        href={buildPumpFunTradeUrl(coin.mint, coin.chainId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-300 hover:bg-emerald-500/25"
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
            })}
          </div>
        )}

        {updatedAt && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
            <span>Audit on-chain real-time multi-chain: Keamanan Pool + Konsentrasi Holder + Pool Trades RPC/DexScreener</span>
            <span className="font-mono tabular-nums">
              Pembaruan: {new Date(updatedAt).toLocaleTimeString('id-ID')}
            </span>
          </div>
        )}
      </div>
    </section>
  );
};

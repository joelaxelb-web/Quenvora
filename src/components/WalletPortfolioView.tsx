import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Link2,
  LogOut,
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
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CoinRecentActivityItem,
  SavedWalletLoginRecord,
  WalletProviderType,
  WalletSession,
  WalletTxHistoryItem,
  WeeklyPnlBarPoint,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  buildPumpFunTradeUrl,
  deleteSavedWalletRecord,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getWalletEnvironmentDiagnostics,
  isValidEvmAddress,
  shortenAddress,
  updateSavedWalletLabel,
  type EvmWalletType,
} from '../utils/solanaWallet';
import { downloadCsvFile } from '../utils/csvExport';

interface WalletPortfolioViewProps {
  session: WalletSession;
  refreshing: boolean;
  refreshStatus?: {
    attempt: number;
    maxAttempts: number;
    phase: string;
  } | null;
  refreshError?: string | null;
  savedWallets?: SavedWalletLoginRecord[];
  onRefreshSavedWallets?: () => void;
  weeklyPnl: WeeklyPnlBarPoint[];
  walletTransactions: WalletTxHistoryItem[];
  coinActivities: CoinRecentActivityItem[];
  txLoading: boolean;
  txError: string | null;
  onRefreshWallet: () => void;
  onDismissRefreshError?: () => void;
  onRefreshTransactions: () => void;
  onDisconnect: () => void;
  onUpgradeAuth: (provider: 'phantom' | 'solflare' | 'bitget') => void;
  onUpgradeEvmAuth?: (provider: EvmWalletType) => void;
  onUpgradeOnChainAuth?: (provider: 'phantom' | 'solflare' | 'bitget') => void;
  onInspectMint: (mint: string) => void;
}

const PROVIDER_LABELS: Record<WalletProviderType, string> = {
  phantom: 'Phantom Wallet',
  solflare: 'Solflare Wallet',
  backpack: 'Backpack Wallet',
  bitget: 'Bitget Wallet',
  metamask: 'MetaMask (EVM)',
  rabby: 'Rabby Wallet (EVM)',
  okx: 'OKX Wallet (EVM)',
  coinbase: 'Coinbase Wallet (EVM)',
  trust: 'Trust Wallet (EVM)',
  evm: 'Web3 Wallet (EVM)',
  manual: 'Mode Pantau Alamat',
};

type PnlUnitMode = 'usd' | 'sol';

function formatSignedUsd(value: number): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value >= 0 ? '+' : '-'}$${formatted}`;
}

function formatSignedSol(value: number): string {
  const abs = Math.abs(value);
  return `${value >= 0 ? '+' : '-'}${abs.toFixed(4)} SOL`;
}

const PNL_CHART_MARGIN = { top: 8, right: 12, left: 4, bottom: 4 };
const PNL_AXIS_TICK = { fill: '#94a3b8', fontSize: 11 };
const PNL_X_AXIS_LINE = { stroke: '#1e293b' };
const PNL_TOOLTIP_CURSOR = { fill: 'rgba(148, 163, 184, 0.08)' };
const PNL_BAR_RADIUS: [number, number, number, number] = [4, 4, 0, 0];

const WeeklyPnlTooltipContent: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: WeeklyPnlBarPoint }>;
  pnlUnit: PnlUnitMode;
}> = ({ active, payload, pnlUnit }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const isProfit = point.realizedPnlUsd >= 0;
  return (
    <div className="rounded-lg border border-slate-700 bg-[#0F1623] px-3.5 py-2.5 shadow-xl text-xs space-y-1.5">
      <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1">
        <span className="font-semibold text-slate-100">
          Minggu {point.weekLabel}
        </span>
        <span
          className={`font-mono font-semibold tabular-nums ${
            isProfit ? 'text-emerald-400' : 'text-red-400'
          }`}
        >
          {pnlUnit === 'usd'
            ? formatSignedUsd(point.realizedPnlUsd)
            : formatSignedSol(point.realizedPnlSol)}
        </span>
      </div>
      <div className="space-y-0.5 font-mono text-[11px] tabular-nums text-slate-300">
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Net PNL USD:</span>
          <span>{formatSignedUsd(point.realizedPnlUsd)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Net PNL SOL:</span>
          <span>{formatSignedSol(point.realizedPnlSol)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Inflow / Outflow:</span>
          <span>
            +{point.inflowSol.toFixed(3)} / -{point.outflowSol.toFixed(3)} SOL
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Aktivitas &amp; Fee:</span>
          <span>
            {point.txCount} tx ({point.swapCount} swap) · {point.feesSol.toFixed(4)} SOL
          </span>
        </div>
      </div>
    </div>
  );
};

export const WalletPortfolioView: React.FC<WalletPortfolioViewProps> = ({
  session,
  refreshing,
  refreshStatus,
  refreshError,
  savedWallets = [],
  onRefreshSavedWallets,
  weeklyPnl,
  walletTransactions,
  coinActivities,
  txLoading,
  txError,
  onRefreshWallet,
  onDismissRefreshError,
  onRefreshTransactions,
  onDisconnect,
  onUpgradeAuth,
  onUpgradeEvmAuth,
  onUpgradeOnChainAuth,
  onInspectMint,
}) => {
  const [copied, setCopied] = useState(false);
  const [pnlUnit, setPnlUnit] = useState<PnlUnitMode>('usd');
  const [perfBasis, setPerfBasis] = useState<'change24h' | 'valueUsd'>('change24h');
  const [highlightedMint, setHighlightedMint] = useState<string | null>(null);
  const [showSavedWallets, setShowSavedWallets] = useState(false);
  const [editingAddr, setEditingAddr] = useState<string | null>(null);
  const [editingLabelVal, setEditingLabelVal] = useState('');
  const [savingRegistryBusy, setSavingRegistryBusy] = useState<string | null>(null);
  const [savedWalletsRefreshing, setSavedWalletsRefreshing] = useState(false);
  const holdingRowRefs = React.useRef<Record<string, HTMLTableRowElement | null>>({});

  const isEvmWallet = Boolean(session.isEvm) || isValidEvmAddress(session.address);
  const chainMeta = getPumpFunChainMeta(session.walletChain, session.address);
  const nativeSymbol = session.nativeSymbol || (isEvmWallet ? chainMeta.nativeSymbol : 'SOL');
  const nativeBalance =
    typeof session.nativeBalance === 'number' ? session.nativeBalance : session.solBalance;
  const nativePriceUsd =
    typeof session.nativePriceUsd === 'number' ? session.nativePriceUsd : session.solPriceUsd;
  const nativeUsdValue =
    typeof session.nativeUsdValue === 'number' ? session.nativeUsdValue : session.solUsdValue;
  const explorerLabel = getChainExplorerLabel(session.walletChain, session.address);
  const accountExplorerUrl = buildChainExplorerAccountUrl(session.address, session.walletChain);

  const formatPnlYAxis = useCallback(
    (val: number) =>
      pnlUnit === 'usd'
        ? `${val >= 0 ? '' : '-'}$${
            Math.abs(val) >= 1000
              ? `${(Math.abs(val) / 1000).toFixed(1)}k`
              : Math.abs(val).toFixed(0)
          }`
        : `${val.toFixed(2)}`,
    [pnlUnit]
  );

  const renderWeeklyPnlTooltip = useCallback(
    (props: { active?: boolean; payload?: ReadonlyArray<{ payload?: WeeklyPnlBarPoint }> }) => (
      <WeeklyPnlTooltipContent
        active={props.active}
        payload={props.payload}
        pnlUnit={pnlUnit}
      />
    ),
    [pnlUnit]
  );

  const portfolioPerformance = useMemo(() => {
    const priced = session.tokens.filter((t) => t.priceUsd > 0);
    if (priced.length === 0) {
      return {
        pricedCount: 0,
        bestToken: null,
        worstToken: null,
        rankedTokens: [],
        totalHoldingsUsd: 0,
      };
    }

    const totalHoldingsUsd = priced.reduce((acc, t) => acc + t.valueUsd, 0);
    const rankedByPerf = [...priced].sort((a, b) =>
      perfBasis === 'change24h'
        ? b.change24h - a.change24h || b.valueUsd - a.valueUsd
        : b.valueUsd - a.valueUsd || b.change24h - a.change24h
    );

    const bestToken = rankedByPerf[0] ?? null;
    const worstToken = rankedByPerf.length > 1 ? rankedByPerf[rankedByPerf.length - 1] : null;

    return {
      pricedCount: priced.length,
      bestToken,
      worstToken,
      rankedTokens: rankedByPerf,
      totalHoldingsUsd,
    };
  }, [session.tokens, perfBasis]);

  const handleFocusTokenInTable = (mint: string) => {
    setHighlightedMint((prev) => (prev === mint ? null : mint));
    const el = holdingRowRefs.current[mint];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const pnlStats = useMemo(() => {
    const totalUsd = weeklyPnl.reduce((acc, w) => acc + w.realizedPnlUsd, 0);
    const totalSol = weeklyPnl.reduce((acc, w) => acc + w.realizedPnlSol, 0);
    const totalTx = weeklyPnl.reduce((acc, w) => acc + w.txCount, 0);
    const totalSwaps = weeklyPnl.reduce((acc, w) => acc + w.swapCount, 0);
    const totalFeesSol = weeklyPnl.reduce((acc, w) => acc + w.feesSol, 0);
    const bestWeek =
      weeklyPnl.length > 0
        ? weeklyPnl.reduce((best, cur) =>
            cur.realizedPnlUsd > best.realizedPnlUsd ? cur : best
          )
        : null;
    const positiveWeeks = weeklyPnl.filter((w) => w.realizedPnlUsd > 0).length;

    return {
      totalUsd,
      totalSol,
      totalTx,
      totalSwaps,
      totalFeesSol,
      bestWeek,
      positiveWeeks,
    };
  }, [weeklyPnl]);

  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(session.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in some environments
    }
  };

  // Export CSV: Combined Weekly PNL & Transaction History for trading bookkeeping
  const handleExportBookkeepingCsv = () => {
    if (weeklyPnl.length === 0 && walletTransactions.length === 0) return;

    const header = [
      'Kategori',
      'Periode_Atau_Tanggal',
      'Keterangan_Atau_Tipe',
      'Net_PNL_USD',
      'Net_PNL_SOL_Atau_Delta',
      'Inflow_SOL',
      'Outflow_SOL',
      'Biaya_Gas_SOL',
      'Jumlah_Tx_Atau_Status',
      'Signature_Atau_Wallet',
      'Explorer_URL',
    ];

    const rows: string[][] = [];
    const walletExplorerUrl = buildChainExplorerAccountUrl(session.address, session.walletChain);

    for (const w of weeklyPnl) {
      rows.push([
        'PNL_MINGGUAN',
        w.weekLabel,
        `Minggu ${w.weekKey} (${w.swapCount} swap)`,
        w.realizedPnlUsd.toFixed(2),
        w.realizedPnlSol.toFixed(6),
        w.inflowSol.toFixed(6),
        w.outflowSol.toFixed(6),
        w.feesSol.toFixed(6),
        `${w.txCount} tx`,
        session.address,
        walletExplorerUrl,
      ]);
    }

    for (const tx of walletTransactions) {
      const estUsd = tx.solDelta * (session.solPriceUsd || 0);
      rows.push([
        'RIWAYAT_TRANSAKSI',
        tx.timestamp,
        tx.txType,
        estUsd.toFixed(2),
        tx.solDelta.toFixed(6),
        tx.solDelta > 0 ? tx.solDelta.toFixed(6) : '0',
        tx.solDelta < 0 ? Math.abs(tx.solDelta).toFixed(6) : '0',
        tx.feeSol.toFixed(6),
        tx.status,
        tx.signature,
        tx.explorerUrl,
      ]);
    }

    downloadCsvFile(
      `quenvora-pembukuan-pnl-tx-${session.address.slice(0, 6)}.csv`,
      header,
      rows
    );
  };

  // Unduh Laporan: Dedicated walletTransactions CSV formatted cleanly for Excel analysis
  const handleDownloadTransactionsReport = () => {
    if (walletTransactions.length === 0) return;

    const header = [
      'Tanggal_ISO',
      'Waktu_Lokal',
      'Tipe_Transaksi',
      'Status',
      'Perubahan_SOL',
      'Estimasi_Nilai_USD',
      'Biaya_Gas_SOL',
      'Slot',
      'Signature',
      'Explorer_URL',
    ];

    const rows = walletTransactions.map((tx) => {
      const d = new Date(tx.timestamp);
      const estUsd = tx.solDelta * (session.solPriceUsd || 0);
      return [
        tx.timestamp,
        Number.isNaN(d.getTime()) ? '' : d.toLocaleString('id-ID'),
        tx.txType,
        tx.status,
        tx.solDelta.toFixed(6),
        estUsd.toFixed(2),
        tx.feeSol.toFixed(6),
        tx.slot,
        tx.signature,
        tx.explorerUrl,
      ];
    });

    downloadCsvFile(
      `quenvora-laporan-transaksi-${session.address.slice(0, 6)}.csv`,
      header,
      rows
    );
  };

  return (
    <div className="space-y-6">
      {/* Wallet Connection & Cryptographic Verification Card */}
      <div className="rounded-xl border border-white/[0.10] bg-[#10192B] p-4 sm:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                <Wallet className="h-3.5 w-3.5 text-emerald-400" />
                {PROVIDER_LABELS[session.provider] || session.provider.toUpperCase()}
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
              >
                {chainMeta.label}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              {session.onChainVerified ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Tanda Tangan On-Chain Terverifikasi
                </span>
              ) : session.verified ? (
                <span className="inline-flex items-center gap-1 font-medium text-cyan-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {session.authMethod === 'evm_typed_data_v4'
                    ? 'EIP-712 QuenvoraSignLogin Terverifikasi'
                    : isEvmWallet || session.authMethod === 'evm_personal_sign'
                    ? 'EVM personal_sign Terverifikasi'
                    : 'Tanda Tangan Ed25519 Terverifikasi'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-amber-400">
                  <Eye className="h-3.5 w-3.5" />
                  Read-Only (Belum Ditandatangani)
                </span>
              )}
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#2DE2B1]/90"
                title="Sesi wallet bersifat privat terisolasi dan tetap terhubung hingga Anda putuskan secara manual"
              >
                Sesi Privat · Putus Manual
              </span>
              {session.rpcEndpoint && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="font-mono text-slate-400">
                    RPC: {new URL(session.rpcEndpoint).hostname}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-sm sm:text-base font-semibold text-slate-50 break-all">
                {session.address}
              </p>
              <button
                type="button"
                onClick={handleCopyAddress}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-xs text-slate-300 hover:text-white transition-colors"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? 'Disalin' : 'Salin'}</span>
              </button>
              <a
                href={accountExplorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1 text-xs text-slate-300 hover:text-white transition-colors"
              >
                <span>{explorerLabel}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            {(session.onChainTxSignature || session.signature) && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500">
                <span>
                  {session.onChainVerified ? 'TX On-Chain:' : 'Bukti Signature:'}{' '}
                  {shortenAddress(session.onChainTxSignature || session.signature || '', 12)}
                </span>
                {session.verifiedAt && (
                  <span>· {new Date(session.verifiedAt).toLocaleTimeString('id-ID')}</span>
                )}
                {session.onChainTxSignature && (
                  <a
                    href={buildChainExplorerTxUrl(session.onChainTxSignature, 'solana')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                  >
                    <span>Lihat di Solscan</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!isEvmWallet && !session.onChainVerified && onUpgradeOnChainAuth && (
              <button
                type="button"
                onClick={() =>
                  onUpgradeOnChainAuth(
                    session.provider === 'phantom' ||
                      session.provider === 'solflare' ||
                      session.provider === 'bitget'
                      ? session.provider
                      : 'phantom'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Verifikasi On-Chain (Memo Tx)</span>
              </button>
            )}
            {!isEvmWallet && !session.verified && (
              <>
                <button
                  type="button"
                  onClick={() => onUpgradeAuth('phantom')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                >
                  Ed25519 Phantom
                </button>
                <button
                  type="button"
                  onClick={() => onUpgradeAuth('bitget')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                >
                  Ed25519 Bitget
                </button>
                <button
                  type="button"
                  onClick={() => onUpgradeAuth('solflare')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  Ed25519 Solflare
                </button>
              </>
            )}
            {isEvmWallet && !session.verified && onUpgradeEvmAuth && (
              <>
                <button
                  type="button"
                  onClick={() => onUpgradeEvmAuth('metamask')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                >
                  Sign MetaMask
                </button>
                <button
                  type="button"
                  onClick={() => onUpgradeEvmAuth('evm')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                >
                  Sign EVM (OKX / Phantom / Bitget)
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onRefreshWallet}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>
                {refreshing && refreshStatus
                  ? `Menyinkronkan (${refreshStatus.attempt}/${refreshStatus.maxAttempts})...`
                  : refreshing
                  ? 'Menyinkronkan...'
                  : 'Sinkronkan RPC'}
              </span>
            </button>
            <button
              type="button"
              onClick={onDisconnect}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Putuskan Wallet
            </button>
          </div>
        </div>

        {/* Visual Loading State & Timeout/Attempt Progress Bar */}
        {refreshing && (
          <div className="mt-4 rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-sky-200">
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />
                {refreshStatus?.phase || 'Menyinkronkan saldo & token SPL via Solana RPC...'}
              </span>
              <span className="font-mono text-[11px] text-sky-300 tabular-nums">
                Percobaan {refreshStatus?.attempt ?? 1}/{refreshStatus?.maxAttempts ?? 3} · Timeout 12d
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      ((refreshStatus?.attempt ?? 1) / (refreshStatus?.maxAttempts ?? 3)) * 100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* RPC / Wallet Verification Retry Alert Banner */}
        {refreshError && !refreshing && (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="space-y-0.5">
                <p className="font-semibold text-amber-200">
                  {/(phantom|solflare|bitget|ekstensi|tanda tangan|iframe)/i.test(refreshError)
                    ? 'Koneksi Wallet Ekstensi Terkendala'
                    : 'Sinkronisasi Wallet RPC Terkendala'}
                </p>
                <p className="leading-relaxed text-amber-100/90">{refreshError}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {getWalletEnvironmentDiagnostics().inIframe &&
                /(phantom|solflare|bitget|ekstensi|iframe)/i.test(refreshError) && (
                  <a
                    href={getWalletEnvironmentDiagnostics().currentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap"
                  >
                    <span>Buka di Tab Baru</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              <button
                type="button"
                onClick={onRefreshWallet}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-70 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'Menyegarkan...' : 'Coba Lagi'}</span>
              </button>
              {onDismissRefreshError && (
                <button
                  type="button"
                  onClick={onDismissRefreshError}
                  aria-label="Tutup peringatan RPC"
                  className="rounded-lg border border-amber-400/30 p-1.5 text-amber-200 hover:bg-amber-500/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Balance KPI Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5">
          <p className="text-xs text-slate-400">Estimasi Nilai Portofolio</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-50 tabular-nums">
            ${session.totalUsdValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isEvmWallet
              ? `${nativeSymbol} (${chainMeta.label}) + aset terdeteksi`
              : 'SOL + seluruh SPL Token terharga'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5">
          <p className="text-xs text-slate-400">
            Saldo Native {nativeSymbol} ({chainMeta.shortLabel})
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-50 tabular-nums">
            {nativeBalance.toFixed(4)} {nativeSymbol}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
            Nilai: ${nativeUsdValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({formatPrice(nativePriceUsd)}/{nativeSymbol})
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5">
          <p className="text-xs text-slate-400">
            Kepemilikan Token {isEvmWallet ? 'Multi-Chain (EVM)' : 'SPL'}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-50 tabular-nums">
            {session.tokens.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isEvmWallet
              ? `Jaringan utama: ${chainMeta.label} · Lintas chain aktif`
              : 'SPL Token & Token-2022 aktif'}
          </p>
        </div>
      </div>

      {/* Interactive Best & Worst Portfolio Coin Performance Spotlight */}
      <section
        aria-label="Sorotan Performa Koin Terbaik dan Terburuk Portofolio"
        className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 border-b border-slate-800 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Sorotan Performa Portofolio · Koin Terbaik &amp; Terburuk
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Klik salah satu kartu atau batang perbandingan untuk menyorot posisi koin langsung pada tabel portofolio
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setPerfBasis('change24h')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                perfBasis === 'change24h'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Perubahan 24j (%)
            </button>
            <button
              type="button"
              onClick={() => setPerfBasis('valueUsd')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                perfBasis === 'valueUsd'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Nilai Posisi ($)
            </button>
          </div>
        </div>

        {portfolioPerformance.pricedCount === 0 ? (
          <p className="text-xs text-slate-400">
            Belum ada token SPL dengan harga pasar aktif di portofolio ini untuk dibandingkan performanya.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Best Performer Card */}
              {portfolioPerformance.bestToken && (() => {
                const best = portfolioPerformance.bestToken;
                const isSelected = highlightedMint === best.mint;
                const weightPct =
                  portfolioPerformance.totalHoldingsUsd > 0
                    ? (best.valueUsd / portfolioPerformance.totalHoldingsUsd) * 100
                    : 0;
                return (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleFocusTokenInTable(best.mint)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleFocusTokenInTable(best.mint);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border p-4 transition-colors space-y-3 ${
                      isSelected
                        ? 'border-emerald-400 bg-emerald-500/10'
                        : 'border-emerald-500/30 bg-[#090D16] hover:border-emerald-400/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-emerald-400">
                            Performa Terbaik ({perfBasis === 'change24h' ? 'Return 24j' : 'Posisi Terbesar'})
                          </p>
                          <p className="font-display text-base font-bold text-slate-100 truncate">
                            {best.symbol}{' '}
                            <span className="font-normal text-xs text-slate-400">· {best.name}</span>
                          </p>
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p
                          className={`text-base font-bold ${
                            best.change24h >= 0 ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                        >
                          {formatSignedPct(best.change24h)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          ${best.valueUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                        <span>Harga {formatPrice(best.priceUsd)}</span>
                        <span>Porsi {weightPct.toFixed(1)}% dari token SPL</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{
                            width: `${Math.max(12, Math.min(100, perfBasis === 'change24h' ? 50 + best.change24h : weightPct))}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                      <span className="text-slate-400">
                        {isSelected ? 'Sedang disorot di tabel ✓' : 'Klik untuk sorot di tabel'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const bestChain = best.chainId || session.walletChain;
                          const bestDex = getChainDexLabel(bestChain, best.mint);
                          return (
                            <>
                              <a
                                href={buildChainDexTradeUrl({ action: 'buy', mint: best.mint, chainId: bestChain })}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Buka ${bestDex} untuk beli ${best.symbol}`}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 font-medium text-emerald-300 hover:bg-emerald-500/25"
                              >
                                <span>Beli {bestDex === 'Jupiter' ? 'Jup' : 'Pump'}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildChainDexTradeUrl({ action: 'sell', mint: best.mint, chainId: bestChain })}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Buka ${bestDex} untuk jual ${best.symbol}`}
                                className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-1 font-medium text-red-300 hover:bg-red-500/25"
                              >
                                <span>Jual {bestDex === 'Jupiter' ? 'Jup' : 'Pump'}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildPumpFunTradeUrl(best.mint, bestChain)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title="Trade token ini langsung di Pump.fun"
                                className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-medium text-cyan-200 hover:bg-cyan-500/20"
                              >
                                <span>Pump.fun</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectMint(best.mint);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Analisa</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Worst Performer Card */}
              {portfolioPerformance.worstToken ? (() => {
                const worst = portfolioPerformance.worstToken;
                const isSelected = highlightedMint === worst.mint;
                const weightPct =
                  portfolioPerformance.totalHoldingsUsd > 0
                    ? (worst.valueUsd / portfolioPerformance.totalHoldingsUsd) * 100
                    : 0;
                return (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleFocusTokenInTable(worst.mint)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleFocusTokenInTable(worst.mint);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border p-4 transition-colors space-y-3 ${
                      isSelected
                        ? 'border-red-400 bg-red-500/10'
                        : 'border-red-500/30 bg-[#090D16] hover:border-red-400/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TrendingDown className="h-4 w-4 text-red-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-red-400">
                            Performa Terburuk ({perfBasis === 'change24h' ? 'Drawdown 24j' : 'Posisi Terkecil'})
                          </p>
                          <p className="font-display text-base font-bold text-slate-100 truncate">
                            {worst.symbol}{' '}
                            <span className="font-normal text-xs text-slate-400">· {worst.name}</span>
                          </p>
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p
                          className={`text-base font-bold ${
                            worst.change24h >= 0 ? 'text-amber-300' : 'text-red-400'
                          }`}
                        >
                          {formatSignedPct(worst.change24h)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          ${worst.valueUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                        <span>Harga {formatPrice(worst.priceUsd)}</span>
                        <span>Porsi {weightPct.toFixed(1)}% dari token SPL</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-red-500 transition-all"
                          style={{
                            width: `${Math.max(10, Math.min(100, perfBasis === 'change24h' ? Math.abs(worst.change24h) * 2.5 : weightPct))}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                      <span className="text-slate-400">
                        {isSelected ? 'Sedang disorot di tabel ✓' : 'Klik untuk sorot di tabel'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const worstChain = worst.chainId || session.walletChain;
                          const worstDex = getChainDexLabel(worstChain, worst.mint);
                          return (
                            <>
                              <a
                                href={buildChainDexTradeUrl({ action: 'buy', mint: worst.mint, chainId: worstChain })}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Buka ${worstDex} untuk beli ${worst.symbol}`}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 font-medium text-emerald-300 hover:bg-emerald-500/25"
                              >
                                <span>Beli {worstDex === 'Jupiter' ? 'Jup' : 'Pump'}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildChainDexTradeUrl({ action: 'sell', mint: worst.mint, chainId: worstChain })}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Buka ${worstDex} untuk jual ${worst.symbol}`}
                                className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-1 font-medium text-red-300 hover:bg-red-500/25"
                              >
                                <span>Jual {worstDex === 'Jupiter' ? 'Jup' : 'Pump'}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildPumpFunTradeUrl(worst.mint, worstChain)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title="Trade token ini langsung di Pump.fun"
                                className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-medium text-cyan-200 hover:bg-cyan-500/20"
                              >
                                <span>Pump.fun</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectMint(worst.mint);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:border-red-500/50 hover:text-red-300"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Evaluasi</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })() : (
                <div className="flex items-center justify-center rounded-lg border border-slate-800 bg-[#090D16] p-4 text-xs text-slate-400">
                  Hanya terdapat 1 token SPL aktif dengan harga pasar saat ini.
                </div>
              )}
            </div>

            {/* Interactive Relative Performance Spectrum Bar */}
            {portfolioPerformance.rankedTokens.length > 1 && (
              <div className="rounded-lg border border-slate-800/80 bg-[#090D16] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Spektrum Performa Semua Token Portofolio (Terbaik &rarr; Terburuk)</span>
                  {highlightedMint && (
                    <button
                      type="button"
                      onClick={() => setHighlightedMint(null)}
                      className="text-sky-400 hover:text-sky-300"
                    >
                      Reset Sorotan
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {portfolioPerformance.rankedTokens.slice(0, 6).map((tok, idx) => {
                    const isActive = highlightedMint === tok.mint;
                    const isBest = idx === 0;
                    const isWorst = idx === portfolioPerformance.rankedTokens.length - 1;
                    return (
                      <button
                        key={`${tok.chainId || 'chain'}-${tok.mint.toLowerCase()}-${idx}`}
                        type="button"
                        onClick={() => handleFocusTokenInTable(tok.mint)}
                        className={`rounded-md border px-2.5 py-2 text-left transition-colors ${
                          isActive
                            ? 'border-sky-400 bg-sky-500/15'
                            : isBest
                            ? 'border-emerald-500/40 bg-emerald-500/5 hover:border-emerald-400'
                            : isWorst
                            ? 'border-red-500/40 bg-red-500/5 hover:border-red-400'
                            : 'border-slate-800 bg-[#0F1623] hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-xs font-mono tabular-nums">
                          <span className="font-semibold text-slate-100 truncate">{tok.symbol}</span>
                          <span className={tok.change24h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                            {formatSignedPct(tok.change24h)}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                          ${tok.valueUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Weekly Historical PNL Bar Chart (Recharts) */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-emerald-400" />
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Grafik PNL Mingguan (Riwayat Transaksi On-Chain)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Net arus masuk vs keluar SOL &amp; swap historis dari transaksi Solana terverifikasi per minggu
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
              <button
                type="button"
                onClick={() => setPnlUnit('usd')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  pnlUnit === 'usd' ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                USD ($)
              </button>
              <button
                type="button"
                onClick={() => setPnlUnit('sol')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  pnlUnit === 'sol' ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                SOL
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportBookkeepingCsv}
              disabled={weeklyPnl.length === 0 && walletTransactions.length === 0}
              title="Ekspor gabungan PNL mingguan & riwayat transaksi ke CSV untuk pembukuan"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTransactionsReport}
              disabled={walletTransactions.length === 0}
              title="Unduh laporan detail walletTransactions siap analisa di Excel"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Unduh Laporan ({walletTransactions.length})</span>
            </button>

            <button
              type="button"
              onClick={onRefreshTransactions}
              disabled={txLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${txLoading ? 'animate-spin' : ''}`} />
              <span>Hitung Ulang PNL</span>
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-4 py-3">
            <p className="text-[11px] text-slate-400">Total Net PNL Periode</p>
            <div className="mt-1 flex items-center gap-1.5">
              {pnlStats.totalUsd >= 0 ? (
                <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <TrendingDown className="h-4 w-4 text-red-400 shrink-0" />
              )}
              <span
                className={`font-mono text-lg font-bold tabular-nums ${
                  pnlStats.totalUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {pnlUnit === 'usd'
                  ? formatSignedUsd(pnlStats.totalUsd)
                  : formatSignedSol(pnlStats.totalSol)}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              {pnlUnit === 'usd'
                ? formatSignedSol(pnlStats.totalSol)
                : formatSignedUsd(pnlStats.totalUsd)}{' '}
              · {pnlStats.positiveWeeks}/{weeklyPnl.length} minggu profit
            </p>
          </div>

          <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-4 py-3">
            <p className="text-[11px] text-slate-400">Minggu Terbaik</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-100 tabular-nums">
              {pnlStats.bestWeek
                ? pnlUnit === 'usd'
                  ? formatSignedUsd(pnlStats.bestWeek.realizedPnlUsd)
                  : formatSignedSol(pnlStats.bestWeek.realizedPnlSol)
                : '—'}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              {pnlStats.bestWeek
                ? `Minggu ${pnlStats.bestWeek.weekLabel} (${pnlStats.bestWeek.txCount} tx)`
                : 'Menunggu data historis'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-4 py-3">
            <p className="text-[11px] text-slate-400">Aktivitas &amp; Biaya Gas Jaringan</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-100 tabular-nums">
              {pnlStats.totalSwaps} Swap / {pnlStats.totalTx} Tx
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              Total Fee: {pnlStats.totalFeesSol.toFixed(5)} SOL
            </p>
          </div>
        </div>

        {txError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200"
          >
            <span>{txError}</span>
            <button
              type="button"
              onClick={onRefreshTransactions}
              className="rounded border border-red-400/40 px-2.5 py-1 font-medium text-red-100 hover:bg-red-500/20"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* Chart Area */}
        {txLoading && weeklyPnl.length === 0 ? (
          <div className="h-[260px] w-full rounded-lg border border-slate-800/80 bg-[#090D16] p-4 flex items-end gap-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex-1 rounded-t bg-slate-800/50 animate-pulse"
                style={{ height: `${35 + ((idx * 19) % 55)}%` }}
              />
            ))}
          </div>
        ) : weeklyPnl.length === 0 ? (
          <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-5 py-12 text-center text-xs text-slate-400">
            Belum ada transaksi swap/transfer historis pada riwayat transaksi wallet ini untuk membentuk grafik PNL mingguan.
          </div>
        ) : (
          <div className="h-[270px] w-full rounded-lg border border-slate-800/80 bg-[#090D16] pt-4 pr-3 pb-2 pl-1">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
              <BarChart data={weeklyPnl} margin={PNL_CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="weekLabel"
                  stroke="#94a3b8"
                  tick={PNL_AXIS_TICK}
                  axisLine={PNL_X_AXIS_LINE}
                  tickLine={false}
                />
                <YAxis
                  stroke="#94a3b8"
                  tick={PNL_AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  width={62}
                  tickFormatter={formatPnlYAxis}
                />
                <ReferenceLine y={0} stroke="#475569" strokeWidth={1} />
                <Tooltip cursor={PNL_TOOLTIP_CURSOR} content={renderWeeklyPnlTooltip} />
                <Bar
                  dataKey={pnlUnit === 'usd' ? 'realizedPnlUsd' : 'realizedPnlSol'}
                  radius={PNL_BAR_RADIUS}
                  maxBarSize={48}
                  isAnimationActive={false}
                >
                  {weeklyPnl.map((entry) => {
                    const val =
                      pnlUnit === 'usd' ? entry.realizedPnlUsd : entry.realizedPnlSol;
                    return (
                      <Cell
                        key={entry.weekKey}
                        fill={val >= 0 ? '#10b981' : '#ef4444'}
                        fillOpacity={0.9}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* SPL Token Holdings Table */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Aset Altcoin &amp; Token {isEvmWallet ? 'Multi-Chain' : 'SPL'} di Wallet
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Koin Solana langsung diarahkan ke Jupiter, sedangkan token lintas-chain (Elysium, ETH, BNB, Base) langsung ke Pump.fun
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                <th className="py-2.5 pl-5 pr-2">Token</th>
                <th className="px-2 py-2.5 text-right">Saldo</th>
                <th className="px-2 py-2.5 text-right">Harga USD</th>
                <th className="px-2 py-2.5 text-right">Nilai USD</th>
                <th className="px-2 py-2.5 text-right">Perubahan 24j</th>
                <th className="px-2 py-2.5 text-right">Likuiditas Pool</th>
                <th className="py-2.5 pl-2 pr-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {session.tokens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-400">
                    Tidak ditemukan token SPL bersaldo aktif pada alamat wallet ini.
                  </td>
                </tr>
              ) : (
                session.tokens.map((token, idx) => {
                  const isHighlighted = highlightedMint === token.mint;
                  const isBestPerformer = portfolioPerformance.bestToken?.mint === token.mint;
                  const isWorstPerformer = portfolioPerformance.worstToken?.mint === token.mint;
                  return (
                  <tr
                    key={`${token.chainId || 'chain'}-${token.mint.toLowerCase()}-${idx}`}
                    ref={(el) => {
                      holdingRowRefs.current[token.mint] = el;
                    }}
                    className={`h-11 transition-colors ${
                      isHighlighted
                        ? isWorstPerformer
                          ? 'bg-red-500/15 ring-1 ring-inset ring-red-400/50'
                          : 'bg-emerald-500/15 ring-1 ring-inset ring-emerald-400/50'
                        : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2 pl-5 pr-2">
                      <div className="flex items-center gap-2.5">
                        {token.logoUri ? (
                          <img
                            src={token.logoUri}
                            alt={token.symbol}
                            referrerPolicy="no-referrer"
                            className="h-6 w-6 shrink-0 rounded-full bg-slate-800 object-cover"
                          />
                        ) : (
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-[10px] font-semibold text-slate-300">
                            {token.symbol.slice(0, 2)}
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-slate-100">
                            {token.symbol}
                            {isBestPerformer && (
                              <span className="ml-2 font-mono text-[10px] font-semibold text-emerald-400">
                                Terbaik
                              </span>
                            )}
                            {isWorstPerformer && (
                              <span className="ml-2 font-mono text-[10px] font-semibold text-red-400">
                                Terburuk
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {shortenAddress(token.mint, 4)}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-2 py-2 text-right font-mono text-slate-200 tabular-nums">
                      {token.amount.toLocaleString('en-US', {
                        maximumFractionDigits: token.amount >= 100 ? 2 : 4,
                      })}
                    </td>

                    <td className="px-2 py-2 text-right font-mono text-slate-300 tabular-nums">
                      {token.priceUsd > 0 ? formatPrice(token.priceUsd) : '—'}
                    </td>

                    <td className="px-2 py-2 text-right font-mono font-medium text-slate-100 tabular-nums">
                      {token.valueUsd > 0
                        ? `$${token.valueUsd.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}`
                        : '—'}
                    </td>

                    <td
                      className={`px-2 py-2 text-right font-mono tabular-nums ${
                        token.change24h >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {token.priceUsd > 0 ? formatSignedPct(token.change24h) : '—'}
                    </td>

                    <td className="px-2 py-2 text-right font-mono text-slate-400 tabular-nums">
                      {token.liquidityUsd > 0 ? formatCompactUsd(token.liquidityUsd) : '—'}
                    </td>

                    <td className="py-2 pl-2 pr-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {(() => {
                          const tokenChain = token.chainId || session.walletChain;
                          const tokenDex = getChainDexLabel(tokenChain, token.mint);
                          return (
                            <>
                              <a
                                href={buildChainDexTradeUrl({ action: 'buy', mint: token.mint, chainId: tokenChain })}
                                target="_blank"
                                rel="noreferrer"
                                title={`Beli ${token.symbol} langsung di ${tokenDex}`}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                              >
                                <span>Beli</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildChainDexTradeUrl({ action: 'sell', mint: token.mint, chainId: tokenChain })}
                                target="_blank"
                                rel="noreferrer"
                                title={`Jual ${token.symbol} langsung di ${tokenDex}`}
                                className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20 transition-colors whitespace-nowrap"
                              >
                                <span>Jual</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildPumpFunTradeUrl(token.mint, tokenChain)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Trade ${token.symbol} langsung di Pump.fun`}
                                className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                              >
                                <span>Pump</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => onInspectMint(token.mint)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors whitespace-nowrap"
                        >
                          <Sparkles className="h-3 w-3" />
                          Analisa
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Portfolio & Watchlist Coin Recent Activities (Including Drops & Consolidation) */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4">
        <div className="border-b border-slate-800 pb-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Aktivitas Terbaru Koin Portofolio &amp; Watchlist ({coinActivities.length})
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Menampilkan aktivitas pool terbaru untuk koin yang ada di portofolio atau watchlist Anda, termasuk saat koreksi atau konsolidasi
          </p>
        </div>

        {coinActivities.length === 0 ? (
          <p className="text-xs text-slate-400">
            Belum ada koin portofolio/watchlist berlikuiditas DEX aktif yang terindeks saat ini.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {coinActivities.map((act, idx) => (
              <div
                key={`${act.chainId || 'chain'}-${act.mint.toLowerCase()}-${idx}`}
                className="flex flex-col justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] p-3.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-100">{act.symbol}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-[10px] font-semibold text-sky-400">
                        {act.source === 'both'
                          ? 'PORTOFOLIO + WATCHLIST'
                          : act.source === 'portfolio'
                          ? 'PORTOFOLIO'
                          : 'WATCHLIST'}
                      </span>
                    </div>
                    <p className="font-mono text-slate-200 tabular-nums mt-0.5">
                      {formatPrice(act.priceUsd)}{' '}
                      <span className={act.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                        ({formatSignedPct(act.priceChange5m)} 5m)
                      </span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectMint(act.mint)}
                    className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 shrink-0"
                  >
                    Analisa
                  </button>
                </div>
                <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {act.activitySummary}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible Saved Wallets Registry Management */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Wallet Privat di Perangkat Ini ({savedWallets.length})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Hanya terlihat oleh Anda di perangkat ini · Tetap terhubung sampai Anda putuskan secara manual
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onRefreshSavedWallets && (
              <button
                type="button"
                disabled={savedWalletsRefreshing}
                onClick={() => {
                  setSavedWalletsRefreshing(true);
                  onRefreshSavedWallets();
                  window.setTimeout(() => setSavedWalletsRefreshing(false), 650);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-70"
              >
                <RefreshCw className={`h-3 w-3 ${savedWalletsRefreshing ? 'animate-spin' : ''}`} />
                <span>{savedWalletsRefreshing ? 'Menyegarkan...' : 'Segarkan'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSavedWallets((prev) => !prev)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {showSavedWallets ? 'Sembunyikan Daftar' : 'Kelola Wallet Tersimpan'}
            </button>
          </div>
        </div>

        {showSavedWallets && (
          <div className="space-y-2 border-t border-slate-800 pt-3">
            {savedWallets.length === 0 ? (
              <p className="text-xs text-slate-400">Belum ada catatan wallet tersimpan lainnya.</p>
            ) : (
              savedWallets.map((rec) => {
                const isCurrent = rec.address === session.address;
                const isEditing = editingAddr === rec.address;
                return (
                  <div
                    key={rec.address}
                    className={`flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                      isCurrent
                        ? 'border-emerald-500/40 bg-emerald-500/5'
                        : 'border-slate-800 bg-[#090D16]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingLabelVal}
                              onChange={(e) => setEditingLabelVal(e.target.value)}
                              placeholder="Nama wallet..."
                              className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 text-xs text-slate-100"
                            />
                            <button
                              type="button"
                              disabled={savingRegistryBusy === rec.address}
                              onClick={async () => {
                                setSavingRegistryBusy(rec.address);
                                try {
                                  await updateSavedWalletLabel(rec.address, editingLabelVal.trim());
                                  onRefreshSavedWallets?.();
                                  setEditingAddr(null);
                                } finally {
                                  setSavingRegistryBusy(null);
                                }
                              }}
                              className="rounded bg-emerald-500 p-1 text-slate-950"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingAddr(null)}
                              className="rounded border border-slate-700 p-1 text-slate-400"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="font-semibold text-slate-100">
                              {rec.label || `Wallet ${rec.provider.toUpperCase()}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAddr(rec.address);
                                setEditingLabelVal(rec.label ?? '');
                              }}
                              className="text-slate-500 hover:text-slate-200"
                              aria-label={`Ubah label ${rec.address}`}
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                        {isCurrent && (
                          <span className="font-mono text-[10px] font-semibold text-emerald-400">
                            (Aktif)
                          </span>
                        )}
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            getPumpFunChainMeta(rec.walletChain, rec.address).badgeClass
                          }`}
                        >
                          {getPumpFunChainMeta(rec.walletChain, rec.address).shortLabel}
                        </span>
                        {rec.onChainVerified ? (
                          <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            On-Chain Verified
                          </span>
                        ) : (
                          <span className="rounded border border-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                            {rec.authMethod === 'ed25519_sig'
                              ? 'Ed25519'
                              : rec.authMethod === 'evm_typed_data_v4'
                              ? 'EIP-712'
                              : rec.authMethod === 'evm_personal_sign'
                              ? 'EVM Signed'
                              : 'Read-Only'}
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-slate-300 break-all">{rec.address}</p>
                      <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                        Login {rec.loginCount}x · Terakhir {new Date(rec.lastLoginAt).toLocaleString('id-ID')}
                      </p>
                    </div>
                    {!isCurrent && (
                      <button
                        type="button"
                        disabled={savingRegistryBusy === rec.address}
                        onClick={async () => {
                          setSavingRegistryBusy(rec.address);
                          try {
                            await deleteSavedWalletRecord(rec.address);
                            onRefreshSavedWallets?.();
                          } finally {
                            setSavingRegistryBusy(null);
                          }
                        }}
                        aria-label={`Hapus wallet tersimpan ${rec.address}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/20 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};

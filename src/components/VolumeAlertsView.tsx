import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BellOff,
  CheckCheck,
  Download,
  ExternalLink,
  EyeOff,
  Flame,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AlertRuleConfig,
  CustomPriceAlertTarget,
  DismissedEntryCoin,
  NotificationFrequencyMode,
  TelegramDetectedChat,
  TelegramStatusResponse,
  VolumeAlertEvent,
  WalletTxHistoryItem,
} from '../types/solana';
import {
  buildChainExplorerAccountUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';
import { downloadCsvFile } from '../utils/csvExport';

interface VolumeAlertsViewProps {
  config: AlertRuleConfig;
  alerts: VolumeAlertEvent[];
  walletAddress?: string;
  walletTransactions: WalletTxHistoryItem[];
  txLoading: boolean;
  txError: string | null;
  browserPermission: NotificationPermission | 'unsupported';
  customPriceAlerts: Record<string, CustomPriceAlertTarget>;
  telegramStatus: TelegramStatusResponse | null;
  telegramLoading: boolean;
  onUpdateConfig: (next: AlertRuleConfig) => void;
  onRequestBrowserPermission: () => Promise<void>;
  onMarkAllRead: () => void;
  onClearAlerts: () => void;
  onTriggerTestAlert: () => void;
  onInspectMint: (mint: string) => void;
  onRefreshTransactions: () => void;
  onSaveTelegramSettings: (payload: {
    chatId: string;
    enabled: boolean;
    notifyVolumeSpike: boolean;
    notifyPriceTarget: boolean;
    notifyWhaleRepeat: boolean;
    notifyFollowedWhales: boolean;
    notifyWatchlistPortfolio: boolean;
    notifySwingFibOversold?: boolean;
  }) => Promise<void>;
  onDetectTelegramChats: () => Promise<TelegramDetectedChat[]>;
  onTestTelegramPush: (chatId: string) => Promise<void>;
  onRefreshTelegramStatus: () => Promise<void>;
  onRemovePriceAlert: (mint: string) => void;
  onInspectSwing?: (symbol: string) => void;
  dismissedEntryCoins?: DismissedEntryCoin[];
  onRestoreDismissedCoin?: (mint: string) => void;
  onClearDismissedCoins?: () => void;
}

type HistoryTab = 'alerts' | 'transactions' | 'telegram';
type AlertModeFilter = 'all' | 'daily' | 'swing';
type CsvExportScope = 'all' | 'alerts' | 'transactions';

export const VolumeAlertsView: React.FC<VolumeAlertsViewProps> = ({
  config,
  alerts,
  walletAddress,
  walletTransactions,
  txLoading,
  txError,
  browserPermission,
  customPriceAlerts,
  telegramStatus,
  telegramLoading,
  onUpdateConfig,
  onRequestBrowserPermission,
  onMarkAllRead,
  onClearAlerts,
  onTriggerTestAlert,
  onInspectMint,
  onRefreshTransactions,
  onSaveTelegramSettings,
  onDetectTelegramChats,
  onTestTelegramPush,
  onRefreshTelegramStatus,
  onRemovePriceAlert,
  onInspectSwing,
  dismissedEntryCoins = [],
  onRestoreDismissedCoin,
  onClearDismissedCoins,
}) => {
  const [historyTab, setHistoryTab] = useState<HistoryTab>('alerts');
  const [alertModeFilter, setAlertModeFilter] = useState<AlertModeFilter>('all');
  const [exportScope, setExportScope] = useState<CsvExportScope>('all');

  const [tgChatId, setTgChatId] = useState<string>(telegramStatus?.subscription.chatId ?? '');
  const [tgEnabled, setTgEnabled] = useState<boolean>(telegramStatus?.subscription.enabled ?? false);
  const [tgVolSpike, setTgVolSpike] = useState<boolean>(
    telegramStatus?.subscription.notifyVolumeSpike ?? true
  );
  const [tgPriceTarget, setTgPriceTarget] = useState<boolean>(
    telegramStatus?.subscription.notifyPriceTarget ?? true
  );
  const [tgWhaleRepeat, setTgWhaleRepeat] = useState<boolean>(
    telegramStatus?.subscription.notifyWhaleRepeat ?? true
  );
  const [tgFollowedWhales, setTgFollowedWhales] = useState<boolean>(
    telegramStatus?.subscription.notifyFollowedWhales ?? true
  );
  const [tgWatchlistPortfolio, setTgWatchlistPortfolio] = useState<boolean>(
    telegramStatus?.subscription.notifyWatchlistPortfolio ?? true
  );
  const [tgSwingFibOversold, setTgSwingFibOversold] = useState<boolean>(
    telegramStatus?.subscription.notifySwingFibOversold ?? false
  );
  const [tgSaving, setTgSaving] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [tgDetecting, setTgDetecting] = useState(false);
  const [detectedChats, setDetectedChats] = useState<TelegramDetectedChat[]>([]);
  const [tgFeedback, setTgFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!telegramStatus?.subscription) return;
    setTgChatId((prev) => (prev === '' ? telegramStatus.subscription.chatId : prev));
    setTgEnabled(telegramStatus.subscription.enabled);
    setTgVolSpike(telegramStatus.subscription.notifyVolumeSpike);
    setTgPriceTarget(telegramStatus.subscription.notifyPriceTarget);
    setTgWhaleRepeat(telegramStatus.subscription.notifyWhaleRepeat);
    setTgFollowedWhales(telegramStatus.subscription.notifyFollowedWhales ?? true);
    setTgWatchlistPortfolio(telegramStatus.subscription.notifyWatchlistPortfolio ?? true);
    setTgSwingFibOversold(telegramStatus.subscription.notifySwingFibOversold ?? false);
  }, [telegramStatus]);

  const priceTargetsList = useMemo(
    () =>
      Object.values(customPriceAlerts).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      ),
    [customPriceAlerts]
  );

  const telegramLogs = telegramStatus?.subscription.deliveryLogs ?? [];

  const handleSaveTelegram = async (overrideEnabled?: boolean) => {
    const nextEnabled = typeof overrideEnabled === 'boolean' ? overrideEnabled : tgEnabled;
    setTgSaving(true);
    setTgFeedback(null);
    try {
      await onSaveTelegramSettings({
        chatId: tgChatId.trim(),
        enabled: nextEnabled,
        notifyVolumeSpike: tgVolSpike,
        notifyPriceTarget: tgPriceTarget,
        notifyWhaleRepeat: tgWhaleRepeat,
        notifyFollowedWhales: tgFollowedWhales,
        notifyWatchlistPortfolio: tgWatchlistPortfolio,
        notifySwingFibOversold: tgSwingFibOversold,
      });
      setTgEnabled(nextEnabled);
      setTgFeedback({
        type: 'ok',
        text: nextEnabled
          ? 'Konfigurasi push Telegram 24/7 tersimpan & aktif di server.'
          : 'Konfigurasi Telegram disimpan (status dijeda).',
      });
    } catch (err) {
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Telegram.',
      });
    } finally {
      setTgSaving(false);
    }
  };

  const handleDetectChats = async () => {
    setTgDetecting(true);
    setTgFeedback(null);
    try {
      const chats = await onDetectTelegramChats();
      setDetectedChats(chats);
      if (chats.length > 0 && !tgChatId.trim()) {
        setTgChatId(chats[0].chatId);
      }
      setTgFeedback({
        type: 'ok',
        text: `${chats.length} chat ditemukan. Pilih chat untuk mengisi Chat ID.`,
      });
    } catch (err) {
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mendeteksi Chat ID Telegram.',
      });
    } finally {
      setTgDetecting(false);
    }
  };

  const handleSendTelegramTest = async () => {
    if (!tgChatId.trim()) {
      setTgFeedback({
        type: 'err',
        text: 'Masukkan Chat ID atau klik Deteksi Chat ID terlebih dahulu.',
      });
      return;
    }
    setTgTesting(true);
    setTgFeedback(null);
    try {
      await onSaveTelegramSettings({
        chatId: tgChatId.trim(),
        enabled: tgEnabled,
        notifyVolumeSpike: tgVolSpike,
        notifyPriceTarget: tgPriceTarget,
        notifyWhaleRepeat: tgWhaleRepeat,
        notifyFollowedWhales: tgFollowedWhales,
        notifyWatchlistPortfolio: tgWatchlistPortfolio,
        notifySwingFibOversold: tgSwingFibOversold,
      });
      await onTestTelegramPush(tgChatId.trim());
      setTgFeedback({
        type: 'ok',
        text: `Pesan tes terkirim ke Chat ID ${tgChatId.trim()}. Cek aplikasi Telegram Anda.`,
      });
    } catch (err) {
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim tes push Telegram.',
      });
    } finally {
      setTgTesting(false);
    }
  };

  const alertsLast24h = useMemo(() => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return alerts.filter((a) => {
      const ts = Date.parse(a.timestamp);
      return Number.isFinite(ts) && ts >= cutoff;
    });
  }, [alerts]);

  const dailyAlertsCount = useMemo(
    () => alerts.filter((a) => a.alertKind !== 'swing_fib_oversold').length,
    [alerts]
  );

  const swingAlertsCount = useMemo(
    () => alerts.filter((a) => a.alertKind === 'swing_fib_oversold').length,
    [alerts]
  );

  const displayedAlerts = useMemo(() => {
    if (alertModeFilter === 'swing') {
      return alerts.filter((a) => a.alertKind === 'swing_fib_oversold');
    }
    if (alertModeFilter === 'daily') {
      return alerts.filter((a) => a.alertKind !== 'swing_fib_oversold');
    }
    return alerts;
  }, [alerts, alertModeFilter]);

  const canExport = useMemo(() => {
    if (exportScope === 'alerts') return alerts.length > 0;
    if (exportScope === 'transactions') return walletTransactions.length > 0;
    return alerts.length > 0 || walletTransactions.length > 0;
  }, [exportScope, alerts.length, walletTransactions.length]);

  const mapAlertRecordType = (kind?: VolumeAlertEvent['alertKind']) => {
    if (kind === 'swing_fib_oversold') return 'SWING_FIB_0618_0786_OVERSOLD';
    if (kind === 'early_whale_entry') return 'EARLY_WHALE_ENTRY_SUB50K';
    if (kind === 'whale_early_safe') return 'WHALE_ACTIVITY_EARLY_SAFE';
    if (kind === 'whale_repeat_buy') return 'WHALE_ACTIVITY_REPEAT_BUY';
    if (kind === 'copy_trade_signal') return 'WHALE_ACTIVITY_COPY_TRADE';
    if (kind === 'followed_whale_activity') return 'WHALE_ACTIVITY_WALLET_FOLLOW';
    if (kind === 'watchlist_activity') return 'WATCHLIST_COIN_ACTIVITY';
    if (kind === 'portfolio_activity') return 'PORTFOLIO_COIN_ACTIVITY';
    if (kind === 'price_target') return 'MARKET_ALERT_PRICE_TARGET';
    return 'MARKET_ALERT_VOLUME_SPIKE';
  };

  const handleExportLast24hData = () => {
    if (alertsLast24h.length === 0) return;
    const header = [
      'Waktu_ISO',
      'Chain',
      'Jenis_Notifikasi',
      'Simbol',
      'Nama_Koin_Atau_Wallet',
      'Mint_Address',
      'Harga_USD',
      'Perubahan_5m_Pct',
      'Volume_5m_USD',
      'Rasio_Lonjakan',
      'Rasio_Beli_Pct',
      'Detail_Catatan',
      'Explorer_URL',
    ];
    const rows = alertsLast24h.map((a) => [
      a.timestamp,
      getPumpFunChainMeta(a.chainId, a.mint).shortLabel,
      mapAlertRecordType(a.alertKind),
      a.symbol,
      a.name,
      a.mint,
      a.priceUsd ? a.priceUsd.toString() : '',
      a.priceChange5m ? a.priceChange5m.toFixed(2) : '0',
      a.volume5m ? a.volume5m.toFixed(2) : '0',
      a.spikeMultiplier ? a.spikeMultiplier.toFixed(2) : '',
      a.buyRatio ? a.buyRatio.toFixed(1) : '',
      a.note ?? `5m Delta ${a.priceChange5m.toFixed(2)}%`,
      buildChainExplorerAccountUrl(a.mint, a.chainId),
    ]);

    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`quenvora-notifikasi-24j-${dateStamp}.csv`, header, rows);
  };

  const runCsvExportByScope = (scope: CsvExportScope) => {
    const header = [
      'Record_Type',
      'Chain',
      'Timestamp_ISO',
      'Symbol_Or_TxType',
      'Mint_Or_Signature',
      'DEX_Or_Status',
      'Price_USD',
      'Volume5m_USD_Or_SOL_Delta',
      'Spike_Multiplier',
      'Buy_Ratio_Pct',
      'Fee_SOL',
      'Notes',
      'Explorer_URL',
    ];

    const rows: (string | number)[][] = [];

    if (scope === 'all' || scope === 'transactions') {
      for (const tx of walletTransactions) {
        rows.push([
          'WALLET_TRANSACTION',
          'SOL',
          tx.timestamp,
          tx.txType,
          tx.signature,
          tx.status,
          '',
          tx.solDelta.toFixed(6),
          '',
          '',
          tx.feeSol.toFixed(6),
          `Slot ${tx.slot}${walletAddress ? ` · Wallet ${walletAddress}` : ''}`,
          tx.explorerUrl,
        ]);
      }
    }

    if (scope === 'all' || scope === 'alerts') {
      for (const a of alerts) {
        rows.push([
          mapAlertRecordType(a.alertKind),
          getPumpFunChainMeta(a.chainId, a.mint).shortLabel,
          a.timestamp,
          `${a.symbol} (${a.name})`,
          a.mint,
          a.dexId,
          a.priceUsd ? a.priceUsd.toString() : '',
          a.volume5m ? a.volume5m.toFixed(2) : '0',
          a.spikeMultiplier ? a.spikeMultiplier.toFixed(2) : '',
          a.buyRatio ? a.buyRatio.toFixed(1) : '',
          '',
          a.note ?? (a.isTest ? 'Test Alert' : `5m Delta ${a.priceChange5m.toFixed(2)}%`),
          buildChainExplorerAccountUrl(a.mint, a.chainId),
        ]);
      }
    }

    if (rows.length === 0) return;

    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`quenvora-${scope}-${dateStamp}.csv`, header, rows);
  };

  const handleDownloadCsv = () => runCsvExportByScope(exportScope);

  return (
    <div className="space-y-6">
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* Left: Rule Configuration */}
      <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Aturan Deteksi Lonjakan &amp; Whale
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Peringatan otomatis lonjakan volume &amp; whale track record bagus yang membeli berulang
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateConfig({ ...config, enabled: !config.enabled })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              config.enabled
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {config.enabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            <span>{config.enabled ? 'Aktif' : 'Nonaktif'}</span>
          </button>
        </div>

        {/* Multiplier Threshold */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Ambang Rasio Lonjakan (5m vs Rata-rata 1j)</span>
            <span className="font-mono font-semibold text-amber-400 tabular-nums">
              &ge; {config.multiplierThreshold.toFixed(1)}x
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {[1.5, 2.0, 3.0, 5.0, 8.0].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateConfig({ ...config, multiplierThreshold: val })}
                className={`rounded-md py-1.5 font-mono text-xs font-medium transition-colors ${
                  config.multiplierThreshold === val
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {val}x
              </button>
            ))}
          </div>
        </div>

        {/* Minimum Liquidity Filter */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Likuiditas Pool Minimum</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {formatCompactUsd(config.minLiquidityUsd)}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[10000, 25000, 100000, 500000].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateConfig({ ...config, minLiquidityUsd: val })}
                className={`rounded-md py-1.5 font-mono text-xs font-medium transition-colors ${
                  config.minLiquidityUsd === val
                    ? 'bg-slate-800 text-slate-100 border border-slate-600'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {formatCompactUsd(val)}
              </button>
            ))}
          </div>
        </div>

        {/* Frequency Anti-Spam Filter 24/7 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Frekuensi Notifikasi 24/7 (Anti-Spam)</span>
            <span className="font-mono text-[11px] text-emerald-400">
              {config.frequencyMode === 'vol_100k'
                ? 'Vol > $100K'
                : config.frequencyMode === 'whale_70'
                ? 'Whale Win-Rate > 70%'
                : 'Semua Lonjakan'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {(
              [
                { id: 'all', label: 'Setiap Lonjakan' },
                { id: 'vol_100k', label: 'Vol > $100K USD' },
                { id: 'whale_70', label: 'Whale WR > 70%' },
              ] as Array<{ id: NotificationFrequencyMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateConfig({ ...config, frequencyMode: opt.id })}
                className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  config.frequencyMode === opt.id
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Profitability Threshold (Minimum Whale Win-Rate %) */}
        <div className="space-y-2.5 border-t border-slate-800/80 pt-4">
          <div className="flex items-center justify-between text-xs">
            <div>
              <span className="font-medium text-slate-200 block">
                Profitability Threshold (Win-Rate Whale Minimal)
              </span>
              <span className="text-[11px] text-slate-500">
                Hanya kirim alert whale jika win-rate di atas persentase ini (Web &amp; Telegram 24/7)
              </span>
            </div>
            <span className="font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
              {(config.minWhaleWinRatePct ?? 0) > 0
                ? `> ${config.minWhaleWinRatePct}% WR`
                : 'Semua (0%)'}
            </span>
          </div>

          <input
            type="range"
            aria-label="Profitability Threshold Win-Rate Whale"
            min={0}
            max={90}
            step={5}
            value={config.minWhaleWinRatePct ?? 0}
            onChange={(e) =>
              onUpdateConfig({ ...config, minWhaleWinRatePct: Number(e.target.value) })
            }
            className="w-full accent-emerald-500 cursor-pointer"
          />

          <div className="grid grid-cols-5 gap-1.5">
            {[0, 60, 70, 80, 85].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => onUpdateConfig({ ...config, minWhaleWinRatePct: pct })}
                className={`rounded-md py-1.5 font-mono text-[11px] font-medium transition-colors tabular-nums ${
                  (config.minWhaleWinRatePct ?? 0) === pct
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {pct === 0 ? 'Semua' : `>${pct}%`}
              </button>
            ))}
          </div>
        </div>

        {/* Minimum 5m Volume Filter */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Volume 5 Menit Minimum</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {formatCompactUsd(config.minVolume5mUsd)}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[1000, 5000, 25000, 100000].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateConfig({ ...config, minVolume5mUsd: val })}
                className={`rounded-md py-1.5 font-mono text-xs font-medium transition-colors ${
                  config.minVolume5mUsd === val
                    ? 'bg-slate-800 text-slate-100 border border-slate-600'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {formatCompactUsd(val)}
              </button>
            ))}
          </div>
        </div>

        {/* Optimal Entry Timing Gate (Anti-Telat / Anti-FOMO) */}
        <div className="space-y-2 border-t border-slate-800/80 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                <ShieldCheck className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                <span>Notifikasi Hanya di Waktu Tepat Entry</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                Memblokir alert saat harga sudah telat / Overbought (RSI &gt;70 atau pump &gt;45%). Hanya kirim sinyal di area Oversold, Support/Demand, atau akumulasi Whale EV+ (peringatan Sell Dump tetap aktif).
              </p>
            </div>
            <button
              type="button"
              aria-pressed={config.onlyOptimalEntry !== false}
              onClick={() =>
                onUpdateConfig({
                  ...config,
                  onlyOptimalEntry: config.onlyOptimalEntry === false,
                })
              }
              className={`rounded-md border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                config.onlyOptimalEntry !== false
                  ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-700 bg-slate-800 text-slate-400'
              }`}
            >
              {config.onlyOptimalEntry !== false ? 'Aktif (Anti-Telat)' : 'Semua Sinyal'}
            </button>
          </div>
        </div>

        {/* Audio & Browser Notification Channels */}
        <div className="space-y-3 border-t border-slate-800 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-200">
              {config.soundEnabled ? (
                <Volume2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-500" />
              )}
              <span>Suara Peringatan (Audio Chime)</span>
            </div>
            <button
              type="button"
              onClick={() => onUpdateConfig({ ...config, soundEnabled: !config.soundEnabled })}
              className={`rounded-md border px-3 py-1 text-xs font-medium transition-colors ${
                config.soundEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-800 text-slate-400'
              }`}
            >
              {config.soundEnabled ? 'Nyala' : 'Mati'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="text-xs">
              <p className="text-slate-200">Notifikasi Browser Desktop</p>
              <p className="text-[11px] text-slate-500">
                Status izin:{' '}
                {browserPermission === 'granted'
                  ? 'Diizinkan'
                  : browserPermission === 'denied'
                  ? 'Diblokir Browser'
                  : browserPermission === 'unsupported'
                  ? 'Tidak Didukung'
                  : 'Belum Diminta'}
              </p>
            </div>
            {browserPermission === 'granted' ? (
              <button
                type="button"
                onClick={() =>
                  onUpdateConfig({
                    ...config,
                    browserNotifyEnabled: !config.browserNotifyEnabled,
                  })
                }
                className={`rounded-md border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  config.browserNotifyEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {config.browserNotifyEnabled ? 'Aktif' : 'Dijeda'}
              </button>
            ) : browserPermission !== 'unsupported' ? (
              <button
                type="button"
                onClick={onRequestBrowserPermission}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                Izinkan Notifikasi
              </button>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={onTriggerTestAlert}
          className="w-full rounded-lg border border-slate-700 bg-[#090D16] px-4 py-2 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors"
        >
          Uji Suara &amp; Banner Notifikasi
        </button>

        {/* Telegram Bot 24/7 Push Integration */}
        <div className="space-y-3.5 border-t border-slate-800 pt-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Push Telegram Bot (Monitor 24/7)
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                {telegramStatus?.botConfigured
                  ? `Bot: ${telegramStatus.botUsername ? `@${telegramStatus.botUsername}` : 'Terhubung'} · Cek tiap ${telegramStatus.monitorIntervalSec}d`
                  : 'Bot: Perlu TELEGRAM_BOT_TOKEN di Settings > Secrets'}
              </p>
            </div>
            <button
              type="button"
              disabled={tgSaving}
              onClick={() => void handleSaveTelegram(!tgEnabled)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                tgEnabled
                  ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>{tgEnabled ? 'Push Aktif' : 'Nonaktif'}</span>
            </button>
          </div>

          {!telegramStatus?.botConfigured && (
            <p className="text-[11px] leading-relaxed text-amber-300/90">
              Tambahkan secret <span className="font-mono text-amber-200">TELEGRAM_BOT_TOKEN</span> dari @BotFather pada panel Settings &gt; Secrets, kirim pesan <span className="font-mono text-amber-200">/start</span> ke bot Anda, lalu deteksi atau masukkan Chat ID di bawah.
            </p>
          )}

          <div className="space-y-2">
            <label htmlFor="tg-chat-id" className="block text-xs font-medium text-slate-300">
              Telegram Chat ID atau @channel
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="tg-chat-id"
                type="text"
                value={tgChatId}
                onChange={(e) => setTgChatId(e.target.value)}
                placeholder="Contoh: 123456789 atau @channel_anda"
                className="flex-1 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleDetectChats()}
                disabled={tgDetecting}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Search className="h-3.5 w-3.5" />
                <span>{tgDetecting ? 'Mencari...' : 'Deteksi Chat ID'}</span>
              </button>
            </div>

            {detectedChats.length > 0 && (
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#090D16]">
                {detectedChats.map((chat) => (
                  <button
                    key={chat.chatId}
                    type="button"
                    onClick={() => setTgChatId(chat.chatId)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-800/60 transition-colors"
                  >
                    <span className="text-slate-200 font-medium">
                      {chat.title}
                      {chat.username ? ` (@${chat.username})` : ''}
                    </span>
                    <span className="font-mono text-emerald-400 tabular-nums">{chat.chatId}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Kirim Alert Lonjakan Volume</span>
              <button
                type="button"
                onClick={() => setTgVolSpike((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  tgVolSpike
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgVolSpike ? 'Aktif' : 'Mati'}
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">
                Kirim Alert Target Harga ({priceTargetsList.length} koin)
              </span>
              <button
                type="button"
                onClick={() => setTgPriceTarget((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  tgPriceTarget
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgPriceTarget ? 'Aktif' : 'Mati'}
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Kirim Alert Whale Profit Beli Berulang</span>
              <button
                type="button"
                onClick={() => setTgWhaleRepeat((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  tgWhaleRepeat
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgWhaleRepeat ? 'Aktif' : 'Mati'}
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Kirim Alert Beli &amp; Peringatan Jual Whale Follow</span>
              <button
                type="button"
                onClick={() => setTgFollowedWhales((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  tgFollowedWhales
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgFollowedWhales ? 'Aktif' : 'Mati'}
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Kirim Update Koin Watchlist &amp; Portofolio</span>
              <button
                type="button"
                onClick={() => setTgWatchlistPortfolio((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  tgWatchlistPortfolio
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgWatchlistPortfolio ? 'Aktif' : 'Mati'}
              </button>
            </div>
            <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
              <span className="text-cyan-200 font-medium">
                Kirim Alert Swing Trade (Fib 0.618–0.786 + Oversold)
              </span>
              <button
                type="button"
                onClick={() => setTgSwingFibOversold((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  tgSwingFibOversold
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgSwingFibOversold ? 'Aktif' : 'Mati'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleSaveTelegram()}
              disabled={tgSaving}
              className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
            >
              {tgSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
            <button
              type="button"
              onClick={() => void handleSendTelegramTest()}
              disabled={tgTesting}
              className="rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 hover:text-white disabled:opacity-50 transition-colors"
            >
              {tgTesting ? 'Mengirim...' : 'Kirim Tes Telegram'}
            </button>
          </div>

          {telegramStatus?.subscription.lastTickAt && (
            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
              Pemindaian server 24/7 terakhir:{' '}
              {new Date(telegramStatus.subscription.lastTickAt).toLocaleTimeString('id-ID')}
            </p>
          )}

          {tgFeedback && (
            <p
              role="status"
              className={`text-xs leading-relaxed ${
                tgFeedback.type === 'ok' ? 'text-emerald-300' : 'text-red-300'
              }`}
            >
              {tgFeedback.text}
            </p>
          )}
        </div>
      </div>

      {/* Right: Chronological Alert Logs, Wallet Tx History, Price Targets & Telegram Logs */}
      <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0F1623]">
        <div className="space-y-3 border-b border-slate-800 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-100">
                Log Notifikasi &amp; Riwayat Transaksi (Ekspor CSV)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Monitor real-time &amp; 24/7 server · {walletTransactions.length} tx wallet · {alerts.length} log alert · {priceTargetsList.length} target harga
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
              <button
                type="button"
                onClick={handleExportLast24hData}
                disabled={alertsLast24h.length === 0}
                title="Unduh riwayat notifikasi 24 jam terakhir dalam format CSV"
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                Ekspor Data (24j · {alertsLast24h.length})
              </button>

              <select
                aria-label="Cakupan ekspor CSV"
                value={exportScope}
                onChange={(e) => setExportScope(e.target.value as CsvExportScope)}
                className="max-w-full min-w-0 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">Semua (Tx + Alert)</option>
                <option value="alerts">Log Alert Saja</option>
                <option value="transactions">Riwayat Tx Wallet</option>
              </select>

              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={!canExport}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                Download CSV
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
              <button
                type="button"
                onClick={() => setHistoryTab('alerts')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  historyTab === 'alerts'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Log Peringatan ({alerts.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('telegram')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  historyTab === 'telegram'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Target &amp; Log Telegram ({priceTargetsList.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('transactions')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  historyTab === 'transactions'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Riwayat Tx Wallet ({walletTransactions.length})
              </button>
            </div>

            {historyTab === 'alerts' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => runCsvExportByScope('alerts')}
                  disabled={alerts.length === 0}
                  title="Ekspor seluruh daftar peringatan saat ini ke file CSV"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Ekspor Alert CSV ({alerts.length})
                </button>
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  disabled={alerts.length === 0}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Tandai Terbaca
                </button>
                <button
                  type="button"
                  onClick={onClearAlerts}
                  disabled={alerts.length === 0}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-red-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Bersihkan
                </button>
              </div>
            ) : historyTab === 'telegram' ? (
              <button
                type="button"
                onClick={() => void onRefreshTelegramStatus()}
                disabled={telegramLoading}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${telegramLoading ? 'animate-spin' : ''}`} />
                Segarkan Status Bot
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => runCsvExportByScope('transactions')}
                  disabled={walletTransactions.length === 0}
                  title="Ekspor riwayat transaksi wallet saat ini ke file CSV"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Ekspor Tx CSV ({walletTransactions.length})
                </button>
                <button
                  type="button"
                  onClick={onRefreshTransactions}
                  disabled={txLoading}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${txLoading ? 'animate-spin' : ''}`} />
                  Segarkan Tx RPC
                </button>
              </div>
            )}
          </div>
        </div>

        {historyTab === 'alerts' ? (
          <div className="divide-y divide-slate-800/80">
            {/* Sub-filter separating Trade Harian 25-50% vs Swing Trade Fib+Stoch */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#090D16]/60 px-5 py-2.5">
              <span className="text-[11px] font-medium text-slate-400">
                Pisahkan Sumber Sinyal:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAlertModeFilter('all')}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    alertModeFilter === 'all'
                      ? 'border-slate-600 bg-slate-800 text-slate-100'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Semua ({alerts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAlertModeFilter('daily')}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    alertModeFilter === 'daily'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Trade Harian 25–50% ({dailyAlertsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setAlertModeFilter('swing')}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    alertModeFilter === 'swing'
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Swing Trade Fib + Stoch ({swingAlertsCount})
                </button>
              </div>
            </div>

            {displayedAlerts.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-2">
                <Flame className="mx-auto h-6 w-6 text-slate-500" />
                <p className="text-sm font-medium text-slate-300">
                  {alertModeFilter === 'swing'
                    ? 'Belum Ada Sinyal Swing Trade (Fib 0.618–0.786 + Oversold)'
                    : 'Belum Ada Peringatan Volume atau Whale Beli Berulang'}
                </p>
                <p className="mx-auto max-w-sm text-xs text-slate-500">
                  {alertModeFilter === 'swing'
                    ? 'Aktifkan Notifikasi Telegram Swing di menu Swing Trade untuk menerima alert otomatis saat koin masuk Fib 0.618–0.786 dan Stochastic Oversold.'
                    : 'Sistem terus memantau lonjakan volume dan pembelian berulang whale track record bagus pada koin yang lolos filter anti-rugpull.'}
                </p>
              </div>
            ) : (
              displayedAlerts.map((alert) => {
                const isSwingFibAlert = alert.alertKind === 'swing_fib_oversold';
                const isEarlyWhaleEntry = alert.alertKind === 'early_whale_entry';
                const isEarlySafeAlert = alert.alertKind === 'whale_early_safe';
                const isWhaleAlert = alert.alertKind === 'whale_repeat_buy';
                const isCopyTradeAlert = alert.alertKind === 'copy_trade_signal';
                const isPriceAlert = alert.alertKind === 'price_target';
                const isFollowedWhaleAlert = alert.alertKind === 'followed_whale_activity';
                const isFollowedWhaleSell =
                  isFollowedWhaleAlert &&
                  (alert.tradeSide === 'sell' ||
                    (alert.note ?? '').toLowerCase().includes('jual koin') ||
                    (alert.note ?? '').toLowerCase().includes('jual'));
                const isFollowedWhaleBuy =
                  isFollowedWhaleAlert &&
                  !isFollowedWhaleSell &&
                  (alert.tradeSide === 'buy' || (alert.note ?? '').toLowerCase().includes('beli'));
                const isWatchlistAlert = alert.alertKind === 'watchlist_activity';
                const isPortfolioAlert = alert.alertKind === 'portfolio_activity';
                return (
                  <div
                    key={alert.id}
                    className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
                      isFollowedWhaleSell
                        ? 'bg-red-500/10'
                        : isSwingFibAlert && !alert.read
                        ? 'bg-cyan-500/5'
                        : !alert.read
                        ? 'bg-amber-500/5'
                        : ''
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {isSwingFibAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-cyan-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [SWING TRADE · FIB 0.618–0.786 + OVERSOLD]
                          </span>
                        ) : isEarlyWhaleEntry ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-cyan-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Early Whale Entry &lt;$50K] Akumulasi Whale Follow
                          </span>
                        ) : isEarlySafeAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Whale Early Entry] Koin Baru Anti-Dump
                          </span>
                        ) : isWhaleAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Whale Activity] Beli Berulang Anti-Rug
                          </span>
                        ) : isCopyTradeAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Whale Activity] Sinyal Copy-Trading
                          </span>
                        ) : isFollowedWhaleSell ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-400">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            [PERINGATAN WHALE JUAL KOIN] · Waspada / Evaluasi Keluar
                          </span>
                        ) : isFollowedWhaleBuy ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                            <ArrowUpRight className="h-3.5 w-3.5" />
                            [Whale Follow BELI KOIN]
                          </span>
                        ) : isFollowedWhaleAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-400">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Whale Activity] Aktivitas Wallet Follow
                          </span>
                        ) : isWatchlistAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                            <Bell className="h-3.5 w-3.5" />
                            [Watchlist Coin] Update Aktivitas
                          </span>
                        ) : isPortfolioAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-300">
                            <Bell className="h-3.5 w-3.5" />
                            [Portfolio Coin] Update Pergerakan
                          </span>
                        ) : isPriceAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-purple-300">
                            <Bell className="h-3.5 w-3.5" />
                            [Market Alert] Target Harga Tercapai
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-400">
                            <Flame className="h-3.5 w-3.5" />
                            [Market Alert] {alert.spikeMultiplier.toFixed(1)}x Lonjakan Volume
                          </span>
                        )}
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-100">
                          {alert.symbol} ({alert.name})
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono text-slate-400 tabular-nums">
                          {new Date(alert.timestamp).toLocaleTimeString('id-ID')}
                        </span>
                        {alert.isTest && (
                          <>
                            <span className="text-slate-600" aria-hidden="true">·</span>
                            <span className="text-slate-400">Uji Lokal</span>
                          </>
                        )}
                      </div>

                      {alert.note ? (
                        <p className="font-mono text-xs text-slate-300 tabular-nums">
                          {alert.note} · Harga {formatPrice(alert.priceUsd)}
                        </p>
                      ) : (
                        <p className="font-mono text-xs text-slate-300 tabular-nums">
                          Vol 5m: {formatCompactUsd(alert.volume5m)} (rata-rata 5m:{' '}
                          {formatCompactUsd(alert.avg5mBaseline)}) · Harga {formatPrice(alert.priceUsd)} (
                          <span className={alert.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                            {formatSignedPct(alert.priceChange5m)} 5m
                          </span>
                          ) · Beli {alert.buyRatio.toFixed(0)}%
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        isSwingFibAlert && onInspectSwing
                          ? onInspectSwing(alert.symbol)
                          : onInspectMint(alert.mint)
                      }
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      {isSwingFibAlert ? 'Buka Swing Chart' : 'Lihat Token'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : historyTab === 'telegram' ? (
          <div className="divide-y divide-slate-800/80">
            {/* Active Price Targets Synced to Server */}
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Target Harga Kustom (Dipantau 24/7 oleh Server)
                </h4>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {priceTargetsList.length} aktif
                </span>
              </div>

              {priceTargetsList.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Belum ada target harga kustom. Buka chart koin apa saja lalu atur target harga naik (&ge;) atau batas bawah (&le;) agar server otomatis mengirim push Telegram saat tersentuh.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-lg bg-[#090D16]">
                  {priceTargetsList.map((target, idx) => (
                    <div
                      key={`${target.mint.toLowerCase()}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-100">{target.symbol}</span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-slate-500">{shortenAddress(target.mint, 4)}</span>
                        </div>
                        <p className="font-mono text-slate-300 tabular-nums">
                          {target.abovePrice ? `Target Naik >= ${formatPrice(target.abovePrice)}` : 'Tanpa Target Atas'}
                          {' · '}
                          {target.isRetestSupport && (target.retestSupportPrice ?? target.belowPrice)
                            ? `Re-test Support ~ ${formatPrice(
                                (target.retestSupportPrice ?? target.belowPrice) as number
                              )}`
                            : target.belowPrice
                            ? `Batas Bawah <= ${formatPrice(target.belowPrice)}`
                            : 'Tanpa Batas Bawah'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectMint(target.mint)}
                          className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors"
                        >
                          Lihat Token
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemovePriceAlert(target.mint)}
                          className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-400 hover:text-red-300 transition-colors"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Telegram Delivery Logs */}
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Riwayat Pengiriman Push Telegram
                </h4>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {telegramLogs.length} log terakhir
                </span>
              </div>

              {telegramLogs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Belum ada riwayat pengiriman Telegram. Simpan Chat ID lalu klik Kirim Tes Telegram untuk memverifikasi koneksi bot.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-lg bg-[#090D16]">
                  {telegramLogs.map((log) => (
                    <div key={log.id} className="px-4 py-3 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-semibold ${
                              log.status === 'sent' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {log.status === 'sent' ? 'Terkirim' : 'Gagal'}
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-semibold text-slate-100">{log.symbol}</span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="text-slate-400">
                            {log.kind === 'swing_fib_oversold'
                              ? '[Swing Trade] Fib 0.618–0.786 + Oversold'
                              : log.kind === 'volume_spike'
                              ? '[Market Alert] Lonjakan Volume'
                              : log.kind === 'price_target'
                              ? '[Market Alert] Target Harga'
                              : log.kind === 'early_whale_entry'
                              ? '[Early Whale Entry <$50K] Akumulasi Whale Follow'
                              : log.kind === 'whale_early_safe'
                              ? '[Whale Early Entry] Koin Baru Anti-Dump'
                              : log.kind === 'whale_repeat_buy'
                              ? '[Whale Activity] Beli Berulang'
                              : log.kind === 'copy_trade_signal'
                              ? '[Whale Activity] Copy-Trade'
                              : log.kind === 'followed_whale_activity'
                              ? '[Whale Activity] Wallet Follow'
                              : log.kind === 'watchlist_activity'
                              ? '[Watchlist Coin] Update'
                              : log.kind === 'portfolio_activity'
                              ? '[Portfolio Coin] Update'
                              : 'Tes Koneksi Bot'}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {new Date(log.sentAt).toLocaleString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="font-mono text-slate-300 tabular-nums">{log.messagePreview}</p>
                      {log.error && <p className="text-[11px] text-red-300">{log.error}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {txError ? (
              <div className="p-4 text-xs text-red-300">{txError}</div>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                    <th className="py-2.5 pl-5 pr-2">Waktu</th>
                    <th className="px-2 py-2.5">Tipe</th>
                    <th className="px-2 py-2.5">Signature</th>
                    <th className="px-2 py-2.5 text-right">Perubahan SOL</th>
                    <th className="px-2 py-2.5 text-right">Biaya (SOL)</th>
                    <th className="px-2 py-2.5">Status</th>
                    <th className="py-2.5 pl-2 pr-5 text-right">Explorer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs font-mono tabular-nums">
                  {txLoading && walletTransactions.length === 0 ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i} className="h-10">
                        <td colSpan={7} className="px-5 py-2">
                          <div className="h-4 w-full rounded bg-slate-800/50" />
                        </td>
                      </tr>
                    ))
                  ) : walletTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center font-sans text-xs text-slate-400">
                        {walletAddress
                          ? 'Belum ada riwayat transaksi on-chain yang ditemukan untuk wallet ini.'
                          : 'Hubungkan wallet di tab Portofolio jika ingin melihat riwayat transaksi pribadi Anda (fitur alert Telegram & scanner tetap berjalan 24/7 tanpa login).'}
                      </td>
                    </tr>
                  ) : (
                    walletTransactions.map((tx) => (
                      <tr key={tx.signature} className="h-10 hover:bg-slate-800/30 transition-colors">
                        <td className="py-2 pl-5 pr-2 text-slate-400 whitespace-nowrap">
                          {new Date(tx.timestamp).toLocaleString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="px-2 py-2 font-sans text-slate-200 whitespace-nowrap">
                          {tx.txType}
                        </td>
                        <td className="px-2 py-2 text-slate-400 whitespace-nowrap">
                          {shortenAddress(tx.signature, 5)}
                        </td>
                        <td
                          className={`px-2 py-2 text-right font-semibold whitespace-nowrap ${
                            tx.solDelta > 0
                              ? 'text-emerald-400'
                              : tx.solDelta < 0
                              ? 'text-red-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {tx.solDelta > 0 ? '+' : ''}
                          {tx.solDelta.toFixed(4)}
                        </td>
                        <td className="px-2 py-2 text-right text-slate-400 whitespace-nowrap">
                          {tx.feeSol.toFixed(5)}
                        </td>
                        <td className="px-2 py-2 font-sans whitespace-nowrap">
                          <span
                            className={
                              tx.status === 'Success' ? 'text-emerald-400' : 'text-red-400'
                            }
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td className="py-2 pl-2 pr-5 text-right whitespace-nowrap">
                          <a
                            href={tx.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-sans text-[11px] text-slate-400 hover:text-white"
                          >
                            <span>Solscan</span>
                            {tx.txType === 'DEX Swap' ? (
                              <ArrowUpRight className="h-3 w-3" />
                            ) : (
                              <ExternalLink className="h-3 w-3" />
                            )}
                          </a>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>

    {/* Hidden Coins Section */}
    <section
      aria-label="Hidden Coins"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <EyeOff className="h-4 w-4 text-amber-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Hidden Coins ({dismissedEntryCoins.length})
            </h3>
          </div>
          <p className="text-xs text-slate-400">
            Koin yang Anda sembunyikan dari saran entry. Klik Restore untuk memunculkan kembali koin di Scanner, Early Whale Entry, dan Radar.
          </p>
        </div>

        {dismissedEntryCoins.length > 0 && onClearDismissedCoins && (
          <button
            type="button"
            onClick={onClearDismissedCoins}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/45 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span>Restore Semua</span>
          </button>
        )}
      </div>

      {dismissedEntryCoins.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">
          Belum ada koin yang disembunyikan. Klik tombol Dismiss (<span className="font-mono text-slate-300">×</span>) atau <span className="text-slate-300 font-medium">Jangan Munculkan</span> pada kartu koin untuk menambahkannya ke sini.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {dismissedEntryCoins.map((coin, idx) => (
            <div
              key={`${coin.mint.toLowerCase()}-${idx}`}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-xs font-bold text-slate-100 truncate">
                    {coin.symbol}
                  </span>
                  {coin.name && (
                    <span className="text-[11px] text-slate-400 truncate">
                      · {coin.name}
                    </span>
                  )}
                </div>
                <p className="font-mono text-[10px] text-slate-500 truncate">
                  {shortenAddress(coin.mint, 6)}
                </p>
                {coin.reason && (
                  <p className="text-[10px] text-slate-400 truncate">{coin.reason}</p>
                )}
              </div>

              {onRestoreDismissedCoin && (
                <button
                  type="button"
                  onClick={() => onRestoreDismissedCoin(coin.mint)}
                  title={`Restore ${coin.symbol} ke daftar saran entry`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3 w-3 shrink-0" />
                  <span>Restore</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
    </div>
  );
};
